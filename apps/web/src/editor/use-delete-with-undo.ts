import { useCallback } from 'react'
import type { ProjectModel } from '@erdd/core'
import { toast } from '@/lib/toast'
import { useEditorStore } from './store.js'
import { useModelMutation, useUndoRedo } from './use-model.js'

/**
 * 실행 취소로 되살릴 수 있는 삭제 — 묻지 않고 지운 뒤 「되돌리기」 토스트를 띄운다. 도메인·단어·용어·커스텀 항목이 쓴다.
 *
 * ⚠️ 실행 취소는 **마지막 편집 하나**를 되돌린다. 토스트가 떠 있는 동안 다른 편집이 이어졌으면 그 편집을 되돌리게
 * 되므로, 이 삭제가 아직 마지막 편집일 때만 되돌린다. 스택의 항목은 편집마다 새 배열이라 참조로 가린다.
 */
export function useDeleteWithUndo(projectId: string) {
  const mutate = useModelMutation(projectId)
  const { undo } = useUndoRedo(projectId)
  return useCallback(
    async (
      producer: (model: ProjectModel) => ProjectModel,
      { summary, title, description }: { summary: string; title: string; description?: string },
    ) => {
      if ((await mutate(producer, { summary })) !== 'applied') return
      const lastEdit = () => useEditorStore.getState().undoStack.at(-1)
      const deletion = lastEdit()
      toast.undo(title, {
        description,
        onUndo: () => {
          if (deletion !== undefined && lastEdit() === deletion) void undo()
          else toast.info('그 뒤에 다른 편집이 있습니다. Cmd/Ctrl+Z 로 차례대로 되돌리세요')
        },
      })
    },
    [mutate, undo],
  )
}
