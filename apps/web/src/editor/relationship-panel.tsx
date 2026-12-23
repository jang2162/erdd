import { useMemo } from 'react'
import { Button, Checkbox, Field, NativeSelect, Text, TextInput } from '@develma/ui'
import {
  computeWarnings,
  setRelationshipIdentifying,
  deleteRelationship,
  remapRelationshipChildColumn,
  resolveManyToMany,
} from '@erdd/core'
import { useEditorStore } from './store.js'
import { useModelMutation } from './use-model.js'
import { planJunction } from './edges.js'
import { newId } from './uid.js'
import { WarningBadge } from './warning-badge.js'
import { Panel, PanelHeader } from './panel.js'
import { useDraftInput } from '@/lib/use-draft'

export function RelationshipPanel({ projectId }: { projectId: string }) {
  const model = useEditorStore((s) => s.model)
  const canEdit = useEditorStore((s) => s.canEdit)
  const relId = useEditorStore((s) => s.selectedRelationshipId)!
  const selectRelationship = useEditorStore((s) => s.selectRelationship)
  // ⚠️ hook 은 아래 `if (!rel) return null` 보다 위에서 부른다 — 관계가 사라질 때 hook 개수가
  //    달라지면 React 가 터진다.
  const select = useEditorStore((s) => s.select)
  const namingRules = useEditorStore((s) => s.namingRules)
  const activeGroupView = useEditorStore((s) => s.activeGroupView)
  const mutate = useModelMutation(projectId)
  const rel = model.relationships[relId]
  const relWarnings = useMemo(
    () => computeWarnings(model).filter((w) => w.scope === 'relationship' && w.entityId === relId),
    [model, relId],
  )
  const nameInput = useDraftInput(rel?.name ?? '', relId, (text) => {
    const name = text.trim() === '' ? null : text
    if (name === rel?.name) return
    void mutate((m) => {
      const r = m.relationships[relId]
      if (!r) return m
      return { ...m, relationships: { ...m.relationships, [relId]: { ...r, name } } }
    })
  })
  if (!rel) return null

  const parent = model.tables[rel.parentTableId]
  const child = model.tables[rel.childTableId]
  const childColumns = Object.values(model.columns)
    .filter((c) => c.tableId === rel.childTableId)
    .sort((a, b) => a.order - b.order)
  // hook 이 아니라 순수 계산이므로 조건문 아래여도 된다.
  const junctionPlan = planJunction(model, relId, newId, { namingRules, activeGroupView })

  const onDelete = () => {
    selectRelationship(null)
    void mutate((m) => deleteRelationship(m, relId), { summary: '관계 삭제' })
  }

  return (
    <Panel>
      <PanelHeader
        title="관계"
        badge={<WarningBadge warnings={relWarnings} />}
        onDelete={canEdit ? onDelete : undefined}
      />

      <Text as="p" size="sm" color="muted" className="mb-4">
        <span className="font-mono">{child?.physicalName}</span> →{' '}
        <span className="font-mono">{parent?.physicalName}</span>
      </Text>

      <div className="grid gap-3">
        <Field label="카디널리티">
          <NativeSelect
            value={rel.cardinality}
            disabled={!canEdit}
            onChange={(e) => {
              const cardinality = e.target.value as '1:1' | '1:N'
              void mutate((m) => {
                const r = m.relationships[relId]
                if (!r) return m
                return {
                  ...m,
                  relationships: { ...m.relationships, [relId]: { ...r, cardinality } },
                }
              })
            }}
          >
            <option value="1:N">1 : N</option>
            <option value="1:1">1 : 1</option>
          </NativeSelect>
        </Field>

        <Checkbox
          isSelected={rel.identifying}
          isDisabled={!canEdit}
          onChange={(identifying) =>
            void mutate((m) => setRelationshipIdentifying(m, relId, identifying), {
              summary: '식별 관계 전환',
            })
          }
        >
          식별 관계 (자식 기본 키 편입)
        </Checkbox>

        <Field label="관계명">
          <TextInput {...nameInput} readonly={!canEdit} />
        </Field>

        <div role="group" aria-label="컬럼 매핑" className="grid gap-1.5">
          <Text aria-hidden weight="medium">
            컬럼 매핑
          </Text>
          <ul className="grid gap-2">
            {rel.columnMappings.map((mm) => {
              const p = model.columns[mm.parentColumnId]
              return (
                <li
                  key={mm.parentColumnId}
                  className="grid grid-cols-[1fr_auto_1fr] items-center gap-1"
                >
                  <NativeSelect
                    size="sm"
                    className="min-w-0 font-mono"
                    aria-label={`부모 ${p?.physicalName ?? '?'} 에 잇는 자식 컬럼`}
                    value={mm.childColumnId}
                    disabled={!canEdit}
                    onChange={(e) => {
                      const newChildColumnId = e.target.value
                      void mutate(
                        (m) =>
                          remapRelationshipChildColumn(m, {
                            relationshipId: relId,
                            parentColumnId: mm.parentColumnId,
                            newChildColumnId,
                          }),
                        { summary: '매핑 변경' },
                      )
                    }}
                  >
                    {childColumns.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.physicalName}
                      </option>
                    ))}
                  </NativeSelect>
                  <Text size="sm" color="muted">
                    →
                  </Text>
                  <Text size="sm" color="muted" truncate className="font-mono">
                    {p?.physicalName ?? '?'}
                  </Text>
                </li>
              )
            })}
            {rel.columnMappings.length === 0 && (
              <li>
                <Text size="sm" color="muted">
                  매핑 없음
                </Text>
              </li>
            )}
          </ul>
        </div>

        {canEdit && (
          <div className="grid gap-1.5 border-t border-ui-border pt-3">
            <Button
              color="neutral"
              label="교차 테이블로 풀기"
              disabled={!junctionPlan.ok}
              onClick={() => {
                if (!junctionPlan.ok) return
                const { junction, a, b } = junctionPlan
                // 선택을 교차 테이블로 옮긴다 — 이 mutation 으로 원본 관계가 사라지므로,
                // 선택이 관계에 남아 있으면 패널이 없는 관계를 그리려다 통째로 사라진다.
                // select 는 CLEARED_SELECTION 을 펼치므로(store.ts) 관계 선택도 함께 지운다.
                select(junction.id)
                void mutate(
                  (m) => resolveManyToMany(m, { relationshipId: relId, junction, a, b }),
                  { summary: '교차 테이블로 풀기' },
                )
              }}
            />
            {!junctionPlan.ok && junctionPlan.reason === 'identifying' && (
              <Text as="p" size="sm" color="muted">
                식별 관계는 풀 수 없습니다 — 위 &quot;식별 관계&quot; 체크를 먼저 해제하세요
              </Text>
            )}
            {!junctionPlan.ok && junctionPlan.reason === 'no-pk' && (
              <Text as="p" size="sm" color="muted">
                교차 테이블에 넘길 기본 키가 없습니다 — 부모에 기본 키가 있어야 하고, 자식에는 이
                관계의 FK 를 뺀 기본 키가 남아야 합니다
              </Text>
            )}
            {!junctionPlan.ok && junctionPlan.reason === 'downstream' && (
              <Text as="p" size="sm" color="muted">
                이 관계의 FK 컬럼을 다른 관계가 참조하고 있어 풀 수 없습니다 — 먼저 그 관계를
                정리하세요
              </Text>
            )}
          </div>
        )}
      </div>
    </Panel>
  )
}
