import { describe, expect, it } from 'vitest'
import {
  CLUSTER_GAP,
  computeLayout,
  estimateTableSize,
  estimateTableSizes,
  strategyRequest,
  type LayeredFn,
  type LayoutRequest,
} from './layout-engine.js'
import { createEmptyModel, type Column, type Position, type ProjectModel } from './model.js'

/**
 * 테스트용 계층 배치. dagre 대신 쓰는 작은 결정적 구현이다 — rank 는 최장 경로(순환은 노드 수로
 * 자른다), 같은 rank 안은 입력 순서대로 nodesep 간격으로 놓는다. 겹치지 않는 것은 이 함수가
 * 보장하고, 엔진이 지켜야 하는 것은 **묶음끼리** 겹치지 않는 것이다.
 */
const fakeLayered: LayeredFn = (nodes, edges, opts) => {
  const rank = new Map(nodes.map((n) => [n.id, 0]))
  for (let i = 0; i < nodes.length; i++) {
    for (const e of edges) {
      const s = rank.get(e.source)
      const t = rank.get(e.target)
      if (s === undefined || t === undefined) continue
      if (s + 1 > t && s + 1 < nodes.length) rank.set(e.target, s + 1)
    }
  }
  const ranks: Array<typeof nodes> = []
  for (const n of nodes) (ranks[rank.get(n.id)!] ??= []).push(n)
  const out = new Map<string, Position>()
  let main = 0
  for (const row of ranks) {
    if (row === undefined) continue
    let cross = 0
    let depth = 0
    for (const n of row) {
      const [w, h] = opts.rankdir === 'TB' ? [n.width, n.height] : [n.height, n.width]
      out.set(n.id, opts.rankdir === 'TB' ? { x: cross, y: main } : { x: main, y: cross })
      cross += w + opts.nodesep
      depth = Math.max(depth, h)
    }
    main += depth + opts.ranksep
  }
  return out
}

type Rect = { minX: number; minY: number; maxX: number; maxY: number }

function rectOf(pos: Map<string, Position>, req: LayoutRequest, id: string): Rect {
  const p = pos.get(id)!
  const s = req.sizes.get(id)!
  return { minX: p.x, minY: p.y, maxX: p.x + s.width, maxY: p.y + s.height }
}

function overlaps(a: Rect, b: Rect): boolean {
  return a.minX < b.maxX && b.minX < a.maxX && a.minY < b.maxY && b.minY < a.maxY
}

function bbox(rects: Rect[]): Rect {
  return {
    minX: Math.min(...rects.map((r) => r.minX)),
    minY: Math.min(...rects.map((r) => r.minY)),
    maxX: Math.max(...rects.map((r) => r.maxX)),
    maxY: Math.max(...rects.map((r) => r.maxY)),
  }
}

/** 두 사각형이 어느 한 축으로라도 `gap` 보다 멀리 떨어져 있는가. */
function separatedBy(a: Rect, b: Rect, gap: number): boolean {
  return (
    b.minX - a.maxX > gap || a.minX - b.maxX > gap || b.minY - a.maxY > gap || a.minY - b.maxY > gap
  )
}

/** 고정 픽스처 — 테이블 30개(크기 제각각)·관계 40개(LCG)·묶음 4개. */
function fixture(): LayoutRequest {
  let seed = 7
  const rnd = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648
    return seed / 2147483648
  }
  const tableIds = Array.from({ length: 30 }, (_, i) => `t${String(i).padStart(2, '0')}`)
  const sizes = new Map(
    tableIds.map((id) => [
      id,
      { width: 192 + Math.floor(rnd() * 200), height: 72 + Math.floor(rnd() * 8) * 28 },
    ]),
  )
  const edges: Array<{ source: string; target: string }> = []
  for (let i = 0; i < 40; i++) {
    edges.push({
      source: tableIds[Math.floor(rnd() * 30)]!,
      target: tableIds[Math.floor(rnd() * 30)]!,
    })
  }
  const clusters = [0, 1, 2, 3].map((k) => ({
    name: `c${k}`,
    tableIds: tableIds.filter((_, i) => i % 4 === k),
  }))
  return { tableIds, sizes, edges, clusters, direction: 'TB', flow: 'LR' }
}

function clusterBoxes(req: LayoutRequest, pos: Map<string, Position>): Rect[] {
  return req.clusters!.map((c) => bbox(c.tableIds.map((id) => rectOf(pos, req, id))))
}

