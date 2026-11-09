import { fromDialectType, type Dialect } from './dialect.js'
import type { ProjectModel } from './model.js'
import { restoreLogicalName, type NamingRules } from './naming.js'
import type { ParsedDdl, ParsedTable, ParsedConstraint } from './ddl-parse.js'
import type { ParsedDbml, ParsedGroup } from './dbml-parse.js'
import type { NameMetaEntry } from './name-meta.js'

export type DdlImportWarning = {
  kind:
    | 'ambiguous-type'
    | 'unknown-type'
    | 'unknown-word'
    | 'table-conflict'
    | 'unresolved-fk'
    | 'unresolved-index'
    | 'skipped-statement'
    | 'unknown-custom-field'
    | 'group-conflict'
    | 'unsigned-dropped'
    | 'table-option-conflict'
  target: string
  message: string
}
export type DdlImportColumn = {
  physicalName: string
  logicalName: string
  type: string
  isPk: boolean
  nullable: boolean
  autoIncrement: boolean
  defaultValue: string | null
  comment: string | null
  /** 키는 customField.id. DDL 경로에서는 항상 빈 객체다. */
  custom: Record<string, string>
}
export type DdlImportTable = {
  physicalName: string
  logicalName: string
  comment: string | null
  columns: DdlImportColumn[]
  indexes: Array<{ name: string; columnPhysicalNames: string[]; unique: boolean }>
  custom: Record<string, string>
}
export type DdlImportRelationship = {
  childPhysicalName: string
  parentPhysicalName: string
  columnPairs: Array<{ child: string; parent: string }>
  identifying: boolean
  /** DDL 경로는 항상 '1:N' 이다(SQL 에 1:1 표현이 없다). */
  cardinality: '1:1' | '1:N'
  /** DDL 경로는 항상 null 이다 — 자동 생성 제약명이 되읽히면 왕복이 깨진다. */
  name: string | null
}
export type DdlImportGroup = {
  name: string
  color: string | null
  comment: string | null
  /** 그룹 별칭. 머릿말에만 실려 온다 — DBML 블록에는 자리가 없어 빈 문자열이다. */
  alias: string
  tablePhysicalNames: string[]
  existingId: string | null
}
export type DdlImportPlan = {
  tables: DdlImportTable[]
  relationships: DdlImportRelationship[]
  skippedTables: string[]
  warnings: DdlImportWarning[]
  groups: DdlImportGroup[]
  /**
   * 다수결로 채택한 **프로젝트 수준** 테이블 옵션. 아무 테이블도 옵션을 적지 않았으면 null 이다.
   *
   * ⚠️ **적용은 `applyDdlImport` 밖이다.** 프로젝트 설정은 op 로그 밖이라 실행 취소가
   * 닿지 않는다 — 모델 변경에 섞으면 되돌리기가 반쪽이 된다(설계 §5.5-3).
   * 웹은 체크박스 + `project.update`, CLI 는 `.erdd/config.yaml` 되쓰기로 **따로** 반영한다.
   */
  tableOptions: string | null
  opCountEstimate: number
}

/**
 * 꼬리 절에서 **프로젝트 수준으로 올릴 수 있는 것만** 뽑아 한 줄로 정규화한다(설계 §5.5-2).
 *
 * ⚠️ **`AUTO_INCREMENT=3` 을 반드시 버려야 한다** — 테이블마다 다른 일회성 카운터인데 프로젝트
 * 설정으로 올려 모든 테이블에 다시 붙이면 전 테이블의 시작값을 3 으로 바꾼다. `ROW_FORMAT`·
 * `PARTITION BY`·`DATA DIRECTORY`·`STATS_*` 도 「테이블별이거나 이번 범위 밖」이라 버린다.
 * **`COMMENT` 는 사유가 다르다** — 이미 테이블 코멘트로 따로 잡히므로 여기 담으면 진실이 둘이 된다.
 *
 * ⚠️ **정규화가 없으면 다수결이 깨진다** — 같은 뜻을 `CHARACTER SET` 과 `DEFAULT CHARSET` 으로
 * 적은 두 테이블이 서로 다른 표에 갈린다. 키는 이 표기로 통일하고 **값의 대소문자는 원문 그대로**
 * 둔다(`InnoDB`·`utf8mb4`).
 */
const TABLE_OPTION_PATTERNS: ReadonlyArray<{ key: string; re: RegExp }> = [
  { key: 'ENGINE', re: /\bENGINE\s*=?\s*([A-Za-z0-9_]+)/i },
  {
    key: 'DEFAULT CHARSET',
    re: /\b(?:DEFAULT\s+)?(?:CHARSET|CHARACTER\s+SET)\s*=?\s*([A-Za-z0-9_]+)/i,
  },
  { key: 'COLLATE', re: /\b(?:DEFAULT\s+)?COLLATE\s*=?\s*([A-Za-z0-9_]+)/i },
]

