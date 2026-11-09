import type { Node } from '@xyflow/react'
import { estimateTableSizes, type ProjectModel, type SizeMode, type TableGroup } from '@erdd/core'
import type { ViewMode } from './store.js'
import { GROUP_PAD, tableBounds } from './group-move.js'

export type GroupNodeData = { group: TableGroup; selected: boolean }

/** 에디터 보기 방식 → 크기 추정의 보기 방식. `mixed` 는 물리+논리다. */
export function sizeModeOf(viewMode: ViewMode): SizeMode {
  return viewMode === 'mixed' ? 'both' : viewMode
}

export function buildGroupNodes(
  model: ProjectModel,
  selectedGroupId: string | null,
  canEdit: boolean,
  viewMode: ViewMode = 'mixed',
): Node<GroupNodeData>[] {
  const nodes: Node<GroupNodeData>[] = []
  // 영역 크기는 멤버의 추정 크기로 잰다 — 실측이 없어서다. 크기를 한 번에 재 O(테이블 × 컬럼)을 피한다.
  const sizes = estimateTableSizes(
    model,
    Object.values(model.tables)
      .filter((t) => t.groupId !== null)
      .map((t) => t.id),
    sizeModeOf(viewMode),
  )
  for (const group of Object.values(model.tableGroups)) {
    const members = Object.values(model.tables).filter((t) => t.groupId === group.id)
    const b = tableBounds(model, members, sizes)
    if (b === null) continue
    nodes.push({
      id: `group:${group.id}`,
      type: 'group',
      position: { x: b.minX - GROUP_PAD, y: b.minY - GROUP_PAD },
      width: b.maxX - b.minX + GROUP_PAD * 2,
      height: b.maxY - b.minY + GROUP_PAD * 2,
      selectable: false,
      draggable: canEdit,
      zIndex: 0,
      data: { group, selected: group.id === selectedGroupId },
    })
  }
  return nodes
}