describe('computeLayout', () => {
  it('computeLayout 은 어떤 두 테이블도 겹치지 않게 놓는다', () => {
    const req = fixture()
    const pos = computeLayout(req, fakeLayered)
    expect(pos.size).toBe(30)
    const rects = req.tableIds.map((id) => rectOf(pos, req, id))
    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) {
        expect(overlaps(rects[i]!, rects[j]!), `${req.tableIds[i]} × ${req.tableIds[j]}`).toBe(
          false,
        )
      }
    }
  })

  it('묶음 상자 사이 간격은 56 보다 크다', () => {
    expect(CLUSTER_GAP).toBeGreaterThan(56)
    for (const flow of ['LR', 'TB'] as const) {
      const req = { ...fixture(), flow }
      const boxes = clusterBoxes(req, computeLayout(req, fakeLayered))
      for (let i = 0; i < boxes.length; i++) {
        for (let j = i + 1; j < boxes.length; j++) {
          expect(separatedBy(boxes[i]!, boxes[j]!, 56), `${flow} c${i} × c${j}`).toBe(true)
        }
      }
    }
  })

  it('묶음은 적힌 순서대로 flow 방향에 놓인다', () => {
    // 관계는 뒤 묶음 → 앞 묶음으로만 향한다. 그래도 순서는 적힌 대로여야 한다.
    // 흐름 방향으로 얇은 상자라야 세 개가 한 줄에 든다(줄 길이 한도 = sqrt(면적 합) × 1.5).
    const ids = ['a', 'b', 'c']
    const thin = (s: { width: number; height: number }) => new Map(ids.map((id) => [id, s]))
    const req: LayoutRequest = {
      tableIds: ids,
      sizes: thin({ width: 100, height: 600 }),
      edges: [
        { source: 'c', target: 'b' },
        { source: 'b', target: 'a' },
      ],
      clusters: [
        { name: 'first', tableIds: ['c'] },
        { name: 'second', tableIds: ['a'] },
        { name: 'third', tableIds: ['b'] },
      ],
      direction: 'TB',
      flow: 'LR',
    }
    const lr = computeLayout(req, fakeLayered)
    expect(new Set(ids.map((id) => lr.get(id)!.y)).size).toBe(1)
    expect(lr.get('c')!.x).toBeLessThan(lr.get('a')!.x)
    expect(lr.get('a')!.x).toBeLessThan(lr.get('b')!.x)
    const tb = computeLayout(
      { ...req, flow: 'TB', sizes: thin({ width: 600, height: 100 }) },
      fakeLayered,
    )
    expect(new Set(ids.map((id) => tb.get(id)!.x)).size).toBe(1)
    expect(tb.get('c')!.y).toBeLessThan(tb.get('a')!.y)
    expect(tb.get('a')!.y).toBeLessThan(tb.get('b')!.y)
  })

  it('묶음이 많으면 줄을 바꾼다', () => {
    const ids = Array.from({ length: 20 }, (_, i) => `k${String(i).padStart(2, '0')}`)
    const req: LayoutRequest = {
      tableIds: ids,
      sizes: new Map(ids.map((id) => [id, { width: 192, height: 100 }])),
      edges: [],
      clusters: ids.map((id) => ({ name: id, tableIds: [id] })),
      direction: 'TB',
      flow: 'LR',
    }
    const pos = computeLayout(req, fakeLayered)
    const ys = new Set(ids.map((id) => pos.get(id)!.y))
    expect(ys.size).toBeGreaterThan(1)
    // 줄이 바뀌어도 순서는 유지된다 — 첫 줄 왼쪽 끝이 첫 묶음이다.
    expect(pos.get('k00')).toEqual({ x: 0, y: 0 })
  })

  it('같은 입력이면 같은 좌표', () => {
    const req = fixture()
    const a = computeLayout(req, fakeLayered)
    const rev = <T>(xs: T[]) => [...xs].reverse()
    const shuffled: LayoutRequest = {
      ...req,
      tableIds: rev(req.tableIds),
      sizes: new Map(rev([...req.sizes])),
      edges: rev(req.edges),
      clusters: req.clusters!.map((c) => ({ ...c, tableIds: rev(c.tableIds) })),
    }
    const b = computeLayout(shuffled, fakeLayered)
    expect(Object.fromEntries([...b].sort())).toEqual(Object.fromEntries([...a].sort()))
  })

  it('묶음 없는 경로(tb·grid)도 입력 순서와 무관하게 같은 좌표', () => {
    const base = fixture()
    const names = new Map(
      base.tableIds.map((id, i) => [id, `N${String((i * 7) % 30).padStart(2, '0')}`]),
    )
    // 섞는다 — 역순이 아니라 홀짝을 갈라 이름 순서와도 어긋나게 한다.
    const shuffle = <T>(xs: T[]) => [
      ...xs.filter((_, i) => i % 2 === 1),
      ...xs.filter((_, i) => i % 2 === 0),
    ]
    for (const extra of [{}, { grid: true }] as const) {
      const req: LayoutRequest = { ...base, names, clusters: null, ...extra }
      const a = computeLayout(req, fakeLayered)
      const b = computeLayout(
        {
          ...req,
          tableIds: shuffle(req.tableIds),
          edges: shuffle(req.edges),
          sizes: new Map(shuffle([...req.sizes])),
        },
        fakeLayered,
      )
      expect(Object.fromEntries([...b].sort()), JSON.stringify(extra)).toEqual(
        Object.fromEntries([...a].sort()),
      )
    }
  })

  it('0개는 빈 Map, 1개는 원점, 자기참조 관계는 무시한다', () => {
    const empty: LayoutRequest = {
      tableIds: [],
      sizes: new Map(),
      edges: [],
      clusters: null,
      direction: 'TB',
      flow: 'LR',
    }
    expect(computeLayout(empty, fakeLayered).size).toBe(0)
    expect(computeLayout({ ...empty, clusters: [] }, fakeLayered).size).toBe(0)

    const seen: Array<{ source: string; target: string }> = []
    const spy: LayeredFn = (n, e, o) => {
      seen.push(...e)
      return fakeLayered(n, e, o)
    }
    const one: LayoutRequest = {
      ...empty,
      tableIds: ['x'],
      sizes: new Map([['x', { width: 200, height: 100 }]]),
      edges: [{ source: 'x', target: 'x' }],
    }
    expect(computeLayout(one, spy)).toEqual(new Map([['x', { x: 0, y: 0 }]]))
    expect(computeLayout({ ...one, clusters: [{ name: null, tableIds: ['x'] }] }, spy)).toEqual(
      new Map([['x', { x: 0, y: 0 }]]),
    )
    expect(seen.filter((e) => e.source === e.target)).toEqual([])
  })

  it('관계 없는 묶음도 겹치지 않게 놓는다', () => {
    const req = { ...fixture(), edges: [] }
    const pos = computeLayout(req, fakeLayered)
    const rects = req.tableIds.map((id) => rectOf(pos, req, id))
    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) expect(overlaps(rects[i]!, rects[j]!)).toBe(false)
    }
  })

  it('grid 는 관계를 무시하고 물리명 순으로 행을 채운다', () => {
    const ids = ['z', 'y', 'x', 'w', 'v']
    const names = new Map([
      ['z', 'A_FIRST'],
      ['y', 'B_SECOND'],
      ['x', 'C_THIRD'],
      ['w', 'D_FOURTH'],
      ['v', 'E_FIFTH'],
    ])
    let called = false
    const req: LayoutRequest = {
      tableIds: ids,
      sizes: new Map(ids.map((id) => [id, { width: 200, height: 100 }])),
      names,
      edges: [{ source: 'v', target: 'z' }],
      clusters: null,
      direction: 'TB',
      flow: 'LR',
      grid: true,
    }
    const pos = computeLayout(req, () => {
      called = true
      return new Map()
    })
    expect(called).toBe(false)
    // 5개 → 열 3개. 첫 행은 물리명 순 앞의 셋.
    expect(pos.get('z')).toEqual({ x: 0, y: 0 })
    expect(pos.get('y')!.y).toBe(0)
    expect(pos.get('x')!.y).toBe(0)
    expect(pos.get('z')!.x).toBeLessThan(pos.get('y')!.x)
    expect(pos.get('y')!.x).toBeLessThan(pos.get('x')!.x)
    expect(pos.get('w')!.y).toBeGreaterThan(100)
    expect(pos.get('w')!.x).toBe(0)
    const rects = ids.map((id) => rectOf(pos, req, id))
    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) expect(overlaps(rects[i]!, rects[j]!)).toBe(false)
    }
  })
})