export function normalizeTableOptions(tail: string): string {
  const parts: string[] = []
  for (const { key, re } of TABLE_OPTION_PATTERNS) {
    const m = re.exec(tail)
    if (m) parts.push(`${key}=${m[1]!}`)
  }
  return parts.join(' ')
}

/** DBML 파서만 채우는 확장 필드. DDL 경로에서는 undefined 다. */
type ImportInput = ParsedDdl & Partial<Pick<ParsedDbml, 'groups' | 'customValues'>>

/** commentText의 역 — 첫 ' - '에서 한 번만 쪼갠다. */
function splitComment(text: string): { logicalName: string; comment: string | null } {
  const i = text.indexOf(' - ')
  if (i < 0) return { logicalName: text.trim(), comment: null }
  return { logicalName: text.slice(0, i).trim(), comment: text.slice(i + 3).trim() || null }
}

const upper = (s: string) => s.trim().toUpperCase()
const sameSet = (a: string[], b: string[]) =>
  a.length === b.length && new Set(a.map(upper)).size === new Set([...a, ...b].map(upper)).size
/** a의 모든 원소가 b에 있으면 true(부분집합, 순서 무시). identifying 판정에 쓴다 — 자식
 * PK가 FK보다 넓은 합성키(예: (MBR_NO, ROLE_CD))인 식별 관계에서는 sameSet(길이까지 같아야
 * 함)이 아니라 부분집합 검사가 맞다. */
const isSubset = (a: string[], b: string[]) => {
  const bSet = new Set(b.map(upper))
  return a.length > 0 && a.every((x) => bSet.has(upper(x)))
}

