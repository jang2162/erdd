import { useEffect, useMemo, useRef, type Ref } from 'react'
import { ChevronDown, ChevronUp, MoreHorizontal, Plus, Table2, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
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
import { primaryTableId, useEditorStore, type ViewMode } from './store.js'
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
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { FieldLabel } from '@/components/field-label'
import { cn } from '@/lib/utils'
import { formatCount } from '@/lib/format'

/** blur 시 값이 바뀌었으면 producer로 커밋하는 제어 인풋. */
function CommitInput(props: {
  id?: string
  label?: string
  value: string
  mono?: boolean
  readOnly?: boolean
  onCommit: (value: string) => void
}) {
  return (
    <Input
      id={props.id}
      aria-label={props.label ? props.label : undefined}
      defaultValue={props.value}
      key={props.value}
      className={props.mono ? 'font-mono' : undefined}
      readOnly={props.readOnly}
      onBlur={(e) => {
        if (e.target.value !== props.value) props.onCommit(e.target.value)
      }}
    />
  )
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
  const selectedTableId = useEditorStore(primaryTableId)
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
    <aside className="w-80 shrink-0 overflow-y-auto border-l bg-card p-4">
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
          <p className="-mt-1 text-xs text-muted-foreground">
            <span className="font-mono">
              물리 → {composeTablePhysicalName(table, model, namingRules)}
            </span>
          </p>
        )}
        {namingRules.tableLogicalTemplate !== '' && (
          <p className="-mt-1 text-xs text-muted-foreground">
            <span className="font-mono">
              논리 → {composeTableLogicalName(table, model, namingRules)}
            </span>
          </p>
        )}
        <div className="grid gap-1.5">
          <FieldLabel htmlFor="tbl-group">소속 그룹</FieldLabel>
          <select
            id="tbl-group"
            className="h-9 rounded-md border bg-background px-2 text-sm"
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
          </select>
        </div>
        <CustomFieldsSection
          fields={tableFields}
          values={table.custom}
          idPrefix={`tbl-custom-${tid}`}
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
        <h3 className="text-sm font-semibold">
          컬럼{' '}
          <span className="ml-1 text-xs font-normal text-muted-foreground">
            {formatCount(columns.length)}
          </span>
        </h3>
        {canEdit && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              const id = newId()
              void mutate((m) => addColumn(m, tid, { id }), { summary: '컬럼 추가' })
              // 만든 컬럼은 바로 선택(=펼침)한다 — 이름을 곧바로 칠 수 있게. 테이블 추가가 select 하는 것과
              // 같은 순서(낙관적 반영 직후)다.
              selectColumn(tid, id, 'replace')
            }}
          >
            <Plus /> 컬럼 추가
          </Button>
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
                // 새 이름으로, 용어는 옛 이름으로 갈라진다(설계 §3.2 가 지목한 "등록 버튼").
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
          <li className="text-xs text-muted-foreground">컬럼이 없습니다.</li>
        )}
      </ul>

      <IndexSection projectId={projectId} tableId={tid} />
    </aside>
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
          'flex min-h-9 items-center gap-1.5 rounded-md px-1.5 hover:bg-secondary',
          props.selected && 'rounded-b-none bg-primary/10 hover:bg-primary/10',
        )}
      >
        <button
          type="button"
          aria-expanded={props.selected}
          className="flex min-h-9 min-w-0 flex-1 items-center gap-1.5 text-left text-[13px] outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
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
          <span className="shrink-0 font-mono text-[11.5px] text-muted-foreground">{c.type}</span>
        </button>
        {canEdit && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                size="icon"
                variant="ghost"
                className="size-7 shrink-0 text-muted-foreground"
                aria-label={`${columnDisplayName(c, props.viewMode) || '이름 없는 컬럼'} 더보기`}
                title="더보기"
              >
                <MoreHorizontal className="size-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem disabled={props.isFirst} onSelect={() => props.onMove(-1)}>
                <ChevronUp /> 위로
              </DropdownMenuItem>
              <DropdownMenuItem disabled={props.isLast} onSelect={() => props.onMove(1)}>
                <ChevronDown /> 아래로
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onSelect={props.onRemove}>
                <Trash2 /> 컬럼 삭제
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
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
  // 용어 중복 판정은 프로젝트 규칙으로 구분자를 벗겨 비교한다(설계 D4).
  const namingRules = useEditorStore((s) => s.namingRules)
  const locked = c.domainId !== null
  const domain = locked ? props.domains.find((d) => d.id === c.domainId) : undefined
  return (
    <div className="mb-1 grid gap-2 rounded-b-md border border-t-0 p-2.5">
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
                      variant="ghost"
                      className="h-6 px-1.5 text-[10px]"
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
                    >
                      용어 등록
                    </Button>
                  </div>
                )
              }
            : undefined
        }
      />
      <div className="grid gap-1.5">
        <FieldLabel htmlFor={`col-domain-${c.id}`}>도메인</FieldLabel>
        <select
          id={`col-domain-${c.id}`}
          className="h-9 rounded-md border bg-background px-2 text-sm"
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
        </select>
      </div>
      {locked ? (
        <Input
          aria-label="타입"
          className="font-mono"
          disabled
          readOnly
          value={domain ? `${domain.logicalType} (도메인: ${domain.name})` : c.type}
        />
      ) : (
        <CommitInput
          id={`col-${c.id}-type`}
          label="타입"
          value={c.type}
          mono
          readOnly={!canEdit}
          onCommit={(v) => props.onPatch({ type: v })}
        />
      )}
      <div className="flex gap-1.5">
        <KeyToggle
          label="PK"
          pressed={c.isPk}
          disabled={!canEdit}
          onToggle={(on) => props.onPatch({ isPk: on })}
        />
        <KeyToggle
          label="NN"
          pressed={!c.nullable}
          disabled={!canEdit}
          onToggle={(on) => props.onPatch({ nullable: !on })}
        />
      </div>
      <CustomFieldsSection
        fields={props.customFields}
        values={c.custom}
        idPrefix={`col-custom-${c.id}`}
        warnings={props.warnings.filter((w) => w.kind === 'custom-required')}
        canEdit={canEdit}
        onChange={props.onCustomChange}
      />
    </div>
  )
}

