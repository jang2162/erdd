import type { Position, ProjectModel } from './model.js'

/**
 * 계층 배치 한 번 — 노드·엣지·방향을 받아 노드 좌상단 좌표를 낸다.
 *
 * core 는 런타임 의존성을 갖지 않으므로(docs/guides/data-layer.md 「core 규칙」) dagre 를 직접 부르지
 * 않고 **호출자가 이 함수를 넣어 준다.** 웹과 CLI 가 각자 dagre 로 감싼다. 주입 관례는
 * `ddl-apply.ts` 의 `LayoutFn` 과 같다.
 */
export type LayeredFn = (
  nodes: Array<{ id: string; width: number; height: number }>,
  edges: Array<{ source: string; target: string }>,
  opts: { rankdir: 'TB' | 'LR'; ranksep: number; nodesep: number },
) => Map<string, Position>

export type Direction = 'TB' | 'LR'
/** 크기를 잴 때 보이는 이름. 에디터의 보기 방식과 같다(`both` = 물리+논리). */
export type SizeMode = 'physical' | 'logical' | 'both'
export type Size = { width: number; height: number }

export type LayoutCluster = { name: string | null; tableIds: string[]; direction?: Direction }

export type LayoutRequest = {
  tableIds: string[]
  sizes: ReadonlyMap<string, Size>
  /** 정렬 키(물리명). 없으면 id 로 정렬한다. 결정성과 격자의 순서가 이것을 쓴다. */
  names?: ReadonlyMap<string, string>
  /** 부모 → 자식. 자기참조와 배치 대상 밖을 가리키는 것은 엔진이 뺀다. */
  edges: Array<{ source: string; target: string }>
  /** null = 묶음 없음(단일 계층 배치). 순서가 곧 놓는 순서다. */
  clusters: LayoutCluster[] | null
  direction: Direction
  /** 묶음 상자를 쌓는 방향. */
  flow: Direction
  /** true = 관계를 무시한 격자. */
  grid?: boolean
}

export type LayoutStrategy = 'tb' | 'lr' | 'groups' | 'grid'
export const LAYOUT_STRATEGIES: readonly LayoutStrategy[] = ['tb', 'lr', 'groups', 'grid']

export const RANKSEP = 80
export const NODESEP = 60
/**
 * 묶음 상자 사이 간격. 그룹 색상 영역은 멤버 bbox 바깥으로 `GROUP_PAD`(28) 씩 나가므로(웹
 * `group-move.ts`) 두 묶음이 그 두 배(56) 이하로 붙으면 색상 영역끼리 겹친다.
 */
export const CLUSTER_GAP = 80

// ── 크기 추정 ───────────────────────────────────────────────────────────────
// 웹 `table-node.tsx` 의 렌더를 흉내 낸다. 노드는 최소 폭(`min-w-48`)만 있고 최대 폭이 없어 내용만큼
// 넓어지므로 고정 폭으로는 긴 이름에서 겹친다. 작게 나오면 CLI 가 놓은 테이블이 웹에서 겹친다.
//
// - 높이는 렌더 규칙 그대로다 — 노드 테두리 2 + 헤더(한 줄 36, 혼합 보기는 논리명 둘째 줄 16 을 더해 52)
//   + 헤더 아래 선 1 + 행마다 28. 소속 그룹이 있으면 헤더 위 색 띠 4, PK 가 있으면 PK 묶음 아래 선 1 을
//   더한다. 행은 컬럼 행(없으면 「컬럼 없음」 한 행)과 복합 관계의 합성 행이다. 테스트가 실측 값을 잠근다.
// - 폭은 글자 수 추정이고 크게 잡는다(라틴 0.62×글꼴 크기, 전각 1.0×). 글꼴이 다른 브라우저에서는
//   실측과 어긋날 수 있다.
// - 보지 않는 것: 다른 사용자가 선택했을 때 위에 붙는 표식 줄(일시적이다).

