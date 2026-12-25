import type { Dialect } from './dialect.js'
import { parseNameMeta, type NameMeta } from './name-meta.js'

export type ParsedColumn = {
  name: string
  rawType: string // 원문 그대로. 예: 'NUMBER(10)', 'VARCHAR2(100)'
  notNull: boolean
  defaultValue: string | null
  autoIncrement: boolean
  inlinePk: boolean
  comment: string | null // MySQL 인라인 COMMENT
  /**
   * PostgreSQL 이 읽을 타입 원문. `rawType` 이 앞부분만 집었을 때만 있다
   * (`text[]`, `public.mood`, `timestamp(3) with time zone`).
   * ⚠️ `rawType` 을 넓히지 않는 이유: 다른 방언의 해석이 그 짧은 값에 맞춰져 있다
   * (Oracle `TIMESTAMP(6) WITH TIME ZONE`).
   */
  fullType?: string
}
export type ParsedTable = {
  name: string
  /** 원문에 적힌 스키마(`app.users` 의 `app`). 적지 않았으면 필드를 두지 않는다. */
  schema?: string
  columns: ParsedColumn[]
  /**
   * `)` 뒤 꼬리 절에서 **코멘트 절을 걷어낸 나머지**를 공백 정규화한 원문
   * (`'ENGINE=InnoDB AUTO_INCREMENT=3 DEFAULT CHARSET=utf8mb4'`). 없으면 필드를 두지 않는다.
   *
   * ⚠️ **파서는 해석하지 않는다.** 무엇이 프로젝트 수준 옵션인지 고르는 것은 정책이고,
   * 정책은 `ddl-import.ts` 에 둔다(`skipped` 와 같은 층 분리). `AUTO_INCREMENT=3` 처럼
   * 버려야 할 것도 여기에는 그대로 있다.
   */
  options?: string
}
export type ParsedConstraint =
  | { kind: 'pk'; table: string; schema?: string; name?: string; columns: string[] }
  | { kind: 'unique'; table: string; schema?: string; name: string | null; columns: string[] }
  // oneToOne 은 DBML 파서만 채운다(`-` 연산자). DDL 파서는 채우지 않으므로 undefined 다.
  | {
      kind: 'fk'
      table: string
      schema?: string
      name: string | null
      columns: string[]
      refTable: string
      refSchema?: string
      refColumns: string[]
      oneToOne?: boolean
    }
/** 인덱스 키 하나. `name` 이 null 이면 컬럼이 아니라 식이다. */
export type ParsedIndexKey = {
  name: string | null
  text: string
  desc: boolean
  /** 정렬 방향을 뺀 나머지(`NULLS LAST`, `COLLATE "C"`, 연산자 클래스). 없으면 빈 문자열. */
  extra: string
}
export type ParsedIndex = {
  table: string
  schema?: string
  name: string
  columns: string[]
  unique: boolean
  /** 아래 넷은 `CREATE INDEX` 에서 온 것에만 있다(DBML 에는 없다). */
  keys?: ParsedIndexKey[]
  method?: string
  /** `INCLUDE (…)`, `NULLS NOT DISTINCT`, `WITH (…)` 처럼 컬럼 목록 뒤에 오는 것. `WHERE` 는 뺀다. */
  options?: string
  where?: string
}
export type ParsedComment = { table: string; schema?: string; column: string | null; text: string }
/** `ALTER TABLE … ALTER COLUMN …` 가운데 컬럼 정의로 옮길 수 있는 것. */
export type ParsedColumnAlter = {
  table: string
  schema?: string
  column: string
  change: { kind: 'identity'; text: string } | { kind: 'default'; text: string }
}
export type SkippedStatement = {
  keyword: string
  line: number
  excerpt: string
  /** 테이블 정의 안에서 건너뛴 항목이면 그 테이블. */
  table?: string
  schema?: string
  /** PostgreSQL 가져오기만 이것을 읽어 컬럼에 반영한다. 다른 방언에서는 건너뛴 문장이다. */
  alter?: ParsedColumnAlter
}
/**
 * 읽기는 했지만 모델에 담을 자리가 없는 것. **파서는 사실만 적는다** — 어느 방언에서 어떤 문구로
 * 알릴지는 `ddl-import.ts` 가 정한다.
 */
export type ParsedLoss = {
  table: string
  schema?: string
  /** 컬럼에 붙은 것이면 그 컬럼. */
  column?: string
  kind:
    | 'fk-option'
    | 'constraint-option'
    | 'check'
    | 'generated'
    | 'collation'
    | 'identity'
    | 'unlogged'
    | 'quoted-case'
  detail: string
}

export type ParsedDdl = {
  tables: ParsedTable[]
  constraints: ParsedConstraint[]
  indexes: ParsedIndex[]
  comments: ParsedComment[]
  skipped: SkippedStatement[]
  /** 담지 못한 것. 하나도 없으면 필드를 두지 않는다. */
  losses?: ParsedLoss[]
  /**
   * 덤프 머릿말이 실어 온 「조합된 이름 → 부분」. 없으면 undefined.
   * ⚠️ 옵셔널이라 기존 테스트의 ParsedDdl 리터럴이 안 깨진다.
   */
  nameMeta?: NameMeta
}

/** 주석을 걷어낸 한 문장과 원문에서의 시작 줄 번호(1-based). */
export type RawStatement = { text: string; line: number }

/**
 * `text[i]` 의 `[` 가 MSSQL 식별자가 아니라 PostgreSQL 배열의 대괄호인가. `depth` 는 이미 열린 배열
 * 대괄호의 수다. 배열은 바로 앞이 `ARRAY` 이거나(`ARRAY['a']`), 이름·괄호에 붙어서 비었거나 숫자만
 * 든 것이다(`text[]`, `v[1]`).
 *
 * ⚠️ 배열을 식별자로 읽으면 안의 `]`(`ARRAY['a]b']`)에서 끝난 줄 알고 따옴표의 짝이 어긋나, **뒤의
 * 문장이 통째로 문자열이 되어 사라진다.**
 */
