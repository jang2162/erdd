import { useReactFlow } from '@xyflow/react'
import { setTableGroup } from '@erdd/core'
import { useEditorStore } from './store.js'
import { useModelMutation } from './use-model.js'
import { newId } from './uid.js'
import { addTable } from './model-edits.js'

/**
 * 「테이블 추가」 한 벌. 하단 바와 편집 패널 빈 상태가 같은 함수를 쓴다 — 두 벌이면 그룹 뷰 배정·
 * 화면 중앙 배치·선택 규칙이 언젠가 갈린다. React Flow 컨텍스트(`ReactFlowProvider`) 안에서만 부른다.
 */
export function useAddTable(projectId: string): () => void {
  const mutate = useModelMutation(projectId)
  const activeGroupView = useEditorStore((s) => s.activeGroupView)
  const select = useEditorStore((s) => s.select)
  const rf = useReactFlow()
  return () => {
    const id = newId()
    const center = rf.screenToFlowPosition({ x: window.innerWidth / 2, y: window.innerHeight / 2 })
    const agv = activeGroupView
    void mutate(
      (m) => {
        let n = addTable(m, { id, position: center })
        if (agv) n = setTableGroup(n, id, agv)
        return n
      },
      { summary: '테이블 추가' },
    )
    select(id)
  }
}
