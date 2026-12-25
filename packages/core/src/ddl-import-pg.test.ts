import { describe, expect, it } from 'vitest'
import { applyDdlImport } from './ddl-apply.js'
import { planDdlImport } from './ddl-import.js'
import { detectDialect, parseDdl, splitStatements } from './ddl-parse.js'
import { generateDdl } from './ddl.js'
import type { Dialect } from './dialect.js'
import { createEmptyModel } from './model.js'
import { DEFAULT_NAMING_RULES } from './naming.js'

// 덤프 전체를 진짜 PostgreSQL 에 되넣어 비교하는 시험은 apps/server 의 import-roundtrip.test.ts 다.
const plan = (ddl: string, dialect: Dialect = 'postgresql') =>
  planDdlImport(createEmptyModel(), parseDdl(ddl), dialect, DEFAULT_NAMING_RULES)
/** 논리명 경고를 뺀 `대상: 문구`. */
const warned = (ddl: string, dialect: Dialect = 'postgresql') =>
  plan(ddl, dialect)
    .warnings.filter((w) => w.kind !== 'unknown-word')
    .map((w) => `${w.target}: ${w.message}`)
const roundtrip = (ddl: string) => {
  let n = 0
  const model = applyDdlImport(createEmptyModel(), plan(ddl), () => `id${++n}`)
  return generateDdl(model, 'postgresql', { kind: 'all' }, DEFAULT_NAMING_RULES)
}

describe('pg_dump 가져오기 — 문장 나누기', () => {
  it('배열 안의 ] 와 따옴표가 뒤의 문장을 삼키지 않는다', () => {
    const p = plan(`
      CREATE TABLE a (tags text[] DEFAULT ARRAY['x]y'::text, 'z'::text] NOT NULL, n integer);
      CREATE TABLE b (id integer);`)
    expect(p.tables.map((t) => t.physicalName)).toEqual(['a', 'b'])
    expect(p.tables[0]!.columns).toMatchObject([
      { type: 'text[]', defaultValue: "ARRAY['x]y'::text, 'z'::text]", nullable: false },
      { physicalName: 'n' },
    ])
  })

  it('대괄호 식별자는 그대로 식별자다', () => {
    const p = plan('CREATE TABLE [dbo].[T 1] ([a]]b] int, [c;d] int);', 'mssql')
    expect(p.tables[0]).toMatchObject({
      physicalName: 'T 1',
      columns: [{ physicalName: 'a]b' }, { physicalName: 'c;d' }],
    })
  })

  it('달러 인용 본문의 문장을 테이블로 읽지 않는다', () => {
    const st = splitStatements(
      "CREATE FUNCTION f() AS $fn$ BEGIN -- it's\n CREATE TABLE ghost (id int); END; $fn$;\nCREATE TABLE t (id int);",
    )
    expect(st.map((s) => s.line)).toEqual([1, 3])
  })

  it('MySQL 의 DELIMITER $$ 는 달러 인용이 아니다', () => {
    const ddl =
      'DELIMITER $$\nCREATE TRIGGER a X; END$$\nCREATE TRIGGER b X; END$$\nDELIMITER ;\nCREATE TABLE t (id int);'
    expect(plan(ddl, 'mysql').tables).toHaveLength(1)
  })

  it('COPY 의 자료와 psql 명령 줄을 건너뛰고 줄 번호를 지킨다', () => {
    const st = splitStatements(
      "\\restrict abc\nCOPY t (a) FROM stdin;\nit's; here\n\\.\n\nCREATE TABLE u (id int);",
    )
    expect(st).toEqual([
      { text: 'COPY t (a) FROM stdin', line: 2 },
      { text: 'CREATE TABLE u (id int)', line: 6 },
    ])
  })

  it('identity 가 있는 덤프를 mssql 로 읽지 않는다', () => {
    const identity =
      'ALTER TABLE public.t ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (START WITH 1);'
    expect(detectDialect(identity)).toBeNull()
    expect(
      detectDialect(
        `SELECT pg_catalog.set_config('search_path', '', false);\nCREATE TABLE t (a "NUMBER (");${identity}`,
      ),
    ).toBe('postgresql')
    expect(detectDialect('CREATE TABLE T (ID int IDENTITY(1,1));')).toBe('mssql')
  })
})