function isArrayBracket(text: string, i: number, depth: number): boolean {
  if (depth > 0) return true
  if (/\bARRAY\s*$/i.test(text.slice(Math.max(0, i - 12), i))) return true
  return /[\w$"\])]/.test(text[i - 1] ?? '') && /^\[\s*\d*\s*\]/.test(text.slice(i, i + 16))
}

/**
 * PostgreSQL 달러 인용(`$$ … $$`, `$tag$ … $tag$`)이 `i` 에서 시작하면 끝 다음 위치를 돌려준다.
 * 닫히지 않으면 인용이 아니다.
 */
function dollarQuoteEnd(src: string, i: number): number | null {
  if (/[\w$]/.test(src[i - 1] ?? '')) return null
  const tag = /^\$(?:[A-Za-z_]\w*)?\$/.exec(src.slice(i, i + 64))?.[0]
  if (tag === undefined) return null
  const end = src.indexOf(tag, i + tag.length)
  return end < 0 ? null : end + tag.length
}

/**
 * 주석을 제거하고 문장을 나눈다. 문자열 리터럴('…', 이스케이프 '')과 따옴표 식별자
 * ("…", `…`, […]) 안에서는 어떤 구분자·주석 기호도 해석하지 않는다.
 * 줄 번호는 원문 기준이므로 주석을 지워도 어긋나지 않는다.
 *
 * `pg_dump` 가 내는 것 셋도 여기서 다룬다 — 함수 본문의 달러 인용, `\restrict` 같은 psql 명령 줄,
 * `COPY … FROM stdin;` 뒤의 자료 줄. 셋 다 안에 `;` 와 `'` 가 자유롭게 들어 있어, SQL 로 읽으면
 * 뒤의 문장까지 어긋난다.
 */
export function splitStatements(ddl: string): RawStatement[] {
  // CRLF·CR을 LF로 통일한다. 줄 수가 바뀌지 않으므로 줄 번호는 그대로 유지되고,
  // '/' 구분자 판정처럼 줄 끝을 보는 로직이 \r에 걸리지 않는다.
  const src = ddl.replace(/\r\n?/g, '\n')
  const out: RawStatement[] = []
  let buf = ''
  let line = 1
  let startLine = 1
  let started = false
  let arrayDepth = 0
  // MySQL 의 `DELIMITER $$` 는 `$$` 를 구분자로 쓴다 — 달러 인용으로 읽으면 짝이 어긋난다.
  const dollarQuotes = !/^\s*DELIMITER\s/im.test(src)

  const flush = (): string => {
    const text = buf.trim()
    if (text !== '') out.push({ text, line: startLine })
    buf = ''
    started = false
    arrayDepth = 0
    return text
  }

  for (let i = 0; i < src.length; i++) {
    const c = src[i]!
    const next = src[i + 1]

    if (c === '\n') {
      line += 1
      buf += c
      continue
    }

    // psql 명령 줄(`\restrict …`, `\connect …`) — 문장 사이의 줄 첫머리에만 온다
    if (c === '\\' && !started && (i === 0 || src[i - 1] === '\n')) {
      while (i < src.length && src[i] !== '\n') i++
      i--
      continue
    }
    // 달러 인용
    if (c === '$' && dollarQuotes) {
      const end = dollarQuoteEnd(src, i)
      if (end !== null) {
        const body = src.slice(i, end)
        if (!started) {
          startLine = line
          started = true
        }
        buf += body
        line += body.split('\n').length - 1
        i = end - 1
        continue
      }
    }
    // 줄 주석
    if (c === '-' && next === '-') {
      while (i < src.length && src[i] !== '\n') i++
      i--
      continue
    }
    // 블록 주석
    if (c === '/' && next === '*') {
      i += 2
      while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) {
        if (src[i] === '\n') line += 1
        i++
      }
      i += 1
      continue
    }
    // 문자열 리터럴 — '' 이스케이프 포함
    if (c === "'") {
      if (!started) {
        startLine = line
        started = true
      }
      buf += c
      i++
      while (i < src.length) {
        if (src[i] === "'" && src[i + 1] === "'") {
          buf += "''"
          i += 2
          continue
        }
        if (src[i] === "'") {
          buf += "'"
          break
        }
        if (src[i] === '\n') line += 1
        buf += src[i]!
        i++
      }
      continue
    }
    // 따옴표 식별자 — 내용은 그대로 실어 보낸다(해제는 unquoteIdentifier가 한다)
    if (c === '[' && isArrayBracket(src, i, arrayDepth)) {
      arrayDepth++
      buf += c
      continue
    }
    if (c === ']' && arrayDepth > 0) arrayDepth--
    if (c === '"' || c === '`' || c === '[') {
      const close = c === '[' ? ']' : c
      if (!started) {
        startLine = line
        started = true
      }
      buf += c
      i++
      while (i < src.length) {
        if (src[i] === close && src[i + 1] === close) {
          buf += close + close
          i += 2
          continue
        }
        if (src[i] === close) {
          buf += close
          break
        }
        if (src[i] === '\n') line += 1
        buf += src[i]!
        i++
      }
      continue
    }
    // 구분자
    if (c === ';') {
      const text = flush()
      // COPY 의 자료는 `\.` 줄까지다
      if (/^COPY\b.*\bFROM\s+stdin\b/is.test(text)) {
        const end = /\n\\\.(?=\n|$)/.exec(src.slice(i))
        if (end) {
          const next = i + end.index + end[0].length
          line += src.slice(i, next).split('\n').length - 1
          i = next - 1
        }
      }
      continue
    }
    // Oracle 스크립트의 / — 줄에 그것만 있을 때만 구분자다
    if (
      c === '/' &&
      /(^|\n)[ \t]*$/.test(buf.slice(-40)) &&
      /^[ \t]*(\n|$)/.test(src.slice(i + 1))
    ) {
      flush()
      continue
    }

    if (!started && c.trim() !== '') {
      startLine = line
      started = true
    }
    buf += c
  }
  flush()
  return out
}

/** 스키마 접두사를 떼고 따옴표를 벗긴다. 따옴표 안의 점은 구분자가 아니다. */
export function unquoteIdentifier(raw: string): string {
  const parts: string[] = []
  let cur = ''
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i]!
    if (c === '"' || c === '`' || c === '[') {
      const close = c === '[' ? ']' : c
      i++
      while (i < raw.length) {
        if (raw[i] === close && raw[i + 1] === close) {
          cur += close
          i += 2
          continue
        }
        if (raw[i] === close) break
        cur += raw[i]!
        i++
      }
      continue
    }
    if (c === '.') {
      parts.push(cur)
      cur = ''
      continue
    }
    cur += c
  }
  parts.push(cur)
  return parts[parts.length - 1]!.trim()
}