/** `min-w-48`. */
export const MIN_TABLE_WIDTH = 192
/** 라틴 문자 폭 / 글꼴 크기. mono 는 0.6 이 정확하고, sans 는 평균이 더 좁지만 같은 값으로 크게 잡는다. */
const LATIN_RATIO = 0.62
/** `px-3` 양쪽 + 테두리 양쪽. */
const ROW_PAD = 24 + 2
/** `gap-2`. */
const GAP = 8
/** 행 맨 앞 표시 칸(`w-4`) — 경고·PK·FK 아이콘이 한 칸을 나눠 쓴다. */
const ICON_W = 16
/** `NN` 칩(테두리 + `px-1` + mono 11px 두 글자). NN 이 아닌 행도 같은 폭을 비워 두므로 항상 잡는다. */
const NN_W = 24
/**
 * 헤더의 경고 알약(테두리 + `px-1.5` + 아이콘 12 + 11px 숫자). 있을지 모르므로 항상 잡는다.
 * 테이블 경고 두 자리(99건)까지 덮는다 — 세 자리 이상이면 실측이 추정보다 넓다.
 */
const HEADER_BADGE_W = 44

/** 전각(한글·CJK·전각 기호)인가. UTF-16 코드 단위로 본다 — 서로게이트 쌍은 두 단위가 라틴으로 세여 크게 잡힌다. */
function isFullWidth(c: number): boolean {
  return (
    (c >= 0x1100 && c <= 0x11ff) ||
    (c >= 0x2e80 && c <= 0xa4cf) ||
    (c >= 0xac00 && c <= 0xd7af) ||
    (c >= 0xf900 && c <= 0xfaff) ||
    (c >= 0xfe30 && c <= 0xfe4f) ||
    (c >= 0xff00 && c <= 0xffef)
  )
}

/**
 * 글자 폭의 합. 전각(한글·CJK)은 글꼴 크기 그대로, 나머지는 `LATIN_RATIO` 배.
 *
 * ⚠️ 그룹 영역(웹 `buildGroupNodes`)이 편집마다 모든 그룹 멤버를 다시 재므로 뜨거운 경로다. 글자마다
 * 정규식을 돌리면 2,000테이블/3만컬럼에서 한 번에 100ms 안팎이 들었다 — 코드 범위 비교로 둔다.
 */
export function textWidth(text: string, fontSize: number): number {
  let full = 0
  for (let i = 0; i < text.length; i++) if (isFullWidth(text.charCodeAt(i))) full++
  return full * fontSize + (text.length - full) * fontSize * LATIN_RATIO
}

/** 노드 테두리 위아래 2 + 헤더 아래 선 1. */
const CHROME_H = 3
/** 헤더 한 줄 — `py-2` + `text-sm` 줄 높이 20. 경고 알약(20)도 이 줄 안에 든다. */
const HEADER_LINE_H = 36
/** 혼합 보기에서 헤더 둘째 줄(논리명, `text-[11px] leading-4`). */
const HEADER_SUB_H = 16
/** 소속 그룹 색 띠(`h-1`). */
const GROUP_BAND_H = 4
/** 행 높이 — `py-1.5` + `text-xs` 줄 높이 16. 행 사이 구분선은 없다. */
const ROW_H = 28
/** PK 묶음 아래 구분선. */
const PK_RULE_H = 1

/**
 * 노드 높이에 걸리는 행 밖의 모양. 모르면 기본값이 **가장 큰 모양**이다 — 추정이 실측보다 작으면
 * 놓은 테이블이 겹치므로, 정보 없이 부르는 자리(크기가 빠진 테이블의 대체값)는 크게 잡는 쪽이 안전하다.
 */
export type TableShape = { mode?: SizeMode; grouped?: boolean; hasPk?: boolean }

/**
 * 노드 높이. `columnCount` 는 컬럼 행 수, `compositeCount` 는 합성 행 수다. 컬럼이 없으면 「컬럼 없음」
 * 한 행이 그려지므로 컬럼 행은 최소 1 이다.
 */