function col(id: string, tableId: string, over: Partial<Column> = {}): Column {
  return {
    id,
    tableId,
    logicalName: id,
    physicalName: id.toUpperCase(),
    type: 'INT',
    isPk: false,
    autoIncrement: false,
    nullable: true,
    defaultValue: null,
    order: 0,
    comment: null,
    domainId: null,
    custom: {},
    ...over,
  }
}

function withTable(physicalName: string, logicalName: string, cols: Column[] = []): ProjectModel {
  const m = createEmptyModel()
  m.tables['t'] = {
    id: 't',
    logicalName,
    physicalName,
    comment: null,
    groupId: null,
    position: { x: 0, y: 0 },
    groupPosition: null,
    custom: {},
  }
  for (const c of cols) m.columns[c.id] = c
  return m
}

/**
 * 리뷰가 실측한 모양. P 는 복합 PK(p1, p2), K 는 P 를 가리키는 복합 FK 3개(컬럼 쌍이 서로 다르다)와
 * 다른 컬럼 4개로 컬럼 10개다. K 에는 합성 행 3개, P 에는 1개(세 관계가 같은 부모 컬럼 쌍)가 생긴다.
 */
function compositeModel(): ProjectModel {
  const m = createEmptyModel()
  for (const [id, name] of [
    ['P', 'P'],
    ['K', 'K'],
  ] as const) {
    m.tables[id] = {
      id,
      logicalName: name,
      physicalName: name,
      comment: null,
      groupId: null,
      position: { x: 0, y: 0 },
      groupPosition: null,
      custom: {},
    }
  }
  ;['p1', 'p2', 'p3'].forEach((id, i) => (m.columns[id] = col(id, 'P', { order: i, isPk: i < 2 })))
  ;['k0', 'k1', 'k2', 'k3', 'k4', 'k5', 'k6', 'k7', 'k8', 'k9'].forEach(
    (id, i) => (m.columns[id] = col(id, 'K', { order: i })),
  )
  const fk = (rid: string, a: string, b: string) => {
    m.relationships[rid] = {
      id: rid,
      parentTableId: 'P',
      childTableId: 'K',
      columnMappings: [
        { childColumnId: a, parentColumnId: 'p1' },
        { childColumnId: b, parentColumnId: 'p2' },
      ],
      cardinality: '1:N',
      identifying: false,
      name: null,
    }
  }
  fk('r1', 'k1', 'k2')
  fk('r2', 'k3', 'k4')
  fk('r3', 'k5', 'k6')
  return m
}