const SIGNATURES: Array<{ dialect: Dialect; pattern: RegExp; weight: number }> = [
  { dialect: 'mysql', pattern: /\bAUTO_INCREMENT\b/i, weight: 3 },
  { dialect: 'mysql', pattern: /`/, weight: 2 },
  { dialect: 'mysql', pattern: /\bENGINE\s*=/i, weight: 2 },
  { dialect: 'mysql', pattern: /\b(LONGTEXT|LONGBLOB|TINYINT)\b/i, weight: 2 },
  { dialect: 'oracle', pattern: /\bVARCHAR2\b/i, weight: 3 },
  { dialect: 'oracle', pattern: /\bNUMBER\s*\(/i, weight: 2 },
  { dialect: 'oracle', pattern: /\b(CLOB|NCLOB|BINARY_DOUBLE|BINARY_FLOAT)\b/i, weight: 2 },
  // `GENERATED … AS IDENTITY (…)` 는 PostgreSQL·Oracle 의 것이다
  { dialect: 'mssql', pattern: /(?<!\bAS\s+)\bIDENTITY\s*\(/i, weight: 3 },
  { dialect: 'mssql', pattern: /\[[A-Za-z_]/, weight: 2 },
  {
    dialect: 'mssql',
    pattern: /\b(NVARCHAR|UNIQUEIDENTIFIER|DATETIME2|DATETIMEOFFSET)\b/i,
    weight: 2,
  },
  { dialect: 'postgresql', pattern: /\b(BIGSERIAL|SMALLSERIAL|SERIAL)\b/i, weight: 3 },
  { dialect: 'postgresql', pattern: /\b(JSONB|TIMESTAMPTZ|BYTEA)\b/i, weight: 3 },
  // pg_dump 의 머리말. 이것이 있으면 다른 단서가 무엇이든 PostgreSQL 이다
  {
    dialect: 'postgresql',
    pattern: /^SELECT pg_catalog\.set_config\('search_path'/m,
    weight: 20,
  },
  { dialect: 'postgresql', pattern: /\bALTER\s+TABLE\s+ONLY\b/i, weight: 3 },
]

/**
 * 특징 토큰 점수제. 1등이 없거나 동점이면 null(사용자가 고른다).
 *
 * ⚠️ **DDL 텍스트 전용이다. DBML 에 태우지 마라.** DBML 의 속성 문법(`[pk, increment, …]`)이
 * 위 mssql 대괄호 식별자 시그니처 `/\[[A-Za-z_]/` 를 **항상** 때린다 — 다른 단서가 없으면
 * 어떤 DBML 이든 mssql 이 나온다(실측: mysql 프로젝트가 낸 DBML 을 되읽자 mssql 로
 * 읽혔다). DBML 의 방언은 `Project { database_type }` 이고 `dialectFromDatabaseType` 이 그것을
 * 푼다 — 웹의 `ddl-import-dialog.tsx` 와 CLI 의 `import.ts`(`resolveDialect`) 가 둘 다 그렇게
 * 갈라 쓴다.
 */
export function detectDialect(ddl: string): Dialect | null {
  const score: Record<Dialect, number> = { postgresql: 0, mysql: 0, oracle: 0, mssql: 0 }
  for (const s of SIGNATURES) if (s.pattern.test(ddl)) score[s.dialect] += s.weight
  const ranked = (Object.entries(score) as Array<[Dialect, number]>).sort((a, b) => b[1] - a[1])
  const [top, second] = ranked
  if (!top || top[1] === 0) return null
  if (second && second[1] === top[1]) return null
  return top[0]
}

/** 문장 앞머리에서 skipped에 남길 키워드를 뽑는다. */
function statementKeyword(text: string): string {
  const t = text.replace(/\s+/g, ' ').trim().toUpperCase()
  const two =
    /^(CREATE\s+(?:TABLE|INDEX|UNIQUE\s+INDEX|SEQUENCE|VIEW|TRIGGER|PROCEDURE|FUNCTION)|ALTER\s+TABLE|COMMENT\s+ON)\b/.exec(
      t,
    )
  if (two) return two[1]!.replace(/\s+/g, ' ')
  return /^[A-Z_]+/.exec(t)?.[0] ?? '?'
}

/** 괄호 깊이 0의 쉼표로만 나눈다. 문자열 리터럴·따옴표 식별자 안은 건너뛴다. */
function splitTopLevel(body: string): string[] {
  const out: string[] = []
  let cur = ''
  let depth = 0
  let arrayDepth = 0
  for (let i = 0; i < body.length; i++) {
    const c = body[i]!
    if (c === '[' && isArrayBracket(body, i, arrayDepth)) {
      arrayDepth++
      cur += c
      continue
    }
    if (c === ']' && arrayDepth > 0) arrayDepth--
    if (c === "'" || c === '"' || c === '`' || c === '[') {
      const close = c === '[' ? ']' : c
      cur += c
      i++
      while (i < body.length) {
        if (body[i] === close && body[i + 1] === close) {
          cur += close + close
          i += 2
          continue
        }
        cur += body[i]!
        if (body[i] === close) break
        i++
      }
      continue
    }
    if (c === '(') depth++
    if (c === ')') depth--
    if (c === ',' && depth === 0 && arrayDepth === 0) {
      out.push(cur.trim())
      cur = ''
      continue
    }
    cur += c
  }
  if (cur.trim() !== '') out.push(cur.trim())
  return out
}

/** '(A, B)' 같은 괄호 목록을 식별자 배열로. */
function identifierList(inner: string): string[] {
  return splitTopLevel(inner).map((s) => unquoteIdentifier(s.replace(/\s+(ASC|DESC)$/i, '').trim()))
}

/** 문자열의 첫 최상위 괄호 쌍의 내용과 그 뒤 꼬리를 돌려준다. */
function firstParenGroup(text: string): { inner: string; tail: string } | null {
  const start = text.indexOf('(')
  if (start < 0) return null
  let depth = 0
  let arrayDepth = 0
  for (let i = start; i < text.length; i++) {
    const c = text[i]!
    if (c === '[' && isArrayBracket(text, i, arrayDepth)) {
      arrayDepth++
      continue
    }
    if (c === ']' && arrayDepth > 0) arrayDepth--
    if (c === "'" || c === '"' || c === '`' || c === '[') {
      const close = c === '[' ? ']' : c
      i++
      while (i < text.length && text[i] !== close) i++
      continue
    }
    if (c === '(') depth++
    else if (c === ')') {
      depth--
      if (depth === 0) return { inner: text.slice(start + 1, i), tail: text.slice(i + 1) }
    }
  }
  return null
}

const AUTO_INCREMENT_PATTERNS = [
  /\bAUTO_INCREMENT\b/i, // mysql
  /\bIDENTITY\b/i, // mssql, oracle
  /\bGENERATED\s+(BY\s+DEFAULT|ALWAYS)\s+AS\s+IDENTITY\b/i,
]
const SERIAL_TYPES = /^(SERIAL|BIGSERIAL|SMALLSERIAL)$/i

/**
 * 인용 구간 — 문자열 리터럴(`'…'`)과 따옴표 식별자(`"…"`, `` `…` ``, `[…]`) — 을 여는·닫는
 * 따옴표까지 통째로 같은 길이의 자리표시 문자로 덮는다. 키워드 스캔이 코멘트·기본값 안의
 * 단어나 `"unique"` 같은 식별자를 구조 키워드로 오인하지 않게 하는 장치다
 * (사용자 DDL의 `model_indexes."unique" boolean not null`이 실제 사례다).
 *
 * **네 종류를 한 번의 좌→우 스캔에서 함께 처리하는 것이 핵심이다.** 리터럴과 식별자를 각각
 * 독립된 스캔으로 돌리면 어느 쪽을 먼저 돌려도 반대편에 구멍이 생긴다 — 리터럴이 먼저면
 * `"o'brien"`의 아포스트로피를 문자열 시작으로 오인해 뒤를 통째로 덮고, 식별자가 먼저면
 * `DEFAULT '{"a": 1}'`(PostgreSQL jsonb)의 큰따옴표를 식별자 시작으로 오인한다. 이 파일의
 * splitStatements·splitTopLevel·unquoteIdentifier가 모두 같은 관례를 따른다.
 *
 * 길이를 보존하므로 마스킹본에서 찾은 인덱스를 원본에 그대로 쓸 수 있다(코드 유닛 단위 순회 —
 * 서로게이트 페어를 한 글자로 묶으면 길이가 줄어 뒤쪽 인덱스가 어긋난다).
 *
 * 자리표시 문자는 일부러 공백이 아닌 것(`#`)을 쓴다. DEFAULT 값 자체가 통째로 문자열
 * 리터럴일 때(예: `DEFAULT '01' NOT NULL`) 마스킹된 값을 공백으로 채우면 그 앞뒤의
 * 진짜 공백과 구분이 안 돼 하나의 연속된 공백 구간으로 합쳐진다. 그러면 종결 키워드를
 * 찾는 `\s+`류 정규식이 탐욕적으로 그 구간을 통째로 삼키거나(값 손실), 반대로 값 뒤의
 * 실제 키워드 일부(`NOT`)까지 값으로 삼켜버리는(`'01' NOT`처럼) 오류가 난다. 자리표시를
 * 공백이 아닌 문자로 두면 원래(마스킹 전) 따옴표 문자가 비공백이라 경계가 또렷했던
 * 동작이 그대로 재현된다.
 */
function maskQuoted(text: string): string {
  const FILL = '#'
  let out = ''
  let arrayDepth = 0
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!
    if (c === '[' && isArrayBracket(text, i, arrayDepth)) {
      arrayDepth++
      out += c
      continue
    }
    if (c === ']' && arrayDepth > 0) arrayDepth--
    const close = c === "'" || c === '"' || c === '`' ? c : c === '[' ? ']' : null
    if (close === null) {
      out += c
      continue
    }
    out += FILL
    i++
    while (i < text.length) {
      if (text[i] === close && text[i + 1] === close) {
        out += FILL + FILL
        i += 2
        continue
      }
      if (text[i] === close) {
        out += FILL
        break
      }
      out += FILL
      i++
    }
  }
  return out
}

