import { useEffect, useMemo, useRef, type Ref } from 'react'
import { ChevronDown, ChevronUp, MoreHorizontal, Plus, Table2, Trash2 } from 'lucide-react'
import {
  Badge,
  Button,
  Field,
  Heading,
  IconButton,
  Kbd,
  Menu,
  MenuItem,
  MenuSeparator,
  NativeSelect,
  Text,
  TextInput,
  ToggleButton,
} from '@develma/ui'
import { toast } from '@/lib/toast'
import {
  composeTableLogicalName,
  composeTablePhysicalName,
  computeWarnings,
  customFieldsFor,
  generatePhysicalName,
  setTableGroup,
  type Column,
  type CustomField,
  type Domain,
  type ProjectModel,
  type Warning,
} from '@erdd/core'
import { useEditorStore, type ViewMode } from './store.js'
import { useModelMutation } from './use-model.js'
import { newId } from './uid.js'
import { updateTable } from './model-edits.js'
import {
  addColumn,
  clearColumnDomain,
  removeColumn,
  reorderColumn,
  setColumnDomain,
  updateColumn,
} from './column-edits.js'
import { canRegisterTerm, createTerm } from './dict-edits.js'
import { NamePair, type NameDraft, type NamePatch } from './name-pair.js'
import { setCustomValue } from './custom-field-edits.js'
import { BulkPanel } from './bulk-panel.js'
import { RelationshipPanel } from './relationship-panel.js'
import { NotePanel } from './note-panel.js'
import { GroupPanel } from './group-panel.js'
import { IndexSection } from './index-section.js'
import { WarningBadge } from './warning-badge.js'
import { CustomFieldsSection } from './custom-fields-section.js'
import { useAddTable } from './use-add-table.js'
import { ColumnLabel, ColumnMark, columnDisplayName, foreignKeyColumnIds } from './column-marks.js'
import { icon } from '@/components/icon'
import { Panel } from './panel.js'
import { cn } from '@/lib/utils'
import { formatCount } from '@/lib/format'
import { useDraftInput } from '@/lib/use-draft'

/** blur 시 값이 바뀌었으면 producer로 커밋하는 입력. */
function CommitInput(props: {
  /** 고치는 대상의 id. */
  owner: string
  value: string
  readOnly: boolean
  onCommit: (value: string) => void
}) {
  const input = useDraftInput(props.value, props.owner, props.onCommit)
  return <TextInput {...input} className="font-mono" readonly={props.readOnly} />
}

/**
 * 우측 편집 패널. 어떤 패널(테이블·관계·메모·그룹·일괄·빈 상태)이 뜨든 `data-editor-panel` 안에 둔다 —
 * 단축키(`use-shortcuts.ts`)가 keydown 대상이 이 안이면 Delete/Backspace 를 무시하는 판정 표식이다.
 *
 * ⚠️ 경계 자체가 포커스를 받는다(`tabIndex={-1}`). 「패널을 누르면 포커스가 패널 안의 버튼으로 간다」는
 * 전제는 WebKit(버튼 클릭에 포커스를 주지 않는다)과 제목·라벨·여백 클릭에서 거짓이라, 그때 포커스가
 * body 로 남아 이어 친 Backspace 가 펼친 컬럼을 지운다. 경계가 포커스를 받으면 패널 어디를 눌러도
 * keydown 대상이 패널 안이다. 그래서 `display: contents` 로 두면 안 된다(포커스를 못 받는다) —
 * 패널 `aside` 를 담는 flex 박스로 두어 폭·스크롤은 `aside` 가 그대로 정한다. 경계의 포커스 링은 숨긴다
 * (안쪽 컨트롤의 `focus-visible` 링은 그대로다).
 */
export function EditPanel({ projectId }: { projectId: string }) {
  return (
    <div data-editor-panel tabIndex={-1} className="flex min-h-0 shrink-0 outline-none">
      <EditPanelBody projectId={projectId} />
    </div>
  )
}