describe('estimateTableSize', () => {
  it('estimateTableSize 는 긴 물리명·한글 논리명·긴 타입에서 폭이 커지고 최소 192 이다', () => {
    const base = estimateTableSize(withTable('A', 'a'), 't')
    expect(base.width).toBe(192)
    const longPhys = estimateTableSize(withTable('TB_MEMBER_ADDRESS_HISTORY_DETAIL', 'a'), 't')
    expect(longPhys.width).toBeGreaterThan(192)
    // 한글은 두 칸이다 — 같은 글자 수의 라틴보다 넓다. 논리명이 헤더 첫 줄(14px)에 서는 논리명 보기로 잰다
    // (혼합 보기는 논리명이 11px 둘째 줄이라 15자로는 최소 폭을 넘지 않는다).
    const hangul = estimateTableSize(
      withTable('A', '회원주소변경이력상세정보테이블'),
      't',
      'logical',
    )
    const latin = estimateTableSize(withTable('A', 'abcdefghijklmno'), 't', 'logical')
    expect(hangul.width).toBeGreaterThan(latin.width)
    expect(hangul.width).toBeGreaterThan(192)
    const longType = estimateTableSize(
      withTable('A', 'a', [
        col('c1', 't', { type: 'VARCHAR(4000) CHARACTER SET utf8mb4 COLLATE x' }),
      ]),
      't',
    )
    expect(longType.width).toBeGreaterThan(192)
  })

  it('보기 방식에 따라 보이는 이름만 잰다', () => {
    const m = withTable('TB_MEMBER_ADDRESS_HISTORY_DETAIL_X', '회원')
    expect(estimateTableSize(m, 't', 'physical').width).toBeGreaterThan(
      estimateTableSize(m, 't', 'logical').width,
    )
    expect(estimateTableSize(m, 't', 'both').width).toBeGreaterThanOrEqual(
      estimateTableSize(m, 't', 'physical').width,
    )
  })

  // 아래 값은 웹 렌더(erdd serve + 헤드리스 브라우저, 노드 offsetHeight)와 맞춘 값이다.
  // 테두리 2 + 헤더 36(혼합 보기 52) + 헤더 아래 선 1 + 행마다 28. 그룹 색 띠 4, PK 묶음 아래 선 1.
  it('높이는 행마다 28px — 혼합 보기 컬럼 41개는 1203', () => {
    expect(estimateTableSize(withTable('A', 'a'), 't').height).toBe(83)
    const cols = Array.from({ length: 41 }, (_, i) => col(`c${i}`, 't', { order: i }))
    expect(estimateTableSize(withTable('BIG', 'b', cols), 't').height).toBe(1203)
    const three = [col('c1', 't'), col('c2', 't'), col('c3', 't')]
    expect(estimateTableSize(withTable('A', 'a', three), 't').height).toBe(139)
  })

  it('혼합 보기만 헤더가 두 줄이다 — 논리명·물리명 보기는 16px 낮다', () => {
    const m = withTable('A', 'a', [col('c1', 't')])
    expect(estimateTableSize(m, 't', 'both').height).toBe(83)
    expect(estimateTableSize(m, 't', 'physical').height).toBe(67)
    expect(estimateTableSize(m, 't', 'logical').height).toBe(67)
  })

  it('소속 그룹이 있으면 색 띠 4px, PK 가 있으면 구분선 1px 을 더한다', () => {
    const plain = withTable('A', 'a', [col('c1', 't')])
    const base = estimateTableSize(plain, 't', 'physical').height
    const grouped = withTable('A', 'a', [col('c1', 't')])
    grouped.tables['t'] = { ...grouped.tables['t']!, groupId: 'g' }
    expect(estimateTableSize(grouped, 't', 'physical').height).toBe(base + 4)
    const pk = withTable('A', 'a', [col('c1', 't', { isPk: true })])
    expect(estimateTableSize(pk, 't', 'physical').height).toBe(base + 1)
  })

  it('복합 관계의 합성 행을 자식·부모 양쪽 높이에 센다 — K 419, P 168', () => {
    const m = compositeModel()
    const sizes = estimateTableSizes(m, ['K', 'P'])
    expect(sizes.get('K')!.height).toBe(419)
    expect(sizes.get('P')!.height).toBe(168)
  })

  it('같은 부모 컬럼 조합을 가리키는 복합 FK 둘은 부모에 합성 행 1개다 — 웹 buildAnchors 와 같은 규칙', () => {
    const m = compositeModel()
    // r1·r2 는 둘 다 (p1, p2) 를 가리킨다. 부모 P 는 r3 까지 셋을 받아도 합성 행이 하나다.
    delete m.relationships['r3']
    const one = estimateTableSizes(m, ['P']).get('P')!.height
    delete m.relationships['r2']
    expect(estimateTableSizes(m, ['P']).get('P')!.height).toBe(one)
    // 컬럼 3개 + 합성 행 1개, PK 구분선 1.
    expect(one).toBe(168)
  })

  it('합성 행의 라벨 폭을 폭 후보에 넣는다', () => {
    const m = compositeModel()
    // 이름이 아주 긴 FK 컬럼 둘의 합성 라벨 (A, B) 가 가장 긴 줄이 되게 한다.
    for (const id of ['k1', 'k2']) {
      m.columns[id] = { ...m.columns[id]!, physicalName: 'X'.repeat(40) + id, type: 'INT' }
    }
    const plain = estimateTableSize({ ...m, relationships: {} }, 'K', 'physical').width
    expect(estimateTableSize(m, 'K', 'physical').width).toBeGreaterThan(plain)
  })

  it('헤더의 경고 알약 몫(44)과 NN 칩 자리(8+24)를 폭에 넣는다', () => {
    // 헤더가 가장 긴 줄: 26 + 40×14×0.62 + 8 + 44 = 425.2 → 426
    expect(estimateTableSize(withTable('A'.repeat(40), 'a'), 't', 'physical').width).toBe(426)
    const long = 'C'.repeat(50)
    const width = (nullable: boolean) =>
      estimateTableSize(
        withTable('A', 'a', [col('c1', 't', { physicalName: long, nullable })]),
        't',
        'physical',
      ).width
    // 26 + 16 + 8 + 50×12×0.62 + 8 + 3×12×0.6… — NN 이 아니어도 칩 자리를 비워 두므로 폭이 같다.
    expect(width(true)).toBe(width(false))
    const noLabel = estimateTableSize(
      withTable('A', 'a', [col('c1', 't', { physicalName: '', type: '' })]),
      't',
      'physical',
    ).width
    expect(noLabel).toBe(192)
    expect(width(true)).toBe(Math.ceil(26 + 16 + 8 + 50 * 12 * 0.62 + 8 + 3 * 12 * 0.62 + 8 + 24))
  })

  it('혼합 보기 헤더는 두 줄이라 긴 쪽 하나만 폭이 된다', () => {
    // 첫 줄 26 + 40×14×0.62 + 8 + 44 = 425.2, 둘째 줄 26 + 40×11 = 466(전각)
    expect(estimateTableSize(withTable('A'.repeat(40), '가'.repeat(40)), 't', 'both').width).toBe(
      466,
    )
    expect(estimateTableSize(withTable('A'.repeat(40), 'a'), 't', 'both').width).toBe(426)
  })

  it('없는 테이블은 최소 폭에 가장 큰 모양의 높이다', () => {
    expect(estimateTableSize(createEmptyModel(), 'nope')).toEqual({ width: 192, height: 88 })
  })
})

