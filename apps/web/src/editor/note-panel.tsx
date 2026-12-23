import { Field, Textarea } from '@develma/ui'
import { ColorInput } from '@/components/color-input'
import { updateNote, removeNote } from './note-edits.js'
import { Panel, PanelHeader } from './panel.js'
import { useEditorStore } from './store.js'
import { useModelMutation } from './use-model.js'
import { useDraftInput } from '@/lib/use-draft'

export function NotePanel({ projectId }: { projectId: string }) {
  const model = useEditorStore((s) => s.model)
  const canEdit = useEditorStore((s) => s.canEdit)
  const noteId = useEditorStore((s) => s.selectedNoteId)!
  const selectNote = useEditorStore((s) => s.selectNote)
  const mutate = useModelMutation(projectId)
  const note = model.notes[noteId]
  // ⚠️ 훅은 조기 반환 앞에 와야 한다.
  const contentInput = useDraftInput(
    note?.content ?? '',
    noteId,
    (content) => void mutate((m) => updateNote(m, noteId, { content })),
  )
  if (!note) return null
  const onDelete = () => {
    selectNote(null)
    void mutate((m) => removeNote(m, noteId), { summary: '메모 삭제' })
  }
  return (
    <Panel>
      <PanelHeader title="메모" onDelete={canEdit ? onDelete : undefined} />
      <div className="grid gap-3">
        <Field label="내용">
          <Textarea rows={5} {...contentInput} readonly={!canEdit} />
        </Field>
        <ColorInput
          label="색상"
          value={note.color}
          owner={noteId}
          isDisabled={!canEdit}
          onCommit={(color) => void mutate((m) => updateNote(m, noteId, { color }))}
        />
      </div>
    </Panel>
  )
}
