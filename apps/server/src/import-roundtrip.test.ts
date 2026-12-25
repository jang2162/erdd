import { readFileSync } from 'node:fs'
import {
  applyDdlImport,
  createEmptyModel,
  DEFAULT_NAMING_RULES,
  detectDialect,
  generateDdl,
  parseDdl,
  planDdlImport,
} from '@erdd/core'
import type pg from 'pg'
import { afterEach, describe, expect, it } from 'vitest'
import { createScratchDb } from './testing/db.js'

/** 지어낸 도서관 스키마와, 그것을 PostgreSQL 17 의 `pg_dump --schema-only` 로 뜬 것. */
const SOURCE = new URL('./testing/fixtures/pg-dump.source.sql', import.meta.url)
const DUMP = readFileSync(new URL('./testing/fixtures/pg-dump.sql', import.meta.url), 'utf8')

const importDump = () => {
  let n = 0
  const plan = planDdlImport(createEmptyModel(), parseDdl(DUMP), 'postgresql', DEFAULT_NAMING_RULES)
  const model = applyDdlImport(createEmptyModel(), plan, () => `id${++n}`)
  return { plan, ddl: generateDdl(model, 'postgresql', { kind: 'all' }, DEFAULT_NAMING_RULES) }
}

/** `pg_dump` 가 쓰는 것과 같은 카탈로그 함수로 public 스키마를 한 줄씩 적는다. */
async function describeSchema(pool: pg.Pool): Promise<string[]> {
  const { rows } = await pool.query<{ line: string }>(`
    SELECT format('%s.%s %s%s%s%s%s%s', c.relname, a.attname, format_type(a.atttypid, a.atttypmod),
      CASE WHEN a.attnotnull THEN ' NOT NULL' END,
      CASE a.attidentity WHEN 'a' THEN ' ALWAYS IDENTITY' WHEN 'd' THEN ' IDENTITY' END,
      CASE WHEN a.attgenerated <> '' THEN ' GENERATED' END,
      CASE WHEN a.attcollation <> t.typcollation THEN ' COLLATE' END,
      ' DEFAULT ' || pg_get_expr(d.adbin, d.adrelid)) AS line
    FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid JOIN pg_type t ON t.oid = a.atttypid
      LEFT JOIN pg_attrdef d ON d.adrelid = c.oid AND d.adnum = a.attnum
    WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p') AND a.attnum > 0
    UNION ALL
    SELECT format('%s: %s', c.relname, string_agg(a.attname, ', ' ORDER BY a.attnum))
    FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid
    WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p') AND a.attnum > 0 GROUP BY c.relname
    UNION ALL
    SELECT format('%s %s %s', conrelid::regclass, conname, pg_get_constraintdef(oid)) FROM pg_constraint
    WHERE connamespace = 'public'::regnamespace AND contype <> 'n' AND conrelid <> 0
    UNION ALL
    SELECT pg_get_indexdef(i.indexrelid) FROM pg_index i JOIN pg_class c ON c.oid = i.indrelid
    WHERE c.relnamespace = 'public'::regnamespace
      AND NOT EXISTS (SELECT FROM pg_constraint k WHERE k.conindid = i.indexrelid AND k.contype IN ('p', 'u'))
    UNION ALL
    SELECT format('comment %s.%s %s', objoid::regclass, objsubid, description) FROM pg_description
    WHERE classoid = 'pg_class'::regclass AND objoid IN (SELECT oid FROM pg_class WHERE relnamespace = 'public'::regnamespace)
  `)
  return rows.map((r) => r.line).sort()
}