describe('strategyRequest', () => {
  function grouped(): ProjectModel {
    const m = createEmptyModel()
    const add = (id: string, name: string, groupId: string | null) => {
      m.tables[id] = {
        id,
        logicalName: name,
        physicalName: name,
        comment: null,
        groupId,
        position: { x: 0, y: 0 },
        groupPosition: null,
        custom: {},
      }
    }
    m.tableGroups['g1'] = { id: 'g1', name: '주문', color: '#000', comment: null, alias: '' }
    m.tableGroups['g2'] = { id: 'g2', name: '회원', color: '#000', comment: null, alias: '' }
    m.tableGroups['g3'] = { id: 'g3', name: '코드', color: '#000', comment: null, alias: '' }
    add('a', 'ORD', 'g1')
    add('b', 'ORD_ITEM', 'g1')
    add('c', 'MBR', 'g2')
    add('d', 'CD', 'g3')
    add('e', 'LOOSE', null)
    // 회원 → 주문 (부모 → 자식). 그룹 그래프의 위상 순서는 회원이 주문보다 앞이다.
    m.relationships['r1'] = {
      id: 'r1',
      parentTableId: 'c',
      childTableId: 'a',
      columnMappings: [],
      cardinality: '1:N',
      identifying: false,
      name: null,
    }
    return m
  }
  const sizes = (ids: string[]) => new Map(ids.map((id) => [id, { width: 200, height: 100 }]))

  it("strategyRequest('groups') — 묶음 = 테이블 그룹(위상 순서, 같으면 그룹 이름 순), 미분류는 마지막 묶음 하나", () => {
    const m = grouped()
    const ids = Object.keys(m.tables)
    const req = strategyRequest(m, 'groups', ids, sizes(ids))
    // 회원(g2)은 주문(g1)의 부모라 먼저. 코드(g3)는 관계가 없어 이름 순으로 들어간다.
    expect(req.clusters!.map((c) => c.name)).toEqual(['코드', '회원', '주문', null])
    expect(req.clusters![2]!.tableIds.sort()).toEqual(['a', 'b'])
    expect(req.clusters![3]!.tableIds).toEqual(['e'])
    expect(req.edges).toEqual([{ source: 'c', target: 'a' }])
  })

  it('strategyRequest 는 tb·lr 에 묶음을 두지 않고 grid 에 grid 를 켠다', () => {
    const m = grouped()
    const ids = Object.keys(m.tables)
    expect(strategyRequest(m, 'tb', ids, sizes(ids))).toMatchObject({
      clusters: null,
      direction: 'TB',
    })
    expect(strategyRequest(m, 'lr', ids, sizes(ids))).toMatchObject({
      clusters: null,
      direction: 'LR',
    })
    expect(strategyRequest(m, 'grid', ids, sizes(ids))).toMatchObject({ grid: true })
  })

  it('strategyRequest 는 넘겨받은 테이블 밖을 가리키는 관계를 뺀다', () => {
    const m = grouped()
    const req = strategyRequest(m, 'tb', ['a', 'b'], sizes(['a', 'b']))
    expect(req.edges).toEqual([])
    expect(req.tableIds).toEqual(['a', 'b'])
  })
})
