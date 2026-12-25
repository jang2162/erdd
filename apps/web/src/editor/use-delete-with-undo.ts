import { useCallback } from 'react'
import type { ProjectModel } from '@erdd/core'
import { toast } from '@/lib/toast'
import { useEditorStore } from './store.js'
import { useModelMutation, useUndoRedo } from './use-model.js'

/**
 * 실행 취소로 되살릴 수 있는 삭제 — 묻지 않고 지운 뒤 「되돌리기」 토스트를 띄운다. 도메인·단어·용어·커스텀 항목이 쓴다.
 *
 * ⚠️ 실행 취소는 **마지막 편집 하나**를 되돌린다. 토스트가 떠 있는 동안 다른 편집이 이어졌으면 그 편집을 되돌리게
 * 되므로, 이 삭제가 아직 마지막 편집일 때만 되돌린다. 기록에 없으면(이미 되살렸거나 다시 읽기로 비워졌다)
 * Cmd/Ctrl+Z 를 권하지 않는다 — 그대로 누르면 상관없는 앞선 편집이 취소된다. 스택의 항목은 편집마다 새 배열이라 참조로 가린다.
 */
export function useDeleteWithUndo(projectId: string) {
  const mutate = useModelMutation(projectId)
  const { undo } = useUndoRedo(projectId)
  return useCallback(
    async (
      producer: (model: ProjectModel) => ProjectModel,
      { summary, title, description }: { summary: string; title: string; description?: string },
    ) => {
      // 지운 줄과 함께 누른 단추가 사라지면 포커스가 창 밖(body)으로 떨어져 Esc 로 창을 못 닫는다. 먼저 창으로 옮긴다.
      // jsdom 과 Chromium 에서는 없어도 창으로 돌아간다. WebKit 과 Firefox 가 돌려주지 않는다(@develma/ui 0.10.0).
      document.activeElement?.closest<HTMLElement>('[role="dialog"]')?.focus()
      if ((await mutate(producer, { summary })) !== 'applied') return
      const lastEdit = () => useEditorStore.getState().undoStack.at(-1)
      const deletion = lastEdit()
      toast.undo(title, {
        description,
        onUndo: () => {
          if (deletion === undefined || !useEditorStore.getState().undoStack.includes(deletion))
            toast.info('되돌리지 못했습니다. 이미 복원했거나 실행 취소 기록이 없습니다.')
          else if (lastEdit() === deletion) void undo()
          else
            toast.info('되돌리지 못했습니다. 이후 편집부터 Cmd/Ctrl+Z로 차례대로 실행 취소하세요.')
        },
      })
    },
    [mutate, undo],
  )
}