/**
 * 괄호 **안**(깊이 1 이상)의 내용을 같은 길이의 자리표시로 덮는다. 컬럼 수준 CHECK
 * 식(`CHECK (T.UNIQUE = 1)`) 안의 단어가 제약 키워드로 새지 않게 한다.
 * 괄호 문자 자체는 남긴다 — 덮어야 하는 것은 내용이고, 구분자까지 지워도 얻는 것이 없다.
 */
function maskParenContents(text: string): string {
  const FILL = '#'
  let out = ''
  let depth = 0
  // 코드 유닛 단위로 순회한다. for…of는 서로게이트 페어를 문자 하나로 묶어 주는데,
  // 그것을 FILL 한 글자로 덮으면 길이가 줄어 뒤쪽 인덱스가 통째로 어긋난다.
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!
    if (c === '(') {
      out += c
      depth++
      continue
    }
    if (c === ')') {
      depth = Math.max(0, depth - 1)
      out += c
      continue
    }
    out += depth > 0 ? FILL : c
  }
  return out
}

/**
 * 구조 키워드의 **위치**를 찾기 위한 사본을 만든다. 인용 구간과 괄호 안 내용을 자리표시로
 * 덮는다. 값은 언제나 원본에서 잘라낸다(이 파일의 관례 — parseColumnDef와 MySQL 꼬리
 * COMMENT가 이미 같은 방식이다). 길이가 보존되므로 인덱스를 그대로 공유한다.
 *
 * **두 단계의 순서는 바꿀 수 없다.** 괄호 깊이는 인용이 전부 덮인 뒤에 세야 한다 — 그래야
 * 리터럴·식별자 안의 괄호(`DEFAULT '(1)'`, `COLLATE "a(b"`)가 깊이를 어긋나게 하지 않는다.
 * (인용 4종 사이에는 순서가 없다 — maskQuoted가 한 번의 스캔으로 처리한다.)
 */
function maskForKeywordScan(text: string): string {
  return maskParenContents(maskQuoted(text))
}

/**
 * 식별자 한 조각 — 방언 4종의 따옴표 형태 또는 인용하지 않은 이름.
 * 인용 없는 이름을 **부정 문자 클래스**로 둔다. `[A-Za-z_][\w$]*`(JS의 `\w`는 ASCII 전용)로
 * 하면 인용 없는 비ASCII 이름(`REFERENCES 회원`, `회원번호 int`)이 통째로 버려진다 —
 * 한글 물리명을 쓰는 조직에서 실제로 겪는다. 여기서 제외하는 문자는 전부 SQL 구분자이거나
 * 인용 문자라 인용 없는 식별자에는 어떤 방언에서도 들어갈 수 없다.
 * 이 파일의 식별자 정규식은 전부 이것을 쓴다 — 같은 이름이 경로에 따라 살거나 죽으면 안 된다.
 */
const IDENT_PART = String.raw`(?:"(?:[^"]|"")*"|\`(?:[^\`]|\`\`)*\`|\[(?:[^\]]|\]\])*\]|[^\s(),;."\`\[\]]+)`
/** `schema.name`처럼 점으로 이어진 이름 전체. */
const QUALIFIED_NAME = `${IDENT_PART}(?:\\s*\\.\\s*${IDENT_PART})*`

/** 이름의 테이블 조각과 스키마 조각. `...tableRef(raw)` 로 펼쳐 쓴다. */
function tableRef(raw: string): { table: string; schema?: string } {
  const parts = splitQualified(raw)
  const table = unquoteIdentifier(raw)
  return parts.length > 1 ? { table, schema: parts[parts.length - 2]! } : { table }
}

function addLoss(out: ParsedDdl, loss: ParsedLoss): void {
  ;(out.losses ??= []).push(loss)
}

/**
 * 따옴표로 감싼 이름에 대문자가 있으면 적어 둔다. 내보내기는 대문자가 있다는 이유로 인용하지 않으므로
 * PostgreSQL 에서는 소문자 이름이 된다.
 */
function noteQuotedCase(
  out: ParsedDdl,
  ref: { table: string; schema?: string },
  raw: string | undefined,
): void {
  const last = raw?.trim() ?? ''
  if (!last.endsWith('"')) return
  const name = unquoteIdentifier(last)
  if (name !== name.toLowerCase()) addLoss(out, { ...ref, kind: 'quoted-case', detail: name })
}

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim()

/**
 * PostgreSQL 타입 원문 전체. 스키마가 붙은 타입, 따옴표 타입, 배열, 정밀도 뒤의 시간대까지 집는다.
 * ⚠️ 앞부분만 집으면 `text[]` 이 `text` 가, `public.mood` 가 `public` 이 된다.
 */
const PG_IDENT = String.raw`(?:[A-Za-z_][\w$]*|"(?:[^"]|"")*")`
const FULL_TYPE_RE = new RegExp(
  String.raw`^(?:DOUBLE\s+PRECISION|(?:CHARACTER|BIT)\s+VARYING|INTERVAL(?:\s+(?:YEAR|MONTH|DAY|HOUR|MINUTE|SECOND)(?:\s+TO\s+(?:MONTH|HOUR|MINUTE|SECOND))?)?(?![\w$])|${PG_IDENT}(?:\.${PG_IDENT})*)` +
    String.raw`(?:\s*\([^)]*\))?(?:\s+WITH(?:OUT)?\s+TIME\s+ZONE)?(?:(?:\s*\[\s*\d*\s*\])+|\s+ARRAY\b)?(?:\s+(?:UNSIGNED|ZEROFILL))*`,
  'i',
)
/** 따옴표 타입을 받으면 컬럼으로 오인될 수 있는 테이블 수준 절의 첫 단어. */
const NOT_A_COLUMN = /^(?:KEY|INDEX|FULLTEXT|SPATIAL|LIKE|EXCLUDE|PERIOD|CONSTRAINT)$/i

/** 컬럼 정의 첫머리의 컬럼 이름. */
const COLUMN_NAME_RE = new RegExp(String.raw`^\s*(${IDENT_PART})\s*(.*)$`, 's')