export function estimateTableHeight(
  columnCount: number,
  compositeCount = 0,
  shape: TableShape = {},
): number {
  const { mode = 'both', grouped = true, hasPk = true } = shape
  return (
    CHROME_H +
    HEADER_LINE_H +
    (mode === 'both' ? HEADER_SUB_H : 0) +
    (grouped ? GROUP_BAND_H : 0) +
    (hasPk ? PK_RULE_H : 0) +
    (Math.max(1, columnCount) + compositeCount) * ROW_H
  )
}

/**
 * 테이블별 합성 행의 컬럼 목록. 웹 `anchors.ts` 의 `buildAnchors` 와 같은 규칙이다 — 관계마다 자식·부모
 * 양쪽에서 그 테이블 소속 컬럼만 남겨(중복 제거) 2개 이상이면 합성 행 하나, 같은 컬럼 조합은 한 번만.
 */
function compositeRows(model: ProjectModel, want: ReadonlySet<string>): Map<string, string[][]> {
  const out = new Map<string, Map<string, string[]>>()
  const add = (tableId: string, columnIds: string[]) => {
    if (!want.has(tableId)) return
    const cols = [...new Set(columnIds)]
      .map((id) => model.columns[id])
      .filter((c): c is ProjectModel['columns'][string] => c !== undefined && c.tableId === tableId)
      .sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    if (cols.length < 2) return
    const ids = cols.map((c) => c.id)
    const byKey = out.get(tableId) ?? new Map<string, string[]>()
    byKey.set(ids.join('+'), ids)
    out.set(tableId, byKey)
  }
  for (const r of Object.values(model.relationships)) {
    add(
      r.childTableId,
      r.columnMappings.map((m) => m.childColumnId),
    )
    add(
      r.parentTableId,
      r.columnMappings.map((m) => m.parentColumnId),
    )
  }
  return new Map([...out].map(([id, byKey]) => [id, [...byKey.values()]]))
}

/**
 * 테이블 노드 크기 추정. 폭은 헤더 줄·컬럼 행·합성 행 중 가장 긴 줄, 높이는 `estimateTableHeight`.
 * 없는 테이블은 최소 크기를 낸다.
 *
 * 컬럼을 테이블마다 걸러 내므로 여러 테이블을 잴 때는 `estimateTableSizes` 를 쓴다.
 */
export function estimateTableSize(
  model: ProjectModel,
  tableId: string,
  mode: SizeMode = 'both',
): Size {
  return estimateTableSizes(model, [tableId], mode).get(tableId)!
}

/** 여러 테이블을 한 번에 잰다 — 컬럼 전체를 한 번만 훑는다. */
export function estimateTableSizes(
  model: ProjectModel,
  tableIds: Iterable<string>,
  mode: SizeMode = 'both',
): Map<string, Size> {
  const want = new Set(tableIds)
  const cols = new Map<string, ProjectModel['columns'][string][]>()
  for (const c of Object.values(model.columns)) {
    if (!want.has(c.tableId)) continue
    const list = cols.get(c.tableId)
    if (list === undefined) cols.set(c.tableId, [c])
    else list.push(c)
  }
  const composites = compositeRows(model, want)
  const out = new Map<string, Size>()
  for (const id of want) {
    const t = model.tables[id]
    const columns = cols.get(id) ?? []
    let width = MIN_TABLE_WIDTH
    if (t !== undefined) {
      // 혼합 보기는 두 줄이다 — 첫 줄 물리명(14) + 경고 알약, 둘째 줄 논리명(11).
      const header =
        mode === 'both'
          ? Math.max(
              textWidth(t.physicalName, 14) + GAP + HEADER_BADGE_W,
              textWidth(t.logicalName, 11),
            )
          : textWidth(mode === 'physical' ? t.physicalName : t.logicalName, 14) +
            GAP +
            HEADER_BADGE_W
      width = Math.max(width, ROW_PAD + header)
      // 합성 행 라벨 `(A, B)` — 혼합 보기도 물리명만 쓴다(table-node.tsx).
      for (const ids of composites.get(id) ?? []) {
        const names = ids.map((cid) => {
          const c = model.columns[cid]!
          return mode === 'logical' ? c.logicalName : c.physicalName
        })
        width = Math.max(width, ROW_PAD + textWidth(`(${names.join(', ')})`, 12))
      }
      for (const c of columns) {
        const label =
          mode === 'both'
            ? textWidth(c.physicalName, 12) + textWidth(' ', 12) + textWidth(c.logicalName, 12)
            : textWidth(mode === 'physical' ? c.physicalName : c.logicalName, 12)
        const row = ROW_PAD + ICON_W + GAP + label + GAP + textWidth(c.type, 12) + GAP + NN_W
        width = Math.max(width, row)
      }
    }
    out.set(id, {
      width: Math.ceil(width),
      height: estimateTableHeight(columns.length, composites.get(id)?.length ?? 0, {
        mode,
        // 없는 테이블은 모양을 모르므로 기본값(가장 큰 모양)을 쓴다.
        grouped: t === undefined ? true : t.groupId !== null,
        hasPk: t === undefined ? true : columns.some((c) => c.isPk),
      }),
    })
  }
  return out
}