describe('pg_dump 가져오기 — 그대로 옮기는 것', () => {
  it('USING btree 인덱스와 정렬 방향, 컬럼 순서', () => {
    const out = roundtrip(`
      CREATE TABLE public.t (a integer, b integer);
      CREATE INDEX t_ab ON public.t USING btree (b DESC, a);
      CREATE UNIQUE INDEX t_u ON ONLY public.t USING btree (b, a);`)
    expect(out).toContain('CREATE INDEX t_ab ON t (b DESC, a ASC);')
    expect(out).toContain('CREATE UNIQUE INDEX t_u ON t (b ASC, a ASC);')
  })

  it.each([
    'text[]',
    'integer[][]',
    'character varying(20)[]',
    'public.mood',
    'public."Mood"',
    '"char"',
    'timestamp(3) with time zone',
    'timestamp(3) without time zone',
    'time with time zone',
    'bit varying(8)',
    'interval day to second(3)',
    'public.geometry(Point,4326)',
    'numeric',
  ])('타입 원문 %s', (type) => {
    const p = plan(`CREATE TABLE t (a ${type} DEFAULT NULL NOT NULL, b integer);`)
    expect(p.tables[0]!.columns).toMatchObject([
      { physicalName: 'a', type, nullable: false },
      { physicalName: 'b' },
    ])
  })

  it('외래 키의 컬럼 순서와 이름을 지키고, 가리키는 유니크를 먼저 낸다', () => {
    const out = roundtrip(`
      CREATE TABLE p (id integer NOT NULL, org integer NOT NULL, PRIMARY KEY (id));
      CREATE TABLE c (p_id integer, org integer);
      CREATE UNIQUE INDEX p_org_id ON p USING btree (org, id);
      ALTER TABLE ONLY c ADD CONSTRAINT c_p_fk FOREIGN KEY (org, p_id) REFERENCES p(org, id);`)
    expect(out).toContain(
      'ALTER TABLE c ADD CONSTRAINT c_p_fk FOREIGN KEY (org, p_id) REFERENCES p (org, id);',
    )
    expect(out.indexOf('CREATE UNIQUE INDEX')).toBeLessThan(out.indexOf('FOREIGN KEY'))
  })

  it('우리가 붙인 외래 키 이름은 되읽지 않는다', () => {
    const p = plan(`
      CREATE TABLE p (id integer PRIMARY KEY); CREATE TABLE c (a integer, b integer);
      ALTER TABLE c ADD CONSTRAINT fk_c_p FOREIGN KEY (a) REFERENCES p(id);
      ALTER TABLE c ADD CONSTRAINT "FK_c_p_2" FOREIGN KEY (b) REFERENCES p(id);`)
    expect(p.relationships.map((r) => r.name)).toEqual([null, null])
  })

  it('CREATE TABLE 밖에 있는 자동 증가를 컬럼에 되돌린다', () => {
    const ddl = `
      CREATE TABLE public.t (id bigint NOT NULL);
      ALTER TABLE public.t ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
        SEQUENCE NAME public.t_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1);
      ALTER TABLE ONLY public.t ADD CONSTRAINT t_pkey PRIMARY KEY (id);`
    expect(plan(ddl).tables[0]!.columns[0]).toMatchObject({ autoIncrement: true, isPk: true })
    expect(warned(ddl)).toEqual([])
  })

  it('괄호 안의 NOT NULL 을 컬럼의 것으로 읽지 않는다', () => {
    const p = plan('CREATE TABLE t (a boolean DEFAULT (length(b) IS NOT NULL), b text);')
    expect(p.tables[0]!.columns[0]).toMatchObject({
      nullable: true,
      defaultValue: '(length(b) IS NOT NULL)',
    })
  })

  it('PostgreSQL 예약어 컬럼을 인용해 낸다', () => {
    expect(roundtrip('CREATE TABLE t ("window" text, "to" date);')).toContain('"window" text')
  })
})