function parseColumnDef(def: string): { column: ParsedColumn; attrs: string } | null {
  const nameMatch = COLUMN_NAME_RE.exec(def)
  if (!nameMatch) return null
  const name = unquoteIdentifier(nameMatch[1]!)
  const rest = nameMatch[2]!.trim()
  if (rest === '') return null

  // 타입 = 첫 토큰(공백 허용 조합 포함) + 선택적 괄호 + 선택적 수치 접미(UNSIGNED·ZEROFILL)
  // ⚠️ 접미를 여기서 함께 집어야 `dialect.ts` 의 `splitSqlType` 에 닿는다 — 남겨 두면 `attrs`
  // 로 흘러가 **아무도 줍지 않는다.** 달라지는 것은 `attrs` 의 시작 경계뿐이라 ddl-parser.md
  // 「마스킹은 길이를 보존해야 한다」는 그대로다(attrsScan 을 잘린 뒤 문자열에서 만든다).
  // ⚠️ 괄호 앞 공백은 `(?:\s*\(…\))?` 로 **괄호와 한 묶음**이어야 한다. 바깥에 `\s*` 로 두면
  // 그것이 `int unsigned` 의 공백을 먼저 먹어 뒤의 `\s+UNSIGNED` 가 못 맞고, 앵커가 없어
  // 역추적도 일어나지 않아 조용히 `int` 만 집는다(실측).
  const typeMatch =
    /^((?:DOUBLE\s+PRECISION|CHARACTER\s+VARYING|TIMESTAMP\s+WITH(?:OUT)?\s+TIME\s+ZONE|[A-Za-z_][\w$]*)(?:\s*\([^)]*\))?(?:\s+(?:UNSIGNED|ZEROFILL))*)/i.exec(
      rest,
    )
  const fullMatch = NOT_A_COLUMN.test(nameMatch[1]!) ? null : FULL_TYPE_RE.exec(rest)
  if (!typeMatch && !fullMatch) return null
  const fullType = fullMatch ? oneLine(fullMatch[0]) : null
  const rawType = typeMatch ? oneLine(typeMatch[1]!) : fullType!
  const attrs = rest.slice(
    Math.max(typeMatch ? typeMatch[0].length : 0, fullMatch ? fullMatch[0].length : 0),
  )

  // 구조 키워드(NOT NULL·PRIMARY KEY·자동증가 등) 판정은 인용 구간 안의 내용에 속으면
  // 안 되므로 그것을 덮은 마스킹본에서 찾는다. comment 내용 자체가 필요한 commentMatch만
  // 예외적으로 원본 attrs를 그대로 쓴다.
  // 괄호 안도 덮는다 — `GENERATED ALWAYS AS ((a IS NOT NULL))` 의 NOT NULL 은 컬럼의 것이 아니다.
  const attrsScan = maskForKeywordScan(attrs)

  // 'GENERATED BY DEFAULT AS IDENTITY'의 DEFAULT가 기본값 절로 오인되지 않게 먼저 걷어낸다.
  // (MSSQL의 IDENTITY(1,1)에는 DEFAULT가 없어 영향이 없다.)
  const attrsForDefault = attrs.replace(
    /\bGENERATED\s+(?:BY\s+DEFAULT|ALWAYS)\s+AS\s+IDENTITY\b(?:\s*\([^)]*\))?/gi,
    ' ',
  )
  // DEFAULT 절의 시작·끝 위치는 마스킹본에서 찾는다(문자열 안의 DEFAULT·종결 키워드에
  // 속지 않기 위해). attrsForDefault와 길이가 같은 마스킹본이라 인덱스를 원본에 그대로 쓸 수 있다.
  const maskedForDefault = maskForKeywordScan(attrsForDefault)
  const dIdx = maskedForDefault.search(/\bDEFAULT\s/i)
  let defaultValue: string | null = null
  if (dIdx >= 0) {
    // 종결 키워드에 CONSTRAINT 가 들어 있어야 한다 — 컬럼 제약은 `[CONSTRAINT 이름] 제약`
    // 시퀀스라 DEFAULT 바로 뒤에 올 수 있고, 없으면 기본값이 제약명까지 삼킨다.
    const end =
      /^DEFAULT\s+.+?(?=\s+(?:NOT\s+NULL|NULL|PRIMARY\s+KEY|UNIQUE|REFERENCES|CONSTRAINT|COMMENT|COLLATE|CHECK)\b|$)/is.exec(
        maskedForDefault.slice(dIdx),
      )
    if (end)
      defaultValue = attrsForDefault
        .slice(dIdx, dIdx + end[0].length)
        .replace(/^DEFAULT\s+/i, '')
        .trim()
  }
  const commentMatch = /\bCOMMENT\s+'((?:[^']|'')*)'/is.exec(attrs)

  return {
    column: {
      name,
      rawType,
      notNull: /\bNOT\s+NULL\b/i.test(attrsScan) || /\bPRIMARY\s+KEY\b/i.test(attrsScan),
      defaultValue,
      autoIncrement:
        AUTO_INCREMENT_PATTERNS.some((p) => p.test(attrsScan)) || SERIAL_TYPES.test(rawType),
      inlinePk: /\bPRIMARY\s+KEY\b/i.test(attrsScan),
      comment: commentMatch ? commentMatch[1]!.replace(/''/g, "'") : null,
      ...(fullType !== null && fullType !== rawType ? { fullType } : {}),
    },
    // 인라인 제약(UNIQUE·REFERENCES)은 전부 타입 뒤의 이 구간에만 온다. 컬럼 이름이
    // 구조 키워드와 같아도(`"unique" boolean`) 여기 들어오지 않으므로 구조적으로 안전하다.
    attrs,
  }
}

/**
 * REFERENCES 뒤의 부모 테이블 이름을 잡는다.
 * 이름을 **식별자 문법으로** 끊으므로 꼬리 절(ON DELETE/RELY/NOT DEFERRABLE…)이나
 * 뒤따르는 다른 절(CHECK·DEFAULT)이 이름에 섞이지 않는다. 종결 키워드를 열거하던 옛 방식은
 * 목록에 없는 키워드(CHECK 등)를 만나면 그것을 이름의 일부로 삼켰다.
 */
const REFERENCES_TARGET_RE = new RegExp(String.raw`REFERENCES\s+(${QUALIFIED_NAME})`, 'i')

/** 인라인 제약 앞에 옵션으로 붙는 `CONSTRAINT <이름>`. 훑을 때마다 새 정규식을 만든다(lastIndex 공유 금지). */
const CONSTRAINT_NAME_SRC = String.raw`\bCONSTRAINT\s+(${IDENT_PART})`

/**
 * REFERENCES 절 하나를 해석한다. **세 호출처가 공유한다** — 테이블 수준 FK(parseCreateTable),
 * ALTER TABLE ADD CONSTRAINT FK(parseAlterTable), 컬럼 인라인 REFERENCES.
 *
 * 참조 컬럼 목록은 **부모 이름이 끝난 자리에서 곧장(공백만 사이에 두고) 괄호가 열릴 때만**
 * 인정한다. 그냥 첫 괄호를 집으면 `REFERENCES T CHECK (X > 0)`이나
 * `REFERENCES T DEFAULT now()`의 괄호를 참조 컬럼으로 잘못 읽는다.
 * 목록이 없으면 `refColumns: []` — "부모 PK 암묵 참조"라는 뜻이고 하류(planDdlImport)가
 * 부모 PK를 아는 자리에서 해석한다.
 */
function parseReferencesClause(
  text: string,
): { ref: { refTable: string; refSchema?: string; refColumns: string[] }; options: string } | null {
  // 키워드 위치는 마스킹본에서 찾고 값은 원본에서 잘라낸다(이 파일의 관례).
  const kw = maskForKeywordScan(text).search(/\bREFERENCES\s/i)
  if (kw < 0) return null
  const from = text.slice(kw)
  const m = REFERENCES_TARGET_RE.exec(from)
  if (!m) return null
  let rest = from.slice(m.index + m[0].length)
  let refColumns: string[] = []
  if (/^\s*\(/.test(rest)) {
    const g = firstParenGroup(rest)
    if (g) {
      refColumns = identifierList(g.inner)
      rest = g.tail
    }
  }
  const { table, schema } = tableRef(m[1]!.trim())
  return {
    ref: { refTable: table, ...(schema === undefined ? {} : { refSchema: schema }), refColumns },
    options: fkOptions(rest),
  }
}

/** 참조 동작 가운데 기본값이 아닌 것만 모은다. 기본값(`NO ACTION` 등)은 없는 것과 같다. */
function fkOptions(tail: string): string {
  const scan = maskQuoted(tail)
  const re =
    /\bON\s+(?:DELETE|UPDATE)\s+(?:CASCADE|RESTRICT|SET\s+(?:NULL|DEFAULT)(?:\s*\([^)]*\))?)|\bMATCH\s+(?:FULL|PARTIAL)\b|(?<!\bNOT\s+)\bDEFERRABLE\b|\bINITIALLY\s+DEFERRED\b|\bNOT\s+(?:VALID|ENFORCED)\b/gi
  return [...scan.matchAll(re)]
    .map((m) => oneLine(tail.slice(m.index, m.index + m[0].length)))
    .join(' ')
}