/** 원본에만 있는 줄과 그것을 알리는 경고. 줄이 늘거나 줄면 어느 쪽이든 실패한다. */
const LOST: Array<[line: string, warning: string]> = [
  [
    'CREATE INDEX book_lower_idx ON public.book USING btree (lower(title))',
    '식 인덱스를 저장할 수 없어 만들지 않았습니다: book_lower_idx',
  ],
  [
    "CREATE INDEX book_open_idx ON public.book USING btree (library_id) WHERE (state = 'open'::shelf_state)",
    '인덱스의 옵션을 저장할 수 없어 제외했습니다: book_open_idx WHERE',
  ],
  [
    "CREATE INDEX book_pattern_idx ON public.book USING btree (title text_pattern_ops) INCLUDE (price) WITH (fillfactor='70')",
    'book_pattern_idx title text_pattern_ops, INCLUDE (price) WITH',
  ],
  ['CREATE INDEX book_tags_idx ON public.book USING gin (tags)', 'book_tags_idx USING gin'],
  [
    'CREATE INDEX book_updated_idx ON public.book USING btree (updated_at DESC NULLS LAST)',
    'book_updated_idx updated_at NULLS LAST',
  ],
  [
    'CREATE INDEX event_at_idx ON ONLY public.event USING btree (at)',
    'event: 테이블 옵션을 저장할 수 없어 제외했습니다: PARTITION BY RANGE (at)',
  ],
  [
    'CREATE UNIQUE INDEX book_nnd ON public.book USING btree (updated_at, title) NULLS NOT DISTINCT',
    'book_nnd NULLS NOT DISTINCT',
  ],
  [
    "CREATE UNIQUE INDEX book_one_open ON public.book USING btree (library_id) WHERE (state = 'open'::shelf_state)",
    '조건이 있는 유니크 인덱스를 저장할 수 없어 만들지 않았습니다: book_one_open',
  ],
  [
    'book book_library_fk FOREIGN KEY (library_id) REFERENCES library(id) ON UPDATE RESTRICT ON DELETE CASCADE',
    'book_library_fk ON UPDATE RESTRICT ON DELETE CASCADE',
  ],
  [
    'book book_pk PRIMARY KEY (library_id, id)',
    '기본 키의 이름을 저장할 수 없어 제외했습니다: book_pk',
  ],
  [
    'book book_price_check CHECK ((price >= (0)::numeric))',
    'book: CHECK 구문을 건너뛰었습니다: CONSTRAINT book_price_check',
  ],
  [
    "book book_state_or_title CHECK ((state = ANY (ARRAY['open'::shelf_state, 'closed'::shelf_state])))",
    'book: CHECK 구문을 건너뛰었습니다: CONSTRAINT book_state_or_title',
  ],
  [
    'book book_title_key UNIQUE (library_id, title)',
    'book.book_title_key: UNIQUE 제약을 유니크 인덱스로 만듭니다',
  ],
  ['book.sort_key text COLLATE', 'book.sort_key: 컬럼의 정렬 규칙을 저장할 수 없어 제외했습니다'],
  [
    'book.total numeric GENERATED DEFAULT (price * (qty)::numeric)',
    'book.total: 생성 컬럼의 식을 저장할 수 없어',
  ],
  [
    "legacy.id integer NOT NULL DEFAULT nextval('legacy_id_seq'::regclass)",
    'legacy.id: 시퀀스 기본값을 저장할 수 없어 자동 증가로 만듭니다',
  ],
  ['library.note character varying', 'library.note: 타입을 그대로 저장할 수 없어 바꿨습니다'],
  [
    'library.settings json NOT NULL DEFAULT \'{"a": [1, 2]}\'::json',
    'library.settings: 타입을 그대로 저장할 수 없어 바꿨습니다',
  ],
  [
    'loan loan_prev_id_fkey FOREIGN KEY (prev_id) REFERENCES loan(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED',
    'loan_prev_id_fkey ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED',
  ],
  ['loan.dueAt date', 'loan: 대문자가 있는 이름은 내보낸 DDL에서 소문자가 됩니다'],
  [
    'loan.id integer NOT NULL ALWAYS IDENTITY',
    'loan.id: 자동 증가의 설정을 저장할 수 없어 기본 설정으로 만듭니다',
  ],
  [
    "loan.line_no integer NOT NULL DEFAULT nextval('loan_line_no_seq'::regclass)",
    'loan.line_no: 기본 키가 아닌 컬럼의 자동 증가는',
  ],
  ['loan: id, book_id, library_id, prev_id, line_no, dueAt', 'loan: 대문자가 있는 이름은'],
  [
    'shelf_member shelf_member_pkey PRIMARY KEY (library_id, shelf_no, member_no)',
    'shelf_member: 기본 키의 컬럼 순서를 저장할 수 없어',
  ],
  [
    'shelf_visit shelf_visit_parent_id_fkey FOREIGN KEY (parent_id) REFERENCES shelf_visit(id) MATCH FULL ON UPDATE CASCADE',
    'shelf_visit_parent_id_fkey MATCH FULL ON UPDATE CASCADE',
  ],
  [
    'shelf_visit shelf_visit_parent_id_key UNIQUE NULLS NOT DISTINCT (parent_id)',
    'shelf_visit_parent_id_key NULLS NOT DISTINCT',
  ],
]

it('덤프를 PostgreSQL 로 알아본다', () => {
  expect(detectDialect(DUMP)).toBe('postgresql')
})

describe.skipIf(!process.env.DATABASE_URL)('pg_dump 가져오기 왕복', () => {
  const cleanup: (() => Promise<unknown>)[] = []
  afterEach(async () => {
    for (const fn of cleanup.splice(0).reverse()) await fn()
  })

  it('내보낸 DDL 이 빈 DB 에서 실행되고, 달라진 것은 모두 경고에 있다', async () => {
    const { plan, ddl } = importDump()
    const source = await createScratchDb(SOURCE)
    cleanup.push(source.drop)
    const made = await createScratchDb()
    cleanup.push(made.drop)
    // 모델에 없는 타입은 경고(CREATE TYPE 을 건너뛰었습니다)대로 먼저 만든다
    await made.pool.query("CREATE TYPE public.shelf_state AS ENUM ('open', 'closed')")
    await made.pool.query(ddl)

    const before = await describeSchema(source.pool)
    const after = await describeSchema(made.pool)
    const lost = before.filter((l) => !after.includes(l))
    const warnings = plan.warnings.map((w) => `${w.target}: ${w.message}`)
    expect(lost).toEqual(LOST.map(([line]) => line))
    for (const [line, text] of LOST)
      expect(
        warnings.some((w) => w.includes(text)),
        `${line} ← ${text}`,
      ).toBe(true)
    // 지킨 것이 실제로 비교됐는지 — 0줄끼리 같은 것은 통과가 아니다
    expect(before.length - lost.length).toBeGreaterThan(40)
  })
})
