import dagre from '@dagrejs/dagre'
import type { LayeredFn } from '@erdd/core'

/**
 * core 배치 엔진(`computeLayout`)에 넣는 계층 배치. 웹 `apps/web/src/editor/auto-layout.ts` 의
 * `computeAutoLayout` 과 같은 dagre 호출이다 — 같은 입력이면 웹과 같은 좌표가 나와야 한다.
 */
export const dagreLayered: LayeredFn = (nodes, edges, opts) => {
  const g = new dagre.graphlib.Graph()
  g.setGraph({ rankdir: opts.rankdir, ranksep: opts.ranksep, nodesep: opts.nodesep })
  g.setDefaultEdgeLabel(() => ({}))
  for (const n of nodes) g.setNode(n.id, { width: n.width, height: n.height })
  for (const e of edges) if (e.source !== e.target) g.setEdge(e.source, e.target)
  dagre.layout(g)
  const out = new Map<string, { x: number; y: number }>()
  for (const n of nodes) {
    const dn = g.node(n.id) // dagre 는 중심 좌표 → 좌상단으로 바꾼다
    out.set(n.id, { x: dn.x - n.width / 2, y: dn.y - n.height / 2 })
  }
  return out
}
