import { ArrowUp } from 'lucide-react'
import { Button, Field, IconButton, Text, TextInput } from '@develma/ui'
import { toast } from '@/lib/toast'
import { updateGroup, deleteGroup, generatePhysicalName } from '@erdd/core'
import { useEditorStore } from './store.js'
import { useModelMutation } from './use-model.js'
import { ColorInput } from '@/components/color-input'
import { icon } from '@/components/icon'
import { formatCount } from '@/lib/format'
import { Panel, PanelHeader } from './panel.js'
import { useDraft, useDraftInput } from '@/lib/use-draft'

const ALIAS_RE = /[^A-Z0-9_]/g
/** 별칭은 물리 식별자다 — 타이핑 중에 규칙을 강제한다. */
function normalizeAlias(v: string): string {
  return v.toUpperCase().replace(ALIAS_RE, '')
}

export function GroupPanel({ projectId }: { projectId: string }) {
  const model = useEditorStore((s) => s.model)
  const canEdit = useEditorStore((s) => s.canEdit)
  const groupId = useEditorStore((s) => s.selectedGroupId)!
  const selectGroup = useEditorStore((s) => s.selectGroup)
  const enterGroupView = useEditorStore((s) => s.enterGroupView)
  const namingRules = useEditorStore((s) => s.namingRules)
  const mutate = useModelMutation(projectId)
  const group = model.tableGroups[groupId]
  // ⚠️ 훅은 조기 반환 앞에 와야 한다 — group 이 없을 수 있어 옵셔널로 읽는다.
  const patch = (values: Parameters<typeof updateGroup>[2], summary?: string) =>
    void mutate((m) => updateGroup(m, groupId, values), summary ? { summary } : undefined)
  const nameInput = useDraftInput(group?.name ?? '', groupId, (name) => {
    if (name.trim() !== '') patch({ name })
  })
  const alias = useDraft(group?.alias ?? '', groupId)
  const commentInput = useDraftInput(group?.comment ?? '', groupId, (text) => {
    const comment = text.trim() === '' ? null : text
    if (comment !== group?.comment) patch({ comment })
  })
  if (!group) return null

  const memberCount = Object.values(model.tables).filter((t) => t.groupId === groupId).length

  const onDelete = () => {
    selectGroup(null)
    void mutate((m) => deleteGroup(m, groupId), { summary: '그룹 삭제' })
  }
  const onFillAlias = () => {
    const gen = generatePhysicalName(group.name, model.words, model.terms, namingRules)
    if (!gen.physicalName) {
      toast.error(
        gen.unknownWords.length > 0
          ? `사전에 없는 단어: ${gen.unknownWords.join(', ')}`
          : '그룹 이름이 비어 있어 별칭을 만들 수 없습니다',
      )
      return
    }
    const next = normalizeAlias(gen.physicalName)
    alias.settle(next)
    if (next !== group.alias)
      void mutate((m) => updateGroup(m, groupId, { alias: next }), { summary: '그룹 별칭 생성' })
  }

  return (
    <Panel>
      <PanelHeader title="그룹" onDelete={canEdit ? onDelete : undefined} />
      <Text as="p" size="sm" color="muted" className="mb-4">
        소속 테이블 {formatCount(memberCount)}개
      </Text>
      <Button
        color="neutral"
        className="mb-4 w-full"
        label="이 그룹 뷰 열기"
        onClick={() => enterGroupView(groupId)}
      />
      <div className="grid gap-3">
        <Field label="이름">
          <TextInput {...nameInput} readonly={!canEdit} />
        </Field>
        <Field label="별칭">
          <div className="flex items-center gap-1">
            <TextInput
              className="min-w-0 flex-1 font-mono"
              value={alias.draft}
              readonly={!canEdit}
              onChange={(e) => alias.type(normalizeAlias(e.target.value))}
              onBlur={() => {
                alias.settle()
                if (alias.draft !== group.alias) patch({ alias: alias.draft }, '그룹 별칭 변경')
              }}
            />
            {canEdit && (
              <IconButton
                label="이름으로 별칭 채우기"
                icon={icon(ArrowUp)}
                // 포커스를 뺏지 않는다(막는 것은 포커스 이탈뿐이다 — name-pair.tsx 의 주석).
                onMouseDown={(e) => e.preventDefault()}
                onClick={onFillAlias}
              />
            )}
          </div>
        </Field>
        <ColorInput
          label="색상"
          value={group.color}
          owner={groupId}
          isDisabled={!canEdit}
          onCommit={(color) => patch({ color })}
        />
        <Field label="설명">
          <TextInput {...commentInput} readonly={!canEdit} />
        </Field>
      </div>
    </Panel>
  )
}