// ── 배치 ────────────────────────────────────────────────────────────────────

function sizeOf(req: LayoutRequest, id: string): Size {
  return req.sizes.get(id) ?? { width: MIN_TABLE_WIDTH, height: estimateTableHeight(0) }
}

/** 물리명 → id 오름차순. 입력 배열 순서와 무관한 결과는 이 정렬이 만든다. */
function comparer(req: LayoutRequest): (a: string, b: string) => number {
  const key = (id: string) => req.names?.get(id) ?? ''
  return (a, b) => {
    const ka = key(a)
    const kb = key(b)
    if (ka !== kb) return ka < kb ? -1 : 1
    return a < b ? -1 : a > b ? 1 : 0
  }
}

type Box = { positions: Map<string, Position>; width: number; height: number }

/** 원점(좌상단 0,0)으로 옮기고 상자 크기를 잰다. */
function normalize(req: LayoutRequest, ids: string[], raw: Map<string, Position>): Box {
  if (ids.length === 0) return { positions: new Map(), width: 0, height: 0 }
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const id of ids) {
    const p = raw.get(id) ?? { x: 0, y: 0 }
    const s = sizeOf(req, id)
    minX = Math.min(minX, p.x)
    minY = Math.min(minY, p.y)
    maxX = Math.max(maxX, p.x + s.width)
    maxY = Math.max(maxY, p.y + s.height)
  }
  const positions = new Map<string, Position>()
  for (const id of ids) {
    const p = raw.get(id) ?? { x: 0, y: 0 }
    positions.set(id, { x: p.x - minX, y: p.y - minY })
  }
  return { positions, width: maxX - minX, height: maxY - minY }
}

/** `ids` 는 정렬돼 있어야 한다. 엣지는 둘 다 `ids` 안이고 자기참조가 아닌 것만 넣는다. */
function layeredBox(
  req: LayoutRequest,
  ids: string[],
  direction: Direction,
  layered: LayeredFn,
): Box {
  const inside = new Set(ids)
  const cmp = comparer(req)
  const seen = new Set<string>()
  const edges = req.edges
    .filter((e) => e.source !== e.target && inside.has(e.source) && inside.has(e.target))
    .sort((a, b) => cmp(a.source, b.source) || cmp(a.target, b.target))
    .filter((e) => {
      const k = `${e.source}\u0000${e.target}`
      if (seen.has(k)) return false
      seen.add(k)
      return true
    })
  const nodes = ids.map((id) => ({ id, ...sizeOf(req, id) }))
  const raw = layered(nodes, edges, { rankdir: direction, ranksep: RANKSEP, nodesep: NODESEP })
  return normalize(req, ids, raw)
}