/**
 * 컬럼 정의의 속성 구간에서 인라인 제약(UNIQUE·REFERENCES)을 읽는다.
 *
 * 컬럼 수준 제약은 `[CONSTRAINT 이름] 제약`이 이어지는 시퀀스이고, 이름은 **바로 뒤에 오는
 * 제약 하나**에만 걸린다(사이에 공백만 있을 때). PRIMARY KEY는 parseColumnDef의 inlinePk가
 * 이미 다루고 ParsedConstraint의 pk 변형에는 이름 자리가 없어 여기서 취급하지 않는다.
 */
function parseInlineColumnConstraints(
  out: ParsedDdl,
  tref: { table: string; schema?: string },
  column: string,
  attrs: string,
): void {
  const scan = maskForKeywordScan(attrs)

  const names: Array<{ end: number; name: string }> = []
  const nameRe = new RegExp(CONSTRAINT_NAME_SRC, 'gi')
  let nm: RegExpExecArray | null
  while ((nm = nameRe.exec(scan)) !== null) {
    const end = nm.index + nm[0].length
    names.push({ end, name: unquoteIdentifier(attrs.slice(end - nm[1]!.length, end)) })
  }
  const nameAt = (pos: number): string | null =>
    names.find((n) => n.end <= pos && scan.slice(n.end, pos).trim() === '')?.name ?? null

  // 컬럼 수준 UNIQUE. 테이블 수준 `UNIQUE (…)`가 여기로 새어 이중 계수되는 일은 구조적으로
  // 없다 — 항목 첫머리 판정(`/^UNIQUE\b/i.test(body)`)이 먼저 걸러 `continue` 하므로 그 형태는
  // 컬럼 경로에 애초에 오지 않는다. 그 불변식은 테스트가 라우팅 수준에서 잠근다.
  const uniqueRe = /\bUNIQUE\b/gi
  let um: RegExpExecArray | null
  while ((um = uniqueRe.exec(scan)) !== null) {
    out.constraints.push({ kind: 'unique', ...tref, name: nameAt(um.index), columns: [column] })
  }

  // 컬럼 정의 하나에 REFERENCES는 많아야 하나다.
  const refIdx = scan.search(/\bREFERENCES\s/i)
  if (refIdx >= 0) {
    const parsed = parseReferencesClause(attrs.slice(refIdx))
    if (parsed) {
      const name = nameAt(refIdx)
      out.constraints.push({ kind: 'fk', ...tref, name, columns: [column], ...parsed.ref })
      if (parsed.options !== '')
        addLoss(out, {
          ...tref,
          kind: 'fk-option',
          detail: oneLine(`${name ?? column} ${parsed.options}`),
        })
    }
  }

  const withColumn = { ...tref, column }
  // 괄호를 여는 자리에서 원본을 잘라 식까지 싣는다.
  const clauseAt = (index: number): string => {
    const group = firstParenGroup(attrs.slice(index))
    return oneLine(
      group ? attrs.slice(index, attrs.length - group.tail.length) : attrs.slice(index),
    )
  }
  for (const m of scan.matchAll(/\bCHECK\s*\(/gi))
    addLoss(out, { ...withColumn, kind: 'check', detail: clauseAt(m.index) })
  const generated = /\bGENERATED\s+ALWAYS\s+AS\s*\(/i.exec(scan)
  if (generated)
    addLoss(out, { ...withColumn, kind: 'generated', detail: clauseAt(generated.index) })
  const collation = new RegExp(String.raw`\bCOLLATE\s+(${QUALIFIED_NAME})`, 'i').exec(attrs)
  if (collation && /\bCOLLATE\b/i.test(scan))
    addLoss(out, { ...withColumn, kind: 'collation', detail: oneLine(collation[0]) })
  const identity = /\bGENERATED\s+(?:ALWAYS|BY\s+DEFAULT)\s+AS\s+IDENTITY\b.*/is.exec(scan)
  if (identity) noteIdentity(out, withColumn, attrs.slice(identity.index))
}

/** 내보내기가 되살리지 못하는 자동 증가 설정(`ALWAYS`, 기본값이 아닌 시퀀스 옵션)을 적는다. */
function noteIdentity(
  out: ParsedDdl,
  { table, schema, column }: { table: string; schema?: string; column: string },
  text: string,
): void {
  const ref = { table, ...(schema === undefined ? {} : { schema }), column }
  const lost: string[] = []
  if (/^\s*(?:ADD\s+)?GENERATED\s+ALWAYS\b/i.test(text)) lost.push('GENERATED ALWAYS')
  const options = /\bAS\s+IDENTITY\s*(?=\()/i.exec(text)
  const group = options ? firstParenGroup(text.slice(options.index)) : null
  if (group) {
    const inner = group.inner
    for (const re of [
      /\bSTART\s+(?:WITH\s+)?(?!1\b)-?\d+/i,
      /\bINCREMENT\s+(?:BY\s+)?(?!1\b)-?\d+/i,
      /(?<!\bNO\s+)\bMINVALUE\s+-?\d+/i,
      /(?<!\bNO\s+)\bMAXVALUE\s+-?\d+/i,
      /\bCACHE\s+(?!1\b)\d+/i,
      /(?<!\bNO\s+)\bCYCLE\b/i,
    ]) {
      const m = re.exec(inner)
      if (m) lost.push(oneLine(m[0]))
    }
    const seq = new RegExp(String.raw`\bSEQUENCE\s+NAME\s+(${QUALIFIED_NAME})`, 'i').exec(inner)
    if (seq && unquoteIdentifier(seq[1]!) !== `${ref.table}_${ref.column}_seq`)
      lost.push(oneLine(seq[0]))
  }
  if (lost.length > 0) addLoss(out, { ...ref, kind: 'identity', detail: lost.join(', ') })
}

/** 테이블 본문 항목 앞머리의 `CONSTRAINT <이름>`. */
const NAMED_CONSTRAINT_RE = new RegExp(String.raw`^CONSTRAINT\s+(${IDENT_PART})\s+(.*)$`, 'is')

const CREATE_TABLE_RE =
  /^CREATE\s+(?:GLOBAL\s+TEMPORARY\s+|TEMPORARY\s+|TEMP\s+|UNLOGGED\s+)?TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(.+?)\s*(?=\()/is

function parseCreateTable(stmt: RawStatement, out: ParsedDdl): boolean {
  const head = CREATE_TABLE_RE.exec(stmt.text)
  if (!head) return false
  const group = firstParenGroup(stmt.text)
  if (!group) return false
  // `CREATE TABLE p PARTITION OF t FOR VALUES …` 의 괄호는 컬럼 목록이 아니다
  if (/\sPARTITION\s+OF\s/i.test(maskQuoted(head[1]!))) return false
  const tref = tableRef(head[1]!.trim())
  const { table } = tref
  const columns: ParsedColumn[] = []
  const notNull = new Set<string>()
  noteQuotedCase(out, tref, head[1])
  if (/^CREATE\s+UNLOGGED\b/i.test(stmt.text))
    addLoss(out, { ...tref, kind: 'unlogged', detail: 'UNLOGGED' })

  for (const item of splitTopLevel(group.inner)) {
    const named = NAMED_CONSTRAINT_RE.exec(item)
    const constraintName = named ? unquoteIdentifier(named[1]!) : null
    const body = named ? named[2]!.trim() : item

    if (/^PRIMARY\s+KEY\b/i.test(body)) {
      const g = firstParenGroup(body)
      if (g) pushKeyConstraint(out, tref, 'pk', constraintName, g)
      continue
    }
    if (/^UNIQUE\b/i.test(body)) {
      const g = firstParenGroup(body)
      if (g) pushKeyConstraint(out, tref, 'unique', constraintName, g, body)
      continue
    }
    if (/^FOREIGN\s+KEY\b/i.test(body)) {
      const cols = firstParenGroup(body)
      if (!cols) continue
      pushForeignKey(out, tref, constraintName, cols)
      noteQuotedCase(out, tref, named?.[1])
      continue
    }
    // PostgreSQL 18 의 `CONSTRAINT 이름 NOT NULL 컬럼`
    const notNullItem = named
      ? new RegExp(String.raw`^NOT\s+NULL\s+(${IDENT_PART})`, 'i').exec(body)
      : null
    if (notNullItem) {
      notNull.add(unquoteIdentifier(notNullItem[1]!))
      continue
    }
    if (/^CHECK\b/i.test(body)) {
      out.skipped.push({
        ...tref,
        keyword: 'CHECK',
        line: stmt.line,
        excerpt: item.replace(/\s+/g, ' ').slice(0, 80),
      })
      continue
    }

    const parsed = parseColumnDef(item)
    if (!parsed) {
      out.skipped.push({
        keyword: '?',
        line: stmt.line,
        excerpt: item.replace(/\s+/g, ' ').slice(0, 80),
      })
      continue
    }
    const col = parsed.column
    columns.push(col)
    noteQuotedCase(out, tref, COLUMN_NAME_RE.exec(item)?.[1])
    if (col.inlinePk) out.constraints.push({ kind: 'pk', ...tref, columns: [col.name] })
    parseInlineColumnConstraints(out, tref, col.name, parsed.attrs)
  }
  for (const col of columns) if (notNull.has(col.name)) col.notNull = true

  // MySQL은 테이블 코멘트를 닫는 괄호 뒤 꼬리 절로 낸다: ) ENGINE=InnoDB COMMENT='회원'
  // 'COMMENT' 뒤의 = 는 있을 수도 없을 수도 있다. 위치는 마스킹본에서 찾아 ENGINE=...
  // 문자열 값이나 다른 꼬리 절 안의 우연한 'COMMENT' 텍스트에 속지 않는다(이 파일의 기존
  // 관례 — parseColumnDef·인라인 REFERENCES와 동일한 방식). group.tail만 보므로 컬럼 정의
  // 안의 인라인 COMMENT(테이블 코멘트가 아니라 컬럼 코멘트)는 여기 들어오지 않는다.
  // 마스킹은 인용 구간의 내용뿐 아니라 여는/닫는 따옴표까지 자리표시로 덮으므로(maskQuoted
  // 참고) 따옴표를 포함해 찾으면 안 된다 — 키워드까지만 마스킹본에서 찾고 값은 원본에서 잘라낸다.
  const tailScan = maskQuoted(group.tail)
  const cIdx = tailScan.search(/\bCOMMENT\b/i)
  // 코멘트 절을 뺀 나머지가 테이블 옵션이다 — 같은 사실의 진실 원본이 둘이 되지 않게 한다.
  let optionsSource = group.tail
  if (cIdx >= 0) {
    const m = /^COMMENT\s*=?\s*'((?:[^']|'')*)'/is.exec(group.tail.slice(cIdx))
    if (m) {
      out.comments.push({ ...tref, column: null, text: m[1]!.replace(/''/g, "'") })
      optionsSource = group.tail.slice(0, cIdx) + group.tail.slice(cIdx + m[0].length)
    }
  }
  const options = optionsSource.replace(/\s+/g, ' ').trim()

  // ⚠️ 옵셔널로 두는 이유는 `nameMeta?` 와 같다 — 기존 테스트의 `ParsedDdl` 리터럴이
  // 안 깨진다. 빈 꼬리에 `''` 를 넣으면 「옵션 없음」이 값으로 승격돼 다수결이 오염된다.
  out.tables.push({
    name: table,
    ...(tref.schema === undefined ? {} : { schema: tref.schema }),
    columns,
    ...(options === '' ? {} : { options }),
  })
  return true
}

/** `PRIMARY KEY (…)`·`UNIQUE (…)` 를 담는다. 괄호 뒤의 꼬리와 `NULLS NOT DISTINCT` 는 담을 자리가 없다. */
function pushKeyConstraint(
  out: ParsedDdl,
  tref: { table: string; schema?: string },
  kind: 'pk' | 'unique',
  name: string | null,
  group: { inner: string; tail: string },
  body = '',
): void {
  const columns = identifierList(group.inner)
  if (kind === 'pk')
    out.constraints.push({ kind, ...tref, ...(name === null ? {} : { name }), columns })
  else out.constraints.push({ kind, ...tref, name, columns })
  const nulls = /^UNIQUE\s+(NULLS\s+NOT\s+DISTINCT)\b/i.exec(body)?.[1] ?? ''
  const lost = oneLine(`${nulls} ${group.tail}`)
  if (lost !== '')
    addLoss(out, {
      ...tref,
      kind: 'constraint-option',
      detail: oneLine(`${name ?? (kind === 'pk' ? 'PRIMARY KEY' : 'UNIQUE')} ${lost}`),
    })
}

/** `FOREIGN KEY (…) REFERENCES …` 를 담는다. 참조 절을 못 읽으면 false. */
function pushForeignKey(
  out: ParsedDdl,
  tref: { table: string; schema?: string },
  name: string | null,
  cols: { inner: string; tail: string },
): boolean {
  const parsed = parseReferencesClause(cols.tail)
  if (!parsed) return false
  const columns = identifierList(cols.inner)
  out.constraints.push({ kind: 'fk', ...tref, name, columns, ...parsed.ref })
  if (parsed.options !== '')
    addLoss(out, {
      ...tref,
      kind: 'fk-option',
      detail: oneLine(`${name ?? columns.join(', ')} ${parsed.options}`),
    })
  return true
}

const ALTER_COLUMN_RE = new RegExp(
  String.raw`^ALTER\s+TABLE\s+(?:ONLY\s+)?(${QUALIFIED_NAME})\s+ALTER\s+(?:COLUMN\s+)?(${IDENT_PART})\s+(ADD\s+GENERATED\s+(?:ALWAYS|BY\s+DEFAULT)\s+AS\s+IDENTITY\b.*|SET\s+DEFAULT\s+.*)$`,
  'is',
)

/** `pg_dump` 는 자동 증가와 시퀀스 기본값을 `CREATE TABLE` 밖에 이 모양으로 낸다. */
function parseAlterColumn(text: string): ParsedColumnAlter | null {
  const m = ALTER_COLUMN_RE.exec(text)
  if (!m) return null
  const change = m[3]!
  return {
    ...tableRef(m[1]!),
    column: unquoteIdentifier(m[2]!),
    change: /^ADD\b/i.test(change)
      ? { kind: 'identity', text: oneLine(change) }
      : { kind: 'default', text: change.replace(/^SET\s+DEFAULT\s+/i, '').trim() },
  }
}

const ALTER_ADD_RE = new RegExp(
  String.raw`^ALTER\s+TABLE\s+(?:ONLY\s+)?(.+?)\s+ADD\s+(?:CONSTRAINT\s+(${IDENT_PART})\s+)?(.*)$`,
  'is',
)

function parseAlterTable(stmt: RawStatement, out: ParsedDdl): boolean {
  const m = ALTER_ADD_RE.exec(stmt.text)
  if (!m) return false
  const tref = tableRef(m[1]!.trim())
  const name = m[2] ? unquoteIdentifier(m[2]) : null
  const body = m[3]!.trim()

  if (/^PRIMARY\s+KEY\b/i.test(body)) {
    const g = firstParenGroup(body)
    if (!g) return false
    pushKeyConstraint(out, tref, 'pk', name, g)
    return true
  }
  if (/^UNIQUE\b/i.test(body)) {
    const g = firstParenGroup(body)
    if (!g) return false
    pushKeyConstraint(out, tref, 'unique', name, g, body)
    noteQuotedCase(out, tref, m[2])
    return true
  }
  if (/^FOREIGN\s+KEY\b/i.test(body)) {
    const cols = firstParenGroup(body)
    if (!cols) return false
    if (!pushForeignKey(out, tref, name, cols)) return false
    noteQuotedCase(out, tref, m[2])
    return true
  }
  return false // CHECK·그 밖의 ADD는 skipped로 간다
}

const CREATE_INDEX_RE =
  /^CREATE\s+(UNIQUE\s+)?INDEX\s+(?:IF\s+NOT\s+EXISTS\s+)?(.+?)\s+ON\s+(.+?)\s*(?=\()/is

function parseCreateIndex(stmt: RawStatement, out: ParsedDdl): boolean {
  const m = CREATE_INDEX_RE.exec(stmt.text)
  if (!m) return false
  // m[0]은 lookahead로 끝나므로 여기서부터가 컬럼 목록의 여는 괄호다.
  const group = firstParenGroup(stmt.text.slice(m[0].length))
  if (!group) return false
  // PostgreSQL 은 테이블 이름 앞에 ONLY, 뒤에 USING 을 붙인다. 따옴표 이름은 마스킹본에서 갈린다.
  const target = m[3]!.trim().replace(/^ONLY\s+/i, '')
  const using = /\s+USING\s+(\w+)$/i.exec(maskQuoted(target))
  const tref = tableRef(using ? target.slice(0, using.index) : target)

  const keys = splitTopLevel(group.inner).map(parseIndexKey)
  const tailScan = maskForKeywordScan(group.tail)
  const whereAt = tailScan.search(/\bWHERE\b/i)
  const options = oneLine(whereAt < 0 ? group.tail : group.tail.slice(0, whereAt))
  out.indexes.push({
    ...tref,
    name: unquoteIdentifier(m[2]!.trim()),
    columns: identifierList(group.inner),
    unique: m[1] !== undefined,
    ...(keys.some((k) => k.name === null || k.desc || k.extra !== '') ? { keys } : {}),
    ...(using ? { method: using[1]!.toLowerCase() } : {}),
    ...(options === '' ? {} : { options }),
    ...(whereAt < 0 ? {} : { where: oneLine(group.tail.slice(whereAt)) }),
  })
  noteQuotedCase(out, tref, m[2])
  return true
}

const INDEX_KEY_RE = new RegExp(String.raw`^(${IDENT_PART})(?:\s+(.*))?$`, 's')

function parseIndexKey(text: string): ParsedIndexKey {
  const m = INDEX_KEY_RE.exec(text.trim())
  // 괄호가 붙은 것은 식이다: `lower(name)`, `((a || b))`
  if (!m) return { name: null, text: oneLine(text), desc: false, extra: '' }
  let rest = m[2] ?? ''
  const desc = /(?:^|\s)DESC\b/i.test(maskQuoted(rest))
  rest = rest.replace(/(^|\s)(?:ASC|DESC)\b/i, '$1')
  // 그 방향의 기본 자리면 없는 것과 같다
  rest = rest.replace(desc ? /\bNULLS\s+FIRST\b/i : /\bNULLS\s+LAST\b/i, '')
  return { name: unquoteIdentifier(m[1]!), text: oneLine(text), desc, extra: oneLine(rest) }
}

const COMMENT_ON_RE = /^COMMENT\s+ON\s+(TABLE|COLUMN)\s+(.+?)\s+IS\s+'((?:[^']|'')*)'/is