/** PK·NN 토글(28px). 켜지면 primary 로 채운다. */
function KeyToggle(props: {
  label: string
  pressed: boolean
  disabled: boolean
  onToggle: (on: boolean) => void
}) {
  return (
    <button
      type="button"
      aria-pressed={props.pressed}
      disabled={props.disabled}
      className={cn(
        'inline-flex h-7 items-center rounded-md border px-2.5 font-mono text-xs font-semibold outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-60',
        props.pressed && 'border-primary bg-primary text-primary-foreground',
      )}
      onClick={() => props.onToggle(!props.pressed)}
    >
      {props.label}
    </button>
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
    <aside className="w-80 shrink-0 overflow-y-auto border-l bg-card p-4">
      <div className="grid gap-3.5">
        {!canEdit && (
          <p className="rounded-md bg-secondary px-2.5 py-1.5 text-xs font-semibold">
            읽기 전용으로 열려 있습니다
          </p>
        )}
        <span className="flex size-10 items-center justify-center rounded-[10px] bg-primary/10 text-primary">
          <Table2 className="size-5" />
        </span>
        <div className="grid gap-1">
          <h3 className="text-sm font-semibold">선택한 테이블이 없습니다</h3>
          <p className="text-[13px] text-muted-foreground">
            캔버스나 왼쪽 목록에서 테이블을 고르면 이름·컬럼·그룹을 여기서 편집합니다.
          </p>
        </div>
        {canEdit && <AddTableButton projectId={projectId} />}
        <dl aria-label="단축키" className="grid gap-1.5 text-[13px]">
          {SHORTCUTS.filter((k) => canEdit || !k.edit).map((k) => (
            <div key={k.label} className="flex items-center justify-between gap-2">
              <dt className="text-muted-foreground">{k.label}</dt>
              <dd className="flex items-center gap-1">
                {k.keys.map((key, i) => (
                  <span key={key} className="flex items-center gap-1">
                    {i > 0 && <span className="text-muted-foreground">+</span>}
                    <kbd className="rounded border bg-secondary px-1.5 font-mono text-[11px]">
                      {key}
                    </kbd>
                  </span>
                ))}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </aside>
  )
}

/** 하단 바 「테이블 추가」와 같은 함수(`useAddTable`)다. 편집 권한이 있을 때만 렌더한다. */
function AddTableButton({ projectId }: { projectId: string }) {
  const onAdd = useAddTable(projectId)
  return (
    <Button size="sm" className="w-fit" onClick={onAdd}>
      <Plus /> 테이블 추가
    </Button>
  )
}