/** 관계를 무시한 격자. 열 수 `ceil(sqrt(n))`, 행은 앞에서부터 채우고 행 높이는 그 행의 최대값. */
function gridBox(req: LayoutRequest, ids: string[]): Box {
  const cols = Math.max(1, Math.ceil(Math.sqrt(ids.length)))
  const positions = new Map<string, Position>()
  let y = 0
  let width = 0
  for (let r = 0; r * cols < ids.length; r++) {
    const row = ids.slice(r * cols, r * cols + cols)
    let x = 0
    let rowH = 0
    for (const id of row) {
      const s = sizeOf(req, id)
      positions.set(id, { x, y })
      x += s.width + NODESEP
      rowH = Math.max(rowH, s.height)
    }
    width = Math.max(width, x - NODESEP)
    y += rowH + NODESEP
  }
  return { positions, width, height: Math.max(0, y - NODESEP) }
}

/**
 * 묶음 상자를 `flow` 방향으로 **적힌 순서대로** 쌓는다. 순서는 dagre 에 맡기지 않는다 — 에이전트가
 * 「코드 테이블은 오른쪽」처럼 순서로 의도를 말하기 때문이다(설계 「묶음 순서」).
 *
 * 한 줄이 `max(가장 큰 묶음의 흐름 방향 길이, sqrt(면적 합) × 1.5)` 를 넘으면 줄을 바꾼다 — 결과가
 * 대략 화면 비율에 가깝게.
 */
function stack(boxes: Box[], flow: Direction): Map<string, Position> {
  const along = (b: Box) => (flow === 'LR' ? b.width : b.height)
  const across = (b: Box) => (flow === 'LR' ? b.height : b.width)
  const area = boxes.reduce((s, b) => s + b.width * b.height, 0)
  const limit = Math.max(...boxes.map(along), Math.sqrt(area) * 1.5)

  const out = new Map<string, Position>()
  let lineStart = 0 // 줄이 시작하는 가로지르는 축 좌표
  let cursor = 0 // 줄 안의 흐름 방향 좌표
  let lineDepth = 0
  for (const b of boxes) {
    if (cursor > 0 && cursor + along(b) > limit) {
      lineStart += lineDepth + CLUSTER_GAP
      cursor = 0
      lineDepth = 0
    }
    const [ox, oy] = flow === 'LR' ? [cursor, lineStart] : [lineStart, cursor]
    for (const [id, p] of b.positions) out.set(id, { x: p.x + ox, y: p.y + oy })
    cursor += along(b) + CLUSTER_GAP
    lineDepth = Math.max(lineDepth, across(b))
  }
  return out
}

/**
 * 공용 배치 엔진. 같은 입력이면(배열 순서가 달라도) 같은 좌표를 낸다. 결과는 원점(0,0)에서 시작한다.
 *
 * 묶음이 있으면 두 단계다 — 묶음마다 안쪽을 계층 배치해 상자 크기를 얻고, 상자들을 `stack` 으로
 * 쌓는다. 묶음 사이 관계는 배치에 쓰지 않는다(순서는 묶음 목록이 정한다). 어느 묶음에도 없는
 * 테이블은 마지막 묶음 하나로 모은다. 두 묶음에 적힌 테이블은 앞 묶음에 둔다.
 *
 * 겹치지 않는다는 보장은 **`sizes` 기준**이다. 크기를 실제 렌더에 가깝게 넣는 것은 호출자의 몫이다.
 */
export function computeLayout(req: LayoutRequest, layered: LayeredFn): Map<string, Position> {
  const cmp = comparer(req)
  const all = [...new Set(req.tableIds)].sort(cmp)
  if (all.length === 0) return new Map()
  if (req.grid === true) return gridBox(req, all).positions
  if (req.clusters === null) return layeredBox(req, all, req.direction, layered).positions

  const wanted = new Set(all)
  const placed = new Set<string>()
  const groups: Array<{ ids: string[]; direction: Direction }> = []
  for (const c of req.clusters) {
    const ids = [...new Set(c.tableIds)].filter((id) => wanted.has(id) && !placed.has(id)).sort(cmp)
    if (ids.length === 0) continue
    for (const id of ids) placed.add(id)
    groups.push({ ids, direction: c.direction ?? req.direction })
  }
  const rest = all.filter((id) => !placed.has(id))
  if (rest.length > 0) groups.push({ ids: rest, direction: req.direction })

  const boxes = groups.map((g) => layeredBox(req, g.ids, g.direction, layered))
  return stack(boxes, req.flow)
}