function parseCommentOn(stmt: RawStatement, out: ParsedDdl): boolean {
  const m = COMMENT_ON_RE.exec(stmt.text)
  if (!m) return false
  const text = m[3]!.replace(/''/g, "'")
  const target = m[2]!.trim()
  if (m[1]!.toUpperCase() === 'TABLE') {
    out.comments.push({ ...tableRef(target), column: null, text })
    return true
  }
  // COLUMN은 마지막 조각이 컬럼, 그 앞이 테이블이다.
  const parts = splitQualified(target)
  if (parts.length < 2) return false
  out.comments.push({
    table: parts[parts.length - 2]!,
    ...(parts.length > 2 ? { schema: parts[parts.length - 3]! } : {}),
    column: parts[parts.length - 1]!,
    text,
  })
  return true
}

/** 'a.b.c'를 따옴표를 존중하며 조각으로 나눈다(unquoteIdentifier의 다중 조각판). */
function splitQualified(raw: string): string[] {
  const parts: string[] = []
  let cur = ''
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i]!
    if (c === '"' || c === '`' || c === '[') {
      const close = c === '[' ? ']' : c
      i++
      while (i < raw.length) {
        if (raw[i] === close && raw[i + 1] === close) {
          cur += close
          i += 2
          continue
        }
        if (raw[i] === close) break
        cur += raw[i]!
        i++
      }
      continue
    }
    if (c === '.') {
      parts.push(cur.trim())
      cur = ''
      continue
    }
    cur += c
  }
  parts.push(cur.trim())
  return parts.filter((p) => p !== '')
}

export function parseDdl(ddl: string): ParsedDdl {
  // ⚠️ splitStatements 가 주석을 걷어내므로 머릿말은 **원문에서** 먼저 읽어야 한다.
  const result: ParsedDdl = {
    tables: [],
    constraints: [],
    indexes: [],
    comments: [],
    skipped: [],
    nameMeta: parseNameMeta(ddl) ?? undefined,
  }
  for (const stmt of splitStatements(ddl)) {
    if (parseCreateTable(stmt, result)) continue
    const alter = parseAlterColumn(stmt.text)
    if (alter === null && parseAlterTable(stmt, result)) continue
    if (alter?.change.kind === 'identity') noteIdentity(result, alter, alter.change.text)
    if (parseCreateIndex(stmt, result)) continue
    if (parseCommentOn(stmt, result)) continue
    result.skipped.push({
      keyword: statementKeyword(stmt.text),
      line: stmt.line,
      excerpt: stmt.text.replace(/\s+/g, ' ').slice(0, 80),
      ...(alter === null ? {} : { alter }),
    })
  }
  return result
}