describe('pg_dump 가져오기 — 담지 못해 알리는 것', () => {
  const T = 'CREATE TABLE public.t (b integer NOT NULL, a integer NOT NULL, c text);\n'
  it.each<[string, string, string]>([
    [
      '기본 키 순서',
      'ALTER TABLE ONLY public.t ADD CONSTRAINT t_pkey PRIMARY KEY (a, b);',
      't: 기본 키의 컬럼 순서를 저장할 수 없어 테이블의 컬럼 순서로 바꿨습니다: (a, b) → (b, a)',
    ],
    [
      '기본 키 이름',
      'ALTER TABLE ONLY public.t ADD CONSTRAINT my_pk PRIMARY KEY (b);',
      't: 기본 키의 이름을 저장할 수 없어 제외했습니다: my_pk',
    ],
    [
      '외래 키 동작',
      'CREATE UNIQUE INDEX u ON public.t USING btree (b);\nALTER TABLE ONLY public.t ADD CONSTRAINT f FOREIGN KEY (a) REFERENCES public.t(b) ON UPDATE CASCADE ON DELETE SET NULL (a) DEFERRABLE INITIALLY DEFERRED;',
      't: 외래 키의 동작을 저장할 수 없어 제외했습니다: f ON UPDATE CASCADE ON DELETE SET NULL (a) DEFERRABLE INITIALLY DEFERRED',
    ],
    [
      '조건이 있는 인덱스',
      'CREATE INDEX i ON public.t USING btree (a) WHERE (b > 0);',
      't.i: 인덱스의 옵션을 저장할 수 없어 제외했습니다: i WHERE (b > 0)',
    ],
    [
      '조건이 있는 유니크',
      'CREATE UNIQUE INDEX i ON public.t USING btree (a) WHERE (b > 0);',
      't.i: 조건이 있는 유니크 인덱스를 저장할 수 없어 만들지 않았습니다: i WHERE (b > 0)',
    ],
    [
      '식 인덱스',
      'CREATE INDEX i ON public.t USING btree (lower(c));',
      't.i: 식 인덱스를 저장할 수 없어 만들지 않았습니다: i (lower(c))',
    ],
    [
      'btree 가 아닌 인덱스',
      'CREATE INDEX i ON public.t USING gin (c);',
      't.i: 인덱스 방식을 저장할 수 없어 만들지 않았습니다: i USING gin',
    ],
    [
      '인덱스 옵션',
      "CREATE UNIQUE INDEX i ON public.t USING btree (a DESC NULLS LAST, c text_pattern_ops) INCLUDE (b) NULLS NOT DISTINCT WITH (fillfactor='70');",
      "t.i: 인덱스의 옵션을 저장할 수 없어 제외했습니다: i a NULLS LAST, c text_pattern_ops, INCLUDE (b) NULLS NOT DISTINCT WITH (fillfactor='70')",
    ],
    [
      'UNIQUE 제약',
      'ALTER TABLE ONLY public.t ADD CONSTRAINT u UNIQUE (a);',
      't.u: UNIQUE 제약을 유니크 인덱스로 만듭니다: (a)',
    ],
    [
      'CHECK',
      'ALTER TABLE public.t ADD CONSTRAINT k CHECK ((a > 0)) NOT VALID;',
      '2행: ALTER TABLE 구문을 건너뛰었습니다: ALTER TABLE public.t ADD CONSTRAINT k CHECK ((a > 0)) NOT VALID',
    ],
    [
      'RLS',
      'ALTER TABLE ONLY public.t FORCE ROW LEVEL SECURITY;',
      '2행: ALTER TABLE 구문을 건너뛰었습니다: ALTER TABLE ONLY public.t FORCE ROW LEVEL SECURITY',
    ],
  ])('%s', (_, ddl, expected) => {
    expect(warned(T + ddl)).toEqual([expected])
  })

  it.each<[string, string]>([
    [
      'a integer GENERATED ALWAYS AS ((b * 2)) STORED',
      't.a: 생성 컬럼의 식을 저장할 수 없어 일반 컬럼으로 만듭니다: GENERATED ALWAYS AS ((b * 2))',
    ],
    [
      'a text COLLATE pg_catalog."C"',
      't.a: 컬럼의 정렬 규칙을 저장할 수 없어 제외했습니다: COLLATE pg_catalog."C"',
    ],
    ['a integer CHECK ((a > 0))', 't.a: CHECK 제약을 저장할 수 없어 제외했습니다: CHECK ((a > 0))'],
    ['a json', 't.a: 타입을 그대로 저장할 수 없어 바꿨습니다: json → jsonb'],
    [
      'a character varying',
      't.a: 타입을 그대로 저장할 수 없어 바꿨습니다: character varying → text',
    ],
    ['"userId" integer', 't: 대문자가 있는 이름은 내보낸 DDL에서 소문자가 됩니다: "userId"'],
    [
      'a integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (START WITH 100)',
      't.a: 자동 증가의 설정을 저장할 수 없어 기본 설정으로 만듭니다: GENERATED ALWAYS, START WITH 100',
    ],
  ])('컬럼 %s', (column, expected) => {
    expect(warned(`CREATE TABLE t (${column}, b integer);`)).toEqual([expected])
  })

  it('이름이 같은 테이블이 다른 스키마에 있으면 public 의 것만 만들고 제약을 섞지 않는다', () => {
    const ddl = `
      CREATE TABLE audit.t (id integer NOT NULL, who text);
      CREATE TABLE public.t (id integer NOT NULL, a integer NOT NULL);
      CREATE TABLE audit.log (t_id integer);
      ALTER TABLE ONLY audit.t ADD CONSTRAINT t_pkey PRIMARY KEY (id);
      ALTER TABLE ONLY public.t ADD CONSTRAINT t_pkey PRIMARY KEY (a);
      CREATE INDEX who ON audit.t USING btree (who);
      ALTER TABLE ONLY audit.log ADD CONSTRAINT f FOREIGN KEY (t_id) REFERENCES audit.t(id);`
    const p = plan(ddl)
    expect(p.tables.map((t) => t.physicalName)).toEqual(['t', 'log'])
    expect(p.tables[0]!.columns.filter((c) => c.isPk).map((c) => c.physicalName)).toEqual(['a'])
    expect(p.tables[0]!.indexes).toEqual([])
    expect(p.relationships).toEqual([])
    expect(warned(ddl)).toEqual([
      'audit.t: 다른 스키마에 이름이 같은 테이블이 있어 제약과 인덱스까지 모두 제외했습니다: public.t',
      'audit: 스키마 이름을 저장할 수 없어 제외했습니다: 테이블 1개',
      'log: 참조 대상 테이블이 없어 관계를 만들지 않았습니다: audit.t',
    ])
  })

  it('세션 설정은 알리지 않고 소유자 지정은 한 줄로 모은다', () => {
    const ddl = `SET lock_timeout = 0;
      SELECT pg_catalog.set_config('search_path', '', false);
      CREATE TABLE t (id integer);
      ALTER TABLE public.t OWNER TO a; ALTER TABLE public.u OWNER TO a;`
    expect(warned(ddl)).toEqual(['OWNER TO: 소유자 지정 2개를 건너뛰었습니다'])
  })

  it('달라지는 것을 논리명 경고보다 먼저 보인다', () => {
    const p = plan(
      'CREATE TABLE t (a integer, b json); CREATE TABLE u (c json); GRANT ALL ON t TO x;',
    )
    expect([...new Set(p.warnings.map((w) => w.kind))]).toEqual([
      'not-preserved',
      'skipped-statement',
      'unknown-word',
    ])
  })

  it('다른 방언에서는 이 경고를 내지 않는다', () => {
    const ddl = `CREATE TABLE t ("Aa" json COLLATE x CHECK (a > 0), b integer NOT NULL, PRIMARY KEY (b, "Aa"));
      ALTER TABLE t ADD CONSTRAINT f FOREIGN KEY (b) REFERENCES t (b) ON DELETE CASCADE;`
    expect(plan(ddl).warnings.filter((w) => w.kind === 'not-preserved')).not.toEqual([])
    for (const d of ['mysql', 'oracle', 'mssql'] as const)
      expect(plan(ddl, d).warnings.filter((w) => w.kind === 'not-preserved')).toEqual([])
  })
})
