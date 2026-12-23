import { Plus } from 'lucide-react'
import { Button, Checkbox, Heading, NativeSelect, Text, TextInput } from '@develma/ui'
import { createIndex, updateIndex, removeIndex, type IndexDef } from '@erdd/core'
import { useEditorStore } from './store.js'
import { useModelMutation } from './use-model.js'
import { newId } from './uid.js'
import { icon } from '@/components/icon'
import { DeleteButton, MoveButton } from '@/components/icon-buttons'
import { useDraftInput } from '@/lib/use-draft'

type IndexColumns = IndexDef['columns']

function nextIndexName(usedNames: Set<string>): string {
  let n = 1
  while (usedNames.has(`IX_${n}`)) n++
  return `IX_${n}`
}

export function IndexSection({ projectId, tableId }: { projectId: string; tableId: string }) {
  const model = useEditorStore((s) => s.model)
  const canEdit = useEditorStore((s) => s.canEdit)
  const mutate = useModelMutation(projectId)
  const indexes = Object.values(model.indexes).filter((ix) => ix.tableId === tableId)
  const tableColumns = Object.values(model.columns)
    .filter((c) => c.tableId === tableId)
    .sort((a, b) => a.order - b.order)

  const onAdd = () => {
    const id = newId()
    void mutate(
      (m) =>
        createIndex(m, {
          id,
          tableId,
          name: nextIndexName(new Set(Object.values(m.indexes).map((ix) => ix.name))),
        }),
      { summary: '인덱스 추가' },
    )
  }

  return (
    <>
      <div className="mt-6 flex items-center justify-between">
        <Heading level={3} size="title">
          인덱스
        </Heading>
        {canEdit && (
          <Button
            size="sm"
            color="neutral"
            startIcon={icon(Plus)}
            label="인덱스 추가"
            onClick={onAdd}
          />
        )}
      </div>
      <ul className="mt-2 grid gap-3">
        {indexes.map((ix) => (
          <IndexRow
            key={ix.id}
            index={ix}
            canEdit={canEdit}
            columnName={(id) => model.columns[id]?.physicalName ?? '?'}
            availableColumns={tableColumns.filter(
              (c) => !ix.columns.some((ic) => ic.columnId === c.id),
            )}
            onPatch={(patch) =>
              void mutate((m) => updateIndex(m, ix.id, patch), { summary: '인덱스 수정' })
            }
            onRemove={() => void mutate((m) => removeIndex(m, ix.id), { summary: '인덱스 삭제' })}
          />
        ))}
        {indexes.length === 0 && (
          <li>
            <Text size="sm" color="muted">
              인덱스가 없습니다.
            </Text>
          </li>
        )}
      </ul>
    </>
  )
}

function IndexRow(props: {
  index: IndexDef
  canEdit: boolean
  columnName: (columnId: string) => string
  availableColumns: { id: string; physicalName: string }[]
  onPatch: (patch: Partial<Pick<IndexDef, 'name' | 'unique' | 'columns'>>) => void
  onRemove: () => void
}) {
  const { index: ix, canEdit } = props
  const cols = ix.columns

  const setColumns = (next: IndexColumns) => props.onPatch({ columns: next })
  const toggleDir = (i: number) =>
    setColumns(
      cols.map((c, j) =>
        j === i ? { ...c, direction: c.direction === 'asc' ? 'desc' : 'asc' } : c,
      ),
    )
  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir
    if (j < 0 || j >= cols.length) return
    const next = [...cols]
    ;[next[i], next[j]] = [next[j]!, next[i]!]
    setColumns(next)
  }
  const removeCol = (i: number) => setColumns(cols.filter((_, j) => j !== i))
  const addCol = (columnId: string) => setColumns([...cols, { columnId, direction: 'asc' }])

  const nameInput = useDraftInput(ix.name, ix.id, (name) => {
    if (name.trim() !== '') props.onPatch({ name })
  })

  return (
    <li className="grid gap-2 rounded-ui border border-ui-border p-2">
      <div className="flex items-center gap-1">
        <TextInput
          aria-label="인덱스명"
          {...nameInput}
          className="min-w-0 flex-1 font-mono"
          readonly={!canEdit}
        />
        {canEdit && <DeleteButton label="인덱스 삭제" onClick={props.onRemove} />}
      </div>
      <Checkbox
        isSelected={ix.unique}
        isDisabled={!canEdit}
        onChange={(unique) => props.onPatch({ unique })}
      >
        UNIQUE
      </Checkbox>
      <ul className="grid gap-1">
        {cols.map((c, i) => (
          <li key={c.columnId} className="flex items-center gap-1">
            <Text size="sm" truncate className="min-w-0 flex-1 font-mono">
              {props.columnName(c.columnId)}
            </Text>
            {/* 방향(ASC/DESC)은 값 표시를 겸하므로 숨기지 않고 disabled로만 잠근다. */}
            <Button
              size="sm"
              color="neutral"
              sizing="compact"
              label={c.direction.toUpperCase()}
              disabled={!canEdit}
              onClick={() => toggleDir(i)}
            />
            {canEdit && (
              <>
                <MoveButton
                  direction="up"
                  label="위로"
                  isDisabled={i === 0}
                  onClick={() => move(i, -1)}
                />
                <MoveButton
                  direction="down"
                  label="아래로"
                  isDisabled={i === cols.length - 1}
                  onClick={() => move(i, 1)}
                />
                <DeleteButton label="인덱스 컬럼 제거" onClick={() => removeCol(i)} />
              </>
            )}
          </li>
        ))}
        {cols.length === 0 && (
          <li>
            <Text size="sm" color="muted">
              구성 컬럼 없음
            </Text>
          </li>
        )}
      </ul>
      {props.availableColumns.length > 0 && (
        <NativeSelect
          size="sm"
          aria-label="인덱스 컬럼 추가"
          value=""
          disabled={!canEdit}
          onChange={(e) => {
            const columnId = e.target.value
            if (columnId) addCol(columnId)
          }}
        >
          <option value="">컬럼 추가…</option>
          {props.availableColumns.map((c) => (
            <option key={c.id} value={c.id}>
              {c.physicalName}
            </option>
          ))}
        </NativeSelect>
      )}
    </li>
  )
}