export function planDdlImport(
  model: ProjectModel,
  parsed: ImportInput,
  dialect: Dialect,
  rules: NamingRules,
): DdlImportPlan {
  const warnings: DdlImportWarning[] = []

  /** 머릿말이 실어 온 부분. 없거나 키가 안 맞으면 undefined 라 현행 동작으로 떨어진다(설계 D6). */
  const metaOf = (raw: string): NameMetaEntry | undefined => parsed.nameMeta?.tables[upper(raw)]
  /** 실제로 만들어질 물리명. 머릿말이 있으면 부분, 없으면 DDL 원문 이름 그대로다. */
  const madeName = (raw: string): string => metaOf(raw)?.p ?? raw

  // 1) 이름 충돌 판정 — 살아남은 테이블만 alive에 남는다. 모델의 기존 테이블과 겹치는
  // 경우뿐 아니라(I-2c) DDL 안에서 같은 이름의 CREATE TABLE이 두 번 오는 경우도 뒤엣것을
  // 건너뛴다 — 그렇지 않으면 alive.set이 조용히 덮어써 앞 테이블의 컬럼이 소리 없이 사라진다.
  /**
   * 이름 충돌은 **(그룹, 만들어질 부분 이름)** 으로 본다(설계 D6). 그룹이 갈라 원본에서 정상
   * 공존하던 두 테이블은 부분 이름이 같아도 부딪히지 않는다.
   * ⚠️ 구분자가 NUL 인 이유: 그룹 이름은 사용자가 자유롭게 쓰는 문자열이라 `.` `_` 같은 흔한
   * 문자를 쓰면 서로 다른 짝이 같은 키가 된다(`A_B`+`C` 와 `A`+`B_C`). NUL 은 어느 이름에도
   * 들어갈 수 없다.
   */
  const scopedKey = (group: string, name: string) => `${upper(group)}\u0000${upper(name)}`
  const groupNameById = new Map(Object.values(model.tableGroups).map((g) => [g.id, g.name]))
  /**
   * DBML `TableGroup` 블록이 말하는 그룹. 8번 절이 블록도 그룹 소스로 인정하므로(설계 D7)
   * 그 테이블은 **실제로** 그 그룹에 들어간다.
   * ⚠️ 키는 「머릿말이 말한 그룹」이 아니라 **「그 테이블이 실제로 들어갈 그룹」**을 봐야 한다.
   * 블록을 안 보면 같은 실행 안에서 그룹 배정과 충돌 판정이 서로 다른 사실을 보게 되고, 머릿말
   * 없는 DBML 에서 **모델의 같은 그룹에 같은 물리명이 하나 더** 들어간다(리뷰가 실증한 회귀).
   */
  const blockGroupOf = new Map<string, string>()
  for (const g of parsed.groups ?? []) for (const n of g.tables) blockGroupOf.set(upper(n), g.name)
  /**
   * 그 테이블이 들어갈 그룹. **머릿말이 이긴다**(D7) — 없으면 블록이다.
   * ⚠️ 둘 다 없으면(순수 DDL·블록 없는 DBML) 빈 문자열이라 옛 동작 그대로다. 그때는 들어온
   * 테이블이 실제로도 그룹 없이 만들어지므로 키가 사실과 어긋나지 않는다.
   */
  const groupOf = (raw: string): string => metaOf(raw)?.g ?? blockGroupOf.get(upper(raw)) ?? ''

  const existing = new Set(
    Object.values(model.tables).map((t) =>
      scopedKey(t.groupId === null ? '' : (groupNameById.get(t.groupId) ?? ''), t.physicalName),
    ),
  )
  const skippedTables: string[] = []
  const alive = new Map<string, ParsedTable>()
  // ⚠️ 충돌은 **만들어질 이름**으로 본다 — 머릿말이 TB_MBR_ORD 를 ORD 로 되돌리면 모델의
  // 기존 ORD 와 부딪힌다. DDL 원문 이름으로 보면 그 충돌을 놓쳐 같은 물리명이 둘 생긴다.
  const claimed = new Set<string>()
  // ⚠️ 겹침 경고는 **머릿말이 이름을 되돌렸는가**로 문구가 갈린다. 되돌렸으면 DDL 원문에 있는
  // 이름(TB_MBR_ORD)과 실제로 부딪힌 이름(ORD)이 **다르므로**, 원문 이름만 적으면 사용자가
  // 사이드바에서 그 이름을 찾지 못하고 **경고가 거짓말처럼 보인다**(브라우저 스모크에서
  // 「이미 있는 이름: TB_invitations」 로 실제 관측됐다 — 모델에 있는 것은 invitations 다).
  // 두 이름을 함께 적어 무슨 일이 일어났는지 그대로 보이게 한다.
  const seenRaw = new Set<string>()
  for (const t of parsed.tables) {
    const key = upper(t.name)
    const made = madeName(t.name)
    const madeKey = scopedKey(groupOf(t.name), made)
    // 머릿말이 이름을 되돌렸는가. 되돌리지 않았으면(남의 DDL·템플릿 없는 프로젝트) 옛 문구 그대로다.
    // ⚠️ madeKey 와 비교하지 마라 — 그것은 NUL 을 품는 충돌 키라 NUL 이 들어갈 수 없는 key 와
    // **결코 같을 수 없다.** 비교하면 restored 가 무조건 참이 되어 「같은 이름의 테이블이 이미
    // 있어 건너뜁니다」 갈래가 영원히 도달 불가가 된다.
    const restored = upper(made) !== key
    const dupRaw = seenRaw.has(key)
    seenRaw.add(key)
    if (existing.has(madeKey)) {
      skippedTables.push(t.name)
      warnings.push({
        kind: 'table-conflict',
        target: t.name,
        message: restored
          ? `머릿말이 ${t.name}을 ${made}로 되돌렸는데 그 이름의 테이블이 이미 있어 건너뜁니다`
          : '같은 이름의 테이블이 이미 있어 건너뜁니다',
      })
      continue
    }
    // ⚠️ 여기(아직 안 쓰인 이름)의 사유도 둘이다. 원문 이름까지 같으면 진짜 중복 CREATE TABLE
    // 이고, 원문 이름이 다르면 머릿말이 **서로 다른 두 이름**을 같은 부분으로 되돌린 것이다
    // (그룹이 갈라 원본에서는 중복이 아니었는데 가져오기가 그룹을 복원하지 않아 겹친다 — 설계 D2).
    if (claimed.has(madeKey)) {
      // ⚠️ 두 사유 모두 담는다. skippedTables 라는 이름이 이미 「건너뛴 테이블」을 약속하므로
      // 세는 자리와 담는 자리를 하나로 둔다 — 한쪽 사유만 담으면 같은 자리에서 어떤 건너뜀은
      // 세고 어떤 건너뜀은 안 세게 된다. 담는 값은 경고 target 과 같은 기준인 DDL 원문 이름이다.
      skippedTables.push(t.name)
      warnings.push({
        kind: 'table-conflict',
        target: t.name,
        message: dupRaw
          ? 'DDL에 같은 이름의 테이블이 두 번 있어 뒤엣것을 건너뜁니다'
          : `머릿말이 ${t.name}을 ${made}로 되돌렸는데 그 이름을 앞의 테이블이 이미 써서 건너뜁니다`,
      })
      continue
    }
    claimed.add(madeKey)
    alive.set(key, t)
  }

  // 2) 제약 색인 — PK는 먼저 나온 것을 쓴다(인라인 + 테이블 수준 중복 방지)
  const pkOf = new Map<string, string[]>()
  const fks: Array<Extract<ParsedConstraint, { kind: 'fk' }>> = []
  const uniques: Array<Extract<ParsedConstraint, { kind: 'unique' }>> = []
  for (const c of parsed.constraints) {
    if (c.kind === 'pk') {
      if (!pkOf.has(upper(c.table))) pkOf.set(upper(c.table), c.columns)
    } else if (c.kind === 'fk') fks.push(c)
    else uniques.push(c)
  }

  // 3) 코멘트 색인
  const tableComment = new Map<string, string>()
  const columnComment = new Map<string, string>()
  for (const c of parsed.comments) {
    if (c.column === null) tableComment.set(upper(c.table), c.text)
    else columnComment.set(`${upper(c.table)}.${upper(c.column)}`, c.text)
  }

  // 3b) 커스텀 항목 값 색인. 커스텀 항목 정의는 **이름으로** 찾는다 — 문서에 UUID 를
  // 노출하지 않으려고 DBML note 꼬리의 키를 정의 이름으로 냈기 때문이다(설계 §3).
  const fieldIdByName = new Map<string, string>()
  for (const f of Object.values(model.customFields))
    fieldIdByName.set(`${f.target}:${f.name}`, f.id)

  const customIndex = new Map<string, Record<string, string>>()
  for (const cv of parsed.customValues ?? []) {
    const key = cv.column === null ? upper(cv.table) : `${upper(cv.table)}.${upper(cv.column)}`
    customIndex.set(key, cv.values)
  }

  /** 이름 키를 정의 id 키로 옮긴다. 정의가 없으면 버리고 경고한다 — 이름 키를 그대로
   * 심으면 id 공간과 섞여, 나중에 같은 이름의 정의가 생겨도 연결되지 않는 죽은 값이 된다. */
  const resolveCustom = (
    values: Record<string, string> | undefined,
    target: 'table' | 'column',
    warnTarget: string,
  ): Record<string, string> => {
    const out: Record<string, string> = {}
    for (const [name, v] of Object.entries(values ?? {})) {
      const id = fieldIdByName.get(`${target}:${name}`)
      if (id === undefined) {
        warnings.push({
          kind: 'unknown-custom-field',
          target: warnTarget,
          message: `커스텀 항목 정의가 없어 "${name}" 값을 버렸습니다`,
        })
        continue
      }
      out[id] = v
    }
    return out
  }

  /** 코멘트 → 사전 → 물리명. target은 경고에 쓸 이름이다. */
  const resolveName = (
    physicalName: string,
    comment: string | undefined,
    target: string,
  ): { logicalName: string; comment: string | null } => {
    if (comment !== undefined && comment.trim() !== '') return splitComment(comment)
    const restored = restoreLogicalName(physicalName, model.words, model.terms, rules)
    if (restored.ok) return { logicalName: restored.logicalName, comment: null }
    warnings.push({
      kind: 'unknown-word',
      target,
      message: `논리명을 복원하지 못했습니다 — 사전에 없는 단어: ${restored.unknownTokens.join(', ')}`,
    })
    return { logicalName: physicalName, comment: null }
  }

  // 4) 테이블·컬럼 변환. 컬럼 물리명 정규화 맵(대문자 → 실제 물리명)도 함께 만든다 — 인덱스·
  // 관계가 DDL 원문 표기(대소문자·부모 PK 표기 등)를 실제 컬럼으로 해소하는 데 쓴다(I-3).
  const tables: DdlImportTable[] = []
  const colMapByTable = new Map<string, Map<string, string>>()
  // ⚠️ 키는 **DDL 원문 이름**이다 — 인덱스·관계·그룹이 원문 표기로 테이블을 찾기 때문이다.
  // 복원된 부분 이름으로 키를 잡으면 그 해소가 통째로 깨진다.
  const tableByUpper = new Map<string, DdlImportTable>()
  for (const t of alive.values()) {
    const pkCols = new Set((pkOf.get(upper(t.name)) ?? []).map(upper))
    const named = resolveName(t.name, tableComment.get(upper(t.name)), t.name)
    const meta = metaOf(t.name)
    const colMap = new Map<string, string>()
    const columns: DdlImportColumn[] = t.columns.map((c) => {
      colMap.set(upper(c.name), c.name)
      const target = `${t.name}.${c.name}`
      const mapped = fromDialectType(c.rawType, dialect)
      let type: string
      if (!mapped.ok) {
        type = mapped.raw
        warnings.push({
          kind: 'unknown-type',
          target,
          message: `${mapped.raw}를 알지 못해 타입을 그대로 두었습니다`,
        })
      } else {
        type = mapped.canonical
        // ⚠️ 문구에 **원문과 결과를 함께** 적는다 — 하나만 적으면 `tinyint(1) unsigned` 를
        // `BOOLEAN` 이라고만 말해 사용자가 자기 입력에서 그 자리를 못 찾는다.
        if (mapped.unsignedDropped) {
          warnings.push({
            kind: 'unsigned-dropped',
            target,
            message: `${mapped.canonical}에는 부호 없음을 붙일 수 없어 떨어뜨렸습니다 (원문 ${c.rawType})`,
          })
        }
        if (mapped.alternatives.length > 0) {
          warnings.push({
            kind: 'ambiguous-type',
            target,
            message: `${c.rawType}을 ${mapped.canonical}로 읽었습니다 (${mapped.alternatives.join(', ')}일 수 있습니다)`,
          })
        }
      }
      const isPk = pkCols.has(upper(c.name)) || c.inlinePk
      // 코멘트 출처는 COMMENT ON COLUMN(parsed.comments, postgres/oracle)이 먼저다. 그것이
      // 없을 때만 MySQL 인라인 COMMENT(c.comment)를 쓴다 — 한 컬럼에 둘 다 있을 일은 없다
      // (방언마다 코멘트 표현 방식이 다르므로). c.comment도 논리명 복원 대상이다(§5) —
      // 방언 이름만 다를 뿐 "코멘트가 논리명을 담는다"는 규칙은 동일해야 한다.
      const rawComment =
        columnComment.get(`${upper(t.name)}.${upper(c.name)}`) ?? c.comment ?? undefined
      const colNamed = resolveName(c.name, rawComment, target)
      return {
        physicalName: c.name,
        logicalName: colNamed.logicalName,
        type,
        isPk,
        nullable: !c.notNull && !isPk,
        autoIncrement: c.autoIncrement,
        defaultValue: c.defaultValue,
        comment: colNamed.comment,
        custom: resolveCustom(
          customIndex.get(`${upper(t.name)}.${upper(c.name)}`),
          'column',
          target,
        ),
      }
    })

    colMapByTable.set(upper(t.name), colMap)
    const entry: DdlImportTable = {
      physicalName: meta?.p ?? t.name,
      // ⚠️ 논리명은 메타가 코멘트를 이긴다(설계 D5) — 코멘트에는 **조합된** 논리명이 들어 있다.
      // 설명(' - ' 뒤)은 코멘트에서 그대로 가져온다.
      logicalName: meta?.l ?? named.logicalName,
      comment: named.comment,
      columns,
      indexes: [],
      custom: resolveCustom(customIndex.get(upper(t.name)), 'table', t.name),
    }
    tables.push(entry)
    tableByUpper.set(upper(t.name), entry)
  }

  /** rawCols를 그 테이블의 실제 컬럼 물리명으로 정규화한다. 하나라도 없으면 첫 실패 컬럼명을 돌려준다. */
  const resolveIndexColumns = (
    tableKey: string,
    rawCols: string[],
  ): { names: string[] } | { missing: string } => {
    const colMap = colMapByTable.get(tableKey)!
    const names: string[] = []
    for (const raw of rawCols) {
      const hit = colMap.get(upper(raw))
      if (hit === undefined) return { missing: raw }
      names.push(hit)
    }
    return { names }
  }

  // 5) 인덱스 — CREATE INDEX 전부를 훑는다(테이블별 필터가 아니라). alive 테이블에 속하지
  // 않는 인덱스(I-2b: 이름 충돌로 건너뛴 테이블, CREATE TABLE 없이 CREATE INDEX만 온 경우)를
  // 조용히 버리지 않고 경고한다. 컬럼은 실제 물리명으로 정규화하고(I-3) — 대소문자 불일치,
  // 함수·표현식 인덱스, 파싱 범위 밖에서 추가된 컬럼처럼 해소되지 않는 경우 인덱스를 만들지
  // 않고 경고한다. PK와 컬럼이 정확히 같은 유니크 인덱스는 여전히 조용히 제외한다.
  for (const ix of parsed.indexes) {
    const tableKey = upper(ix.table)
    const table = tableByUpper.get(tableKey)
    if (!table) {
      warnings.push({
        kind: 'unresolved-index',
        target: `${ix.table}.${ix.name}`,
        message: `소속 테이블을 찾지 못해 인덱스 ${ix.name}을 만들지 않았습니다`,
      })
      continue
    }
    const pkList = pkOf.get(tableKey) ?? []
    if (ix.unique && pkList.length > 0 && sameSet(ix.columns, pkList)) continue
    const resolved = resolveIndexColumns(tableKey, ix.columns)
    if ('missing' in resolved) {
      warnings.push({
        kind: 'unresolved-index',
        target: `${table.physicalName}.${ix.name}`,
        message: `컬럼 ${resolved.missing}을 찾지 못해 인덱스 ${ix.name}을 만들지 않았습니다`,
      })
      continue
    }
    table.indexes.push({ name: ix.name, columnPhysicalNames: resolved.names, unique: ix.unique })
  }

  // UNIQUE 제약도 유니크 인덱스로 합류시킨다(I-2a) — 우리 자신의 내보내기도 1:1 관계에서
  // ALTER TABLE ... ADD CONSTRAINT ... UNIQUE 형태를 낼 수 있어 왕복에도 구멍이었다.
  // PK와 컬럼이 같은 UNIQUE는 앞의 인덱스와 같은 규칙으로 조용히 제외한다(PK를 뒷받침하는
  // UNIQUE가 함께 오는 것은 흔하다). 이름이 없으면 테이블 안에서 유일한 이름을 만든다.
  const usedIndexNames = new Map<string, Set<string>>()
  // 조회 키는 tableByUpper 와 같은 기준(DDL 원문 이름)이어야 한다.
  for (const [key, t] of tableByUpper)
    usedIndexNames.set(key, new Set(t.indexes.map((ix) => ix.name)))
  for (const u of uniques) {
    const tableKey = upper(u.table)
    const table = tableByUpper.get(tableKey)
    if (!table) {
      // ALTER TABLE ... ADD CONSTRAINT ... UNIQUE는 CREATE TABLE이 없는 이름도 가리킬 수 있다
      // (오타·이름 충돌로 건너뛴 테이블·DDL 밖의 테이블). 인덱스와 같은 결함 클래스이므로
      // 같은 규칙으로 경고한다.
      warnings.push({
        kind: 'unresolved-index',
        target: `${u.table}.${u.name ?? 'UNIQUE'}`,
        message: `소속 테이블을 찾지 못해 UNIQUE 제약을 인덱스로 만들지 않았습니다`,
      })
      continue
    }
    const pkList = pkOf.get(tableKey) ?? []
    if (pkList.length > 0 && sameSet(u.columns, pkList)) continue
    const resolved = resolveIndexColumns(tableKey, u.columns)
    if ('missing' in resolved) {
      warnings.push({
        kind: 'unresolved-index',
        target: `${table.physicalName}.${u.name ?? 'UNIQUE'}`,
        message: `컬럼 ${resolved.missing}을 찾지 못해 UNIQUE 제약을 인덱스로 만들지 않았습니다`,
      })
      continue
    }
    const used = usedIndexNames.get(tableKey)!
    let name = u.name
    if (name === null) {
      let n = 1
      while (used.has(`UX_${table.physicalName}_${n}`)) n++
      name = `UX_${table.physicalName}_${n}`
    }
    used.add(name)
    table.indexes.push({ name, columnPhysicalNames: resolved.names, unique: true })
  }

  // 6) 관계 — 자식·부모가 둘 다 살아 있고 컬럼도 실제 컬럼으로 해소될 때만(I-3)
  const relationships: DdlImportRelationship[] = []
  for (const fk of fks) {
    const child = alive.get(upper(fk.table))
    const parent = alive.get(upper(fk.refTable))
    // 참조 컬럼 생략(REFERENCES parent)은 "부모 PK를 참조한다"는 뜻이다. 파서는 이를
    // refColumns: []로 표현하고, 부모 PK를 아는 여기서 해석한다.
    const refColumns =
      fk.refColumns.length > 0 ? fk.refColumns : (pkOf.get(upper(fk.refTable)) ?? [])
    if (!child || !parent) {
      warnings.push({
        kind: 'unresolved-fk',
        target: fk.table,
        message: `참조 대상 ${fk.refTable}을 찾지 못해 관계를 만들지 않았습니다`,
      })
      continue
    }
    if (refColumns.length === 0 || fk.columns.length !== refColumns.length) {
      warnings.push({
        kind: 'unresolved-fk',
        target: fk.table,
        message: `${fk.refTable}의 참조 컬럼을 확정하지 못해 관계를 만들지 않았습니다`,
      })
      continue
    }
    const childColMap = colMapByTable.get(upper(fk.table))!
    const parentColMap = colMapByTable.get(upper(fk.refTable))!
    const columnPairs: Array<{ child: string; parent: string }> = []
    let unresolved: string | null = null
    for (let i = 0; i < fk.columns.length; i++) {
      const rawChild = fk.columns[i]!
      const rawParent = refColumns[i]!
      const childName = childColMap.get(upper(rawChild))
      const parentName = parentColMap.get(upper(rawParent))
      if (childName === undefined) {
        unresolved = `${fk.table}.${rawChild}`
        break
      }
      if (parentName === undefined) {
        unresolved = `${fk.refTable}.${rawParent}`
        break
      }
      columnPairs.push({ child: childName, parent: parentName })
    }
    if (unresolved) {
      warnings.push({
        kind: 'unresolved-fk',
        target: fk.table,
        message: `참조 컬럼 ${unresolved}을 찾지 못해 관계를 만들지 않았습니다`,
      })
      continue
    }
    const childPk = pkOf.get(upper(fk.table)) ?? []
    relationships.push({
      // ⚠️ 테이블이 부분으로 복원되면 관계도 그 이름을 가리켜야 한다 — 편집 적용부가
      // 물리명으로 테이블 id 를 찾으므로 어긋나면 관계가 통째로 깨진다.
      childPhysicalName: madeName(child.name),
      parentPhysicalName: madeName(parent.name),
      columnPairs,
      identifying: childPk.length > 0 && isSubset(fk.columns, childPk),
      cardinality: fk.oneToOne === true ? '1:1' : '1:N',
      // 이름은 DBML 파서가 낸 fk 에서만 살린다. DDL 파서도 제약명을 채우지만(ALTER TABLE
      // ADD CONSTRAINT <이름>), 그것을 살리면 우리 DDL 내보내기의 자동 생성 이름
      // (FK_자식_부모)이 되읽을 때 들어와 왕복이 깨진다.
      name: fk.oneToOne === undefined ? null : fk.name,
    })
  }

  // 7) 건너뛴 문장
  for (const s of parsed.skipped) {
    warnings.push({
      kind: 'skipped-statement',
      target: `${s.line}행`,
      message: `${s.keyword} 구문을 건너뛰었습니다`,
    })
  }

  // 8) 그룹. 소스가 둘이다 — 머릿말(모든 형식)과 DBML 의 TableGroup 블록. 살아남은 테이블만
  // 담고, 같은 이름의 그룹이 모델에 있으면 그것을 쓴다.
  //
  // ⚠️ **소속을 정하는 것은 `groupOf` 하나다 — 충돌 판정이 쓰는 바로 그 함수다.** 예전에는 이 절이
  // 머릿말 멤버와 블록 멤버를 **각각 다른 규칙으로** 모았다(같은 이름이면 블록을 통째로 버렸다).
  // 그래서 35a1684 가 충돌 키에 블록 폴백을 넣은 뒤로 **키와 배정이 서로 다른 사실을 봤다** —
  // 키는 「ORD 는 블록이 말한 그룹에 들어가니 모델의 그룹 없는 ORD 와 안 부딪힌다」로 들여보내는데
  // 배정은 그 블록을 버려 ORD 를 그룹 없이 만들었고, 모델에 그룹 없는 ORD 가 둘이 됐다. 설계 3.3 이
  // 금지한 비대칭이 정확히 반대 방향으로 남아 있던 것이다. **소스를 하나로 두면 그 어긋남이
  // 구조적으로 성립할 수 없다** — 규약을 손으로 지키는 대신 한 함수만 보게 한다.
  //
  // ⚠️ **D7 은 그대로다.** 우선순위는 `groupOf` 안에 있고(머릿말 → 블록) 속성도 머릿말이 이긴다.
  // 바뀌는 것은 **머릿말이 말한 적 없는 테이블**뿐인데, `buildNameMeta` 는 그룹도 템플릿도 없는
  // 테이블을 아예 안 싣는다 — 머릿말의 침묵은 「그룹이 없다」가 아니라 「말한 적이 없다」다.
  const groups: DdlImportGroup[] = []
  const groupIdByName = new Map(Object.values(model.tableGroups).map((g) => [upper(g.name), g.id]))
  // 블록 속성은 **머릿말이 그 그룹을 아예 말하지 않았을 때만** 본다(아래 attrs 참조).
  // ⚠️ **동명 블록이 둘이면 먼저 나온 것이 이긴다 — `buildNameMeta` 가 동명 그룹에 세운 규칙과
  // 같다.** 「동명 둘 중 어느 쪽 속성을 쓸 것인가」는 머릿말에서든 블록에서든 같은 질문이고, 한
  // 실행 안에서 반대로 답하면 이 절이 방금 고친 병(두 자리가 서로 다른 사실을 본다)이 규칙 층위에서
  // 되살아난다. `new Map(...map(...))` 로 만들면 **뒤엣것이 조용히 덮으므로** 손으로 막는다.
  // ⚠️ 아래 `memberOf` 의 `e.name` 도 먼저 나온 이름을 잡는다 — 그래야
  // `attrs?.name ?? block?.name ?? e.name` 이 어느 갈래를 타든 같은 이름을 낸다.
  const blockByName = new Map<string, ParsedGroup>()
  for (const g of parsed.groups ?? []) {
    const k = upper(g.name)
    if (!blockByName.has(k)) blockByName.set(k, g)
  }

  // ⚠️ **tableByUpper 는 살아남은 테이블만 담는다** — 건너뛴 테이블이 그룹 멤버로 새지 않는다.
  const memberOf = new Map<string, { name: string; members: string[] }>()
  for (const [rawUpper, t] of tableByUpper) {
    const gn = groupOf(rawUpper)
    if (gn.trim() === '') continue
    const k = upper(gn)
    const e = memberOf.get(k) ?? { name: gn, members: [] }
    e.members.push(t.physicalName)
    memberOf.set(k, e)
  }

  for (const [k, e] of memberOf) {
    // 속성의 소스는 **그룹 단위로 하나**다. 갈래가 셋이다:
    //   1) 머릿말의 g 구획이 그 그룹을 말했다        → 머릿말만 본다(블록은 안 본다)
    //   2) 말하지 않았고 같은 이름의 블록이 있다      → **블록이 유일한 소스다**
    //   3) 둘 다 없다                                → 이름만 살리고 비운다(웹이 색을 팔레트에서 고른다)
    // ⚠️ **2번이 없으면** 머릿말이 그 이름을 말한 이상 블록을 통째로 버려 색·코멘트가 늘 null 이
    // 된다. 우리 산출물은 그룹이 있으면 g 구획을 늘 실으므로
    // **손으로 쓴 머릿말에서만 닿는다.**
    // ⚠️ **셋을 필드 단위로 섞지 않는다.** 머릿말이 그 그룹을 말했으면 머릿말만 본다 — 빈 색·빈
    // 코멘트는 키를 생략하는 형식이라(export-format.md 「`erdd:v2` 머릿말」) 필드 단위로 폴백하면 **일부러 비운 값을 블록이 되살린다.**
    const attrs = parsed.nameMeta?.groups[k]
    const block = attrs === undefined ? blockByName.get(k) : undefined
    const existingId = groupIdByName.get(k) ?? null
    // ⚠️ 별칭에만 경고한다(설계 D3). 별칭은 {그룹별칭} 변수로 **물리명 조합에 들어가 최종 이름을
    // 바꾸므로** 조용히 갈리면 사용자가 보는 이름이 원본과 달라지는데 이유를 알 길이 없다.
    // 색·코멘트는 표시용이라 갈려도 이름이 안 바뀐다 — 전부 경고하면 시끄러워 진짜 신호가 묻힌다.
    // ⚠️ 머릿말에 별칭이 **있을 때만** 본다. 없으면(빈 문자열도 없는 것이다 — 직렬화가 빈 별칭의
    // 키를 생략한다) 「다르다」고 말할 근거가 없다.
    const existingGroup = existingId === null ? undefined : model.tableGroups[existingId]
    const a = attrs?.a
    if (existingGroup !== undefined && a !== undefined && a !== '' && a !== existingGroup.alias) {
      warnings.push({
        // ⚠️ target 은 **모델에 있는 원문 이름**이다. k 는 조회용 대문자 색인 키라 ASCII 이름을
        // SALES_DOMAIN 으로 뭉갠다 — 사용자가 사이드바에서 그 이름을 못 찾는다.
        kind: 'group-conflict',
        target: existingGroup.name,
        // ⚠️ 기존 별칭이 **빈 문자열인 갈래를 따로 둔다.** createGroup 이 새 그룹을 전부 alias:''
        // 로 만들므로 드문 자리가 아닌데, 한 문구로 뭉치면 「기존 그룹의 별칭  가 달라」처럼
        // 공백이 둘 붙어 말이 안 된다. 경고 자체는 그대로 낸다 — 머릿말이 말한 별칭이 안 붙으면
        // 조합될 최종 이름이 원본과 달라지므로 알릴 값이 있다.
        message:
          existingGroup.alias === ''
            ? `머릿말의 별칭 ${a} 을 적용하지 않습니다 — 기존 그룹에는 별칭이 없습니다`
            : `머릿말의 별칭 ${a} 과 기존 그룹의 별칭 ${existingGroup.alias} 가 달라 기존 값을 유지합니다`,
      })
    }
    groups.push({
      name: attrs?.name ?? block?.name ?? e.name,
      color: attrs?.c ?? block?.color ?? null,
      comment: attrs?.n ?? block?.comment ?? null,
      alias: attrs?.a ?? '',
      tablePhysicalNames: e.members,
      existingId,
    })
  }

  // 9) 테이블 옵션 다수결. **살아남은 테이블만 투표한다** — 건너뛴 테이블이 프로젝트 설정을
  // 흔들면 안 된다.
  // ⚠️ **빈 꼬리는 투표하지 않는다.** 「옵션 없음」이 표를 던지면 절반이 ENGINE 을 생략한
  // 덤프에서 최다 득표가 '' 이 되어 **있는 값을 잃는다.**
  const optionVotes: Array<{ name: string; value: string }> = []
  for (const t of alive.values()) {
    if (t.options === undefined) continue
    const value = normalizeTableOptions(t.options)
    if (value === '') continue
    optionVotes.push({ name: t.name, value })
  }
  let tableOptions: string | null = null
  if (optionVotes.length > 0) {
    const counts = new Map<string, number>()
    for (const v of optionVotes) counts.set(v.value, (counts.get(v.value) ?? 0) + 1)
    // **동수면 DDL 에 먼저 나온 것.** 테이블 둘짜리 덤프에서 동수는 흔하다 — 결정적이어야 한다.
    let best = optionVotes[0]!.value
    for (const v of optionVotes) {
      if ((counts.get(v.value) ?? 0) > (counts.get(best) ?? 0)) best = v.value
    }
    tableOptions = best
    for (const v of optionVotes) {
      if (v.value === best) continue
      warnings.push({
        // ⚠️ target 은 **그 테이블의 DDL 원문 이름**이다(3.17 의 관례) — 어느 테이블이 달랐는지를
        // 못 찍으면 사용자가 원문에서 확인할 방법이 없다.
        kind: 'table-option-conflict',
        target: v.name,
        message: `테이블 옵션이 '${v.value}'이라 채택값 '${best}'과 다릅니다 — 채택값을 씁니다`,
      })
    }
  }

  const opCountEstimate =
    tables.length +
    tables.reduce((n, t) => n + t.columns.length + t.indexes.length, 0) +
    relationships.length +
    // 기존 그룹에 넣는 경우는 테이블 create op 에 groupId 가 실려 나가므로 새 그룹만 센다.
    groups.filter((g) => g.existingId === null).length

  return { tables, relationships, skippedTables, warnings, groups, tableOptions, opCountEstimate }
}