function EditPanelBody({ projectId }: { projectId: string }) {
  const model = useEditorStore((s) => s.model)
  const canEdit = useEditorStore((s) => s.canEdit)
  const selectedTableIds = useEditorStore((s) => s.selectedTableIds)
  const selectedColumnIds = useEditorStore((s) => s.selectedColumnIds)
  const selectedRelationshipId = useEditorStore((s) => s.selectedRelationshipId)
  const selectedNoteId = useEditorStore((s) => s.selectedNoteId)
  const selectedGroupId = useEditorStore((s) => s.selectedGroupId)
  const selectColumn = useEditorStore((s) => s.selectColumn)
  const viewMode = useEditorStore((s) => s.viewMode)
  const mutate = useModelMutation(projectId)
  const namingRules = useEditorStore((s) => s.namingRules)
  const dialects = useEditorStore((s) => s.dialects)
  const table = selectedTableIds.length === 1 ? model.tables[selectedTableIds[0]!] : undefined
  const warnings = useMemo(
    () => computeWarnings(model, namingRules, dialects),
    [model, namingRules, dialects],
  )
  const tableFields = useMemo(() => customFieldsFor(model, 'table'), [model])
  const columnFields = useMemo(() => customFieldsFor(model, 'column'), [model])
  // 노드와 같은 규칙(관계의 자식 쪽 컬럼)이다 — column-marks.tsx 한 곳이 정한다.
  const fkIds = useMemo(() => foreignKeyColumnIds(model), [model])
  const selectedRowRef = useRef<HTMLLIElement | null>(null)
  const firstSelectedColumnId = selectedColumnIds[0]
  useEffect(() => {
    // block: 'nearest' — 이미 보이는 컬럼을 클릭했을 때 패널이 튀지 않아야 한다.
    selectedRowRef.current?.scrollIntoView({ block: 'nearest' })
  }, [firstSelectedColumnId])

  if (selectedRelationshipId) return <RelationshipPanel projectId={projectId} />

  if (selectedNoteId) return <NotePanel projectId={projectId} />

  if (selectedGroupId) return <GroupPanel projectId={projectId} />

  // 상세 편집(컬럼 목록·논리명·커스텀 항목)은 다중 선택에서 의미가 모호하다 — 일괄 작업으로 바꾼다.
  // BulkPanel이 main의 「N개 선택됨」 안내를 흡수한다(개수 + 목록 + 그룹 이동 + 삭제).
  if (selectedTableIds.length >= 2) return <BulkPanel projectId={projectId} />

  if (!table) return <EmptyPanel projectId={projectId} canEdit={canEdit} />

  const columns = Object.values(model.columns)
    .filter((c) => c.tableId === table.id)
    .sort((a, b) => a.order - b.order)
  const tid = table.id

  return (
    <Panel>
      <div className="grid gap-3">
        {/* key={tid} — 선택이 다른 테이블로 옮겨갈 때 draft 가 남지 않게 한다. */}
        <NamePair
          key={tid}
          projectId={projectId}
          logicalName={table.logicalName}
          physicalName={table.physicalName}
          idPrefix="tbl"
          physicalLabel="테이블 물리명"
          canEdit={canEdit}
          applyNames={(m, patch) => updateTable(m, tid, patch)}
        />
        {/* ⚠️ NamePair **밖**에 둔다 — NamePair 는 컬럼과 공유하는데 컬럼에는 템플릿이 없다.
            두 줄이 나란히 서므로 라벨로 구분한다(슬롯 prop 을 뚫는 것보다 싸다). */}
        {namingRules.tablePhysicalTemplate !== '' && (
          <Text as="p" size="sm" color="muted" className="-mt-1 font-mono">
            물리 → {composeTablePhysicalName(table, model, namingRules)}
          </Text>
        )}
        {namingRules.tableLogicalTemplate !== '' && (
          <Text as="p" size="sm" color="muted" className="-mt-1 font-mono">
            논리 → {composeTableLogicalName(table, model, namingRules)}
          </Text>
        )}
        <Field label="소속 그룹">
          <NativeSelect
            value={table.groupId ?? ''}
            disabled={!canEdit}
            onChange={(e) => {
              const groupId = e.target.value === '' ? null : e.target.value
              void mutate((m) => setTableGroup(m, tid, groupId), { summary: '그룹 배정' })
            }}
          >
            <option value="">미분류</option>
            {Object.values(model.tableGroups).map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <CustomFieldsSection
          owner={tid}
          fields={tableFields}
          values={table.custom}
          warnings={warnings.filter((w) => w.scope === 'table' && w.entityId === tid)}
          canEdit={canEdit}
          onChange={(fieldId, value) => {
            void mutate((m) => setCustomValue(m, 'table', tid, fieldId, value), {
              summary: '커스텀 항목 값 변경',
            })
          }}
        />
      </div>

      <div className="mt-6 flex items-center justify-between">
        <Heading level={3} size="title">
          컬럼{' '}
          <Text size="sm" color="muted" className="ml-1">
            {formatCount(columns.length)}
          </Text>
        </Heading>
        {canEdit && (
          <Button
            size="sm"
            color="neutral"
            startIcon={icon(Plus)}
            label="컬럼 추가"
            onClick={() => {
              const id = newId()
              void mutate((m) => addColumn(m, tid, { id }), { summary: '컬럼 추가' })
              // 만든 컬럼은 바로 선택(=펼침)한다 — 이름을 곧바로 칠 수 있게. 테이블 추가가 select 하는 것과
              // 같은 순서(낙관적 반영 직후)다.
              selectColumn(tid, id, 'replace')
            }}
          />
        )}
      </div>

      <ul className="mt-2 grid gap-1">
        {columns.map((c, i) => {
          /**
           * 컬럼 이름 갱신 규칙. 대상별 규칙을 담는 자리이므로 「논리명이 용어와 완전일치하면
           * 도메인도 함께 채운다」가 여기에 있다.
           * ⚠️ **물리명이 비어 있던 경우에만** 돈다 — 가드를 없애 「항상」으로 넓히는 것은 제품 동작
           * 변경이라 사용자와 정해야 한다(naming.md 「알려진 한계」 의 「컬럼 도메인 자동 지정은 「물리명이 빌 때만」이다」). `m` 은 producer 진입 시점 모델이라 "변경 전 물리명"을 그대로 읽는다.
           */
          const applyNames = (m: ProjectModel, patch: NamePatch) => {
            const before = m.columns[c.id]
            const next = updateColumn(m, c.id, patch)
            const cur = next.columns[c.id]
            if (patch.logicalName === undefined || !before || !cur) return next
            if (before.physicalName.trim() !== '' || patch.logicalName.trim() === '') return next
            if (cur.domainId !== null) return next
            const gen = generatePhysicalName(patch.logicalName, next.words, next.terms, namingRules)
            return gen.domainId ? setColumnDomain(next, c.id, gen.domainId) : next
          }
          return (
            <ColumnRow
              key={c.id}
              column={c}
              isFirst={i === 0}
              isLast={i === columns.length - 1}
              canEdit={canEdit}
              domains={Object.values(model.domains)}
              selected={selectedColumnIds.includes(c.id)}
              isFk={fkIds.has(c.id)}
              viewMode={viewMode}
              onSelect={(mode) => selectColumn(tid, c.id, mode)}
              rowRef={c.id === firstSelectedColumnId ? selectedRowRef : undefined}
              warnings={warnings.filter((w) => w.scope === 'column' && w.entityId === c.id)}
              onPatch={(patch) => void mutate((m) => updateColumn(m, c.id, patch))}
              onRemove={() => void mutate((m) => removeColumn(m, c.id), { summary: '컬럼 삭제' })}
              onMove={(dir) => void mutate((m) => reorderColumn(m, c.id, dir))}
              projectId={projectId}
              applyNames={applyNames}
              onRegisterTerm={(draft) => {
                // ⚠️ 아직 커밋되지 않은 draft 를 쓴다. 커밋값을 읽으면 「치고 바로 등록」에서 컬럼은
                // 새 이름으로, 용어는 옛 이름으로 갈라진다.
                const { logicalName, physicalName } = draft
                const domainId = c.domainId
                const id = newId()
                // 이름 확정과 용어 등록을 **한 producer** 로 묶는다 — 갈리면 Revision 2건에 내용도 어긋난다.
                void mutate(
                  (m) => {
                    const patch: NamePatch = {}
                    if (logicalName !== c.logicalName) patch.logicalName = logicalName
                    if (physicalName !== c.physicalName) patch.physicalName = physicalName
                    const next = Object.keys(patch).length > 0 ? applyNames(m, patch) : m
                    return createTerm(next, {
                      id,
                      logicalName,
                      physicalName,
                      domainId,
                      description: null,
                      origin: null,
                    })
                  },
                  { summary: '용어 등록' },
                ).then((r) => {
                  // useModelMutation 의 계약 — 완료 토스트는 applied 일 때만 낸다(거절·noop 은 아니다).
                  if (r === 'applied') toast.success(`용어 「${logicalName}」을(를) 등록했습니다`)
                })
              }}
              onDomainChange={(domainId) => {
                if (domainId === '') {
                  void mutate((m) => clearColumnDomain(m, c.id), { summary: '도메인 해제' })
                } else {
                  void mutate((m) => setColumnDomain(m, c.id, domainId), { summary: '도메인 지정' })
                }
              }}
              customFields={columnFields}
              onCustomChange={(fieldId, value) => {
                void mutate((m) => setCustomValue(m, 'column', c.id, fieldId, value), {
                  summary: '커스텀 항목 값 변경',
                })
              }}
            />
          )
        })}
        {columns.length === 0 && (
          <li>
            <Text size="sm" color="muted">
              컬럼이 없습니다.
            </Text>
          </li>
        )}
      </ul>

      <IndexSection projectId={projectId} tableId={tid} />
    </Panel>
  )
}

function ColumnRow(props: {
  column: Column
  isFirst: boolean
  isLast: boolean
  warnings: Warning[]
  domains: Domain[]
  canEdit: boolean
  /** 펼침 여부. store 의 `selectedColumnIds` 에 있으면 펼친다 — 선택의 진실 원본은 하나다. */
  selected: boolean
  isFk: boolean
  viewMode: ViewMode
  /** 캔버스 컬럼 클릭과 같은 store 액션(`selectColumn`)으로 고른다. */
  onSelect: (mode: 'replace' | 'toggle' | 'range') => void
  rowRef?: Ref<HTMLLIElement>
  projectId: string
  onPatch: (patch: Partial<Omit<Column, 'id' | 'tableId'>>) => void
  onRemove: () => void
  onMove: (dir: -1 | 1) => void
  onDomainChange: (domainId: string) => void
  applyNames: (m: ProjectModel, patch: NamePatch) => ProjectModel
  onRegisterTerm: (draft: NameDraft) => void
  customFields: CustomField[]
  onCustomChange: (fieldId: string, value: string) => void
}) {
  const { column: c, canEdit } = props
  return (
    <li aria-selected={props.selected} ref={props.rowRef}>
      {/* 압축 행: [표시 칸] [이름] [타입] [더보기]. 펼침은 store 선택을 그대로 비춘다. */}
      <div
        className={cn(
          'flex min-h-8 items-center gap-1.5 rounded-ui px-1.5 hover:bg-ui-hover',
          props.selected && 'rounded-b-none bg-ui-accent-soft hover:bg-ui-accent-soft',
        )}
      >
        <button
          type="button"
          aria-expanded={props.selected}
          className="flex min-h-8 min-w-0 flex-1 items-center gap-1.5 rounded-ui-sm text-left text-[13px] focus-visible:outline-2 focus-visible:outline-ui-focus"
          onClick={(e) => {
            const mode = e.shiftKey ? 'range' : e.metaKey || e.ctrlKey ? 'toggle' : 'replace'
            props.onSelect(mode)
          }}
        >
          <ColumnMark column={c} isFk={props.isFk} warnings={props.warnings} />
          <ColumnLabel
            column={c}
            viewMode={props.viewMode}
            className={cn((c.isPk || props.selected) && 'font-semibold')}
          />
          <span className="shrink-0 font-mono text-[11.5px] text-ui-muted">{c.type}</span>
        </button>
        {canEdit && (
          <Menu
            trigger={
              <IconButton
                size="sm"
                label={`${columnDisplayName(c, props.viewMode) || '이름 없는 컬럼'} 더보기`}
                tooltip="더보기"
                icon={icon(MoreHorizontal)}
              />
            }
          >
            <MenuItem
              icon={icon(ChevronUp)}
              isDisabled={props.isFirst}
              onAction={() => props.onMove(-1)}
            >
              위로
            </MenuItem>
            <MenuItem
              icon={icon(ChevronDown)}
              isDisabled={props.isLast}
              onAction={() => props.onMove(1)}
            >
              아래로
            </MenuItem>
            <MenuSeparator />
            <MenuItem icon={icon(Trash2)} color="danger" onAction={props.onRemove}>
              컬럼 삭제
            </MenuItem>
          </Menu>
        )}
      </div>
      {props.selected && <ColumnDetail {...props} />}
    </li>
  )
}

/** 펼친 행의 상세 폼. 펼친(=선택된) 컬럼에만 마운트된다. */
function ColumnDetail(props: Parameters<typeof ColumnRow>[0]) {
  const { column: c, canEdit } = props
  const model = useEditorStore((s) => s.model)
  // 용어 중복 판정은 프로젝트 규칙으로 구분자를 벗겨 비교한다.
  const namingRules = useEditorStore((s) => s.namingRules)
  const locked = c.domainId !== null
  const domain = locked ? props.domains.find((d) => d.id === c.domainId) : undefined
  return (
    <div className="mb-1 grid gap-2 rounded-b-ui border border-t-0 border-ui-border p-2.5">
      <WarningBadge warnings={props.warnings} className="w-fit" />
      <NamePair
        projectId={props.projectId}
        logicalName={c.logicalName}
        physicalName={c.physicalName}
        idPrefix={`col-${c.id}`}
        physicalLabel="물리명"
        canEdit={canEdit}
        applyNames={props.applyNames}
        extra={
          canEdit
            ? (draft) => {
                // 판정도 draft 기준이다 — 커밋값으로 보면 방금 친 이름이 중복인데도 버튼이 활성이다.
                const termCheck = canRegisterTerm(model, draft, namingRules)
                return (
                  <div>
                    <Button
                      size="sm"
                      color="neutral"
                      label="용어 등록"
                      disabled={!termCheck.ok}
                      title={
                        termCheck.reason === 'duplicate'
                          ? '같은 논리명의 용어가 이미 있습니다'
                          : termCheck.reason === 'empty'
                            ? '논리명과 물리명이 모두 있어야 등록할 수 있습니다'
                            : undefined
                      }
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => props.onRegisterTerm(draft)}
                    />
                  </div>
                )
              }
            : undefined
        }
      />
      <Field label="도메인">
        <NativeSelect
          value={c.domainId ?? ''}
          disabled={!canEdit}
          onChange={(e) => {
            const domainId = e.target.value
            props.onDomainChange(domainId)
          }}
        >
          <option value="">없음</option>
          {props.domains.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Field label="타입">
        {locked ? (
          <TextInput
            className="font-mono"
            disabled
            value={domain ? `${domain.logicalType} (도메인: ${domain.name})` : c.type}
          />
        ) : (
          <CommitInput
            owner={c.id}
            value={c.type}
            readOnly={!canEdit}
            onCommit={(v) => props.onPatch({ type: v })}
          />
        )}
      </Field>
      <div className="flex gap-1.5">
        <ToggleButton
          isSelected={c.isPk}
          isDisabled={!canEdit}
          onChange={(isPk) => props.onPatch({ isPk })}
        >
          PK
        </ToggleButton>
        <ToggleButton
          isSelected={!c.nullable}
          isDisabled={!canEdit}
          onChange={(on) => props.onPatch({ nullable: !on })}
        >
          NN
        </ToggleButton>
      </div>
      <CustomFieldsSection
        owner={c.id}
        fields={props.customFields}
        values={c.custom}
        warnings={props.warnings.filter((w) => w.kind === 'custom-required')}
        canEdit={canEdit}
        onChange={props.onCustomChange}
      />
    </div>
  )
}

/**
 * 편집 패널 빈 상태의 단축키. **`use-shortcuts.ts` 와 `toolbar.tsx` 에 실제로 걸린 키만** 적는다 —
 * 바인딩을 바꾸면 여기도 고친다. `edit` 는 편집 권한이 있어야 동작하는 키다(읽기 전용에서는 숨긴다).
 */
const SHORTCUTS: ReadonlyArray<{ label: string; keys: string[]; edit: boolean }> = [
  { label: '복사', keys: ['Cmd/Ctrl', 'C'], edit: false },
  { label: '잘라내기', keys: ['Cmd/Ctrl', 'X'], edit: true },
  { label: '붙여넣기', keys: ['Cmd/Ctrl', 'V'], edit: true },
  { label: '선택 삭제', keys: ['Delete'], edit: true },
  { label: '실행 취소', keys: ['Cmd/Ctrl', 'Z'], edit: true },
  { label: '다시 실행', keys: ['Cmd/Ctrl', 'Shift', 'Z'], edit: true },
]

/** 아무것도 고르지 않았을 때. 첫 동작(테이블 추가)과 단축키를 보인다. */
function EmptyPanel({ projectId, canEdit }: { projectId: string; canEdit: boolean }) {
  return (
    <Panel>
      <div className="grid gap-3.5">
        {!canEdit && <Badge className="justify-self-start">읽기 전용으로 열려 있습니다</Badge>}
        <span className="flex size-10 items-center justify-center rounded-ui-lg bg-ui-accent-soft text-ui-accent-text">
          <Table2 className="size-5" />
        </span>
        <div className="grid gap-1">
          <Heading level={3} size="title">
            선택한 테이블이 없습니다
          </Heading>
          <Text as="p" color="muted">
            캔버스나 왼쪽 목록에서 테이블을 고르면 이름·컬럼·그룹을 여기서 편집합니다.
          </Text>
        </div>
        {canEdit && <AddTableButton projectId={projectId} />}
        <dl aria-label="단축키" className="grid gap-1.5">
          {SHORTCUTS.filter((k) => canEdit || !k.edit).map((k) => (
            <div key={k.label} className="flex items-center justify-between gap-2">
              <dt>
                <Text color="muted">{k.label}</Text>
              </dt>
              <dd>
                <Kbd size="sm" keys={k.keys} />
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </Panel>
  )
}

/** 하단 바 「테이블 추가」와 같은 함수(`useAddTable`)다. 편집 권한이 있을 때만 렌더한다. */
function AddTableButton({ projectId }: { projectId: string }) {
  const onAdd = useAddTable(projectId)
  return (
    <Button
      className="justify-self-start"
      startIcon={icon(Plus)}
      label="테이블 추가"
      onClick={onAdd}
    />
  )
}