/**
 * 에디터 메뉴의 방식(`tb`·`lr`·`groups`·`grid`)을 엔진 입력으로 바꾼다.
 *
 * `groups` 는 묶음 = 테이블 그룹. 순서는 그룹 그래프(부모 테이블의 그룹 → 자식 테이블의 그룹)의
 * 위상 순서이고, 동률·순환이면 그룹 이름 → id 순이다. 미분류 테이블은 마지막 묶음 하나로 모은다.
 */
export function strategyRequest(
  model: ProjectModel,
  strategy: LayoutStrategy,
  tableIds: string[],
  sizes: ReadonlyMap<string, Size>,
): LayoutRequest {
  const inside = new Set(tableIds)
  const names = new Map<string, string>()
  for (const id of tableIds) names.set(id, model.tables[id]?.physicalName ?? '')
  const edges = Object.values(model.relationships)
    .filter((r) => inside.has(r.parentTableId) && inside.has(r.childTableId))
    .map((r) => ({ source: r.parentTableId, target: r.childTableId }))
  const base = { tableIds, sizes, names, edges, flow: 'LR' as const }
  switch (strategy) {
    case 'tb':
      return { ...base, clusters: null, direction: 'TB' }
    case 'lr':
      return { ...base, clusters: null, direction: 'LR' }
    case 'grid':
      return { ...base, clusters: null, direction: 'TB', grid: true }
    case 'groups':
      return { ...base, clusters: groupClusters(model, tableIds, edges), direction: 'TB' }
  }
}

function groupClusters(
  model: ProjectModel,
  tableIds: string[],
  edges: Array<{ source: string; target: string }>,
): LayoutCluster[] {
  const members = new Map<string, string[]>()
  const loose: string[] = []
  for (const id of tableIds) {
    const g = model.tables[id]?.groupId ?? null
    if (g === null || model.tableGroups[g] === undefined) loose.push(id)
    else {
      const list = members.get(g)
      if (list === undefined) members.set(g, [id])
      else list.push(id)
    }
  }
  const groupOf = (id: string) => {
    const g = model.tables[id]?.groupId ?? null
    return g !== null && members.has(g) ? g : null
  }
  const byName = (a: string, b: string) => {
    const na = model.tableGroups[a]!.name
    const nb = model.tableGroups[b]!.name
    if (na !== nb) return na < nb ? -1 : 1
    return a < b ? -1 : a > b ? 1 : 0
  }
  const indeg = new Map([...members.keys()].map((g) => [g, 0]))
  const next = new Map<string, Set<string>>()
  for (const e of edges) {
    const a = groupOf(e.source)
    const b = groupOf(e.target)
    if (a === null || b === null || a === b) continue
    const out = next.get(a) ?? new Set<string>()
    if (out.has(b)) continue
    out.add(b)
    next.set(a, out)
    indeg.set(b, indeg.get(b)! + 1)
  }
  const order: string[] = []
  const left = new Set(members.keys())
  while (left.size > 0) {
    const ready = [...left].filter((g) => indeg.get(g) === 0).sort(byName)
    // 순환이면 들어오는 간선이 남은 채 멈춘다 — 이름이 가장 앞인 그룹부터 끊는다.
    const pick = ready[0] ?? [...left].sort(byName)[0]!
    order.push(pick)
    left.delete(pick)
    for (const b of next.get(pick) ?? []) if (left.has(b)) indeg.set(b, indeg.get(b)! - 1)
  }
  const clusters: LayoutCluster[] = order.map((g) => ({
    name: model.tableGroups[g]!.name,
    tableIds: members.get(g)!,
  }))
  if (loose.length > 0) clusters.push({ name: null, tableIds: loose })
  return clusters
}
