import { ChevronDown, FileText, LayoutGrid, Plus, Redo2, Trash2, Undo2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useReactFlow } from '@xyflow/react'
import {
  computeLayout,
  estimateTableSizes,
  setTableGroup,
  strategyRequest,
  type LayoutStrategy,
} from '@erdd/core'
import { useEditorStore } from './store.js'
import { useModelMutation, useUndoRedo } from './use-model.js'
import { newId } from './uid.js'
import { addTable, moveTable, moveTableGroupPosition, removeTable } from './model-edits.js'
import { addNote } from './note-edits.js'
import { dagreLayered } from './auto-layout.js'
import { sizeModeOf } from './group-nodes.js'
import { BulkDeleteDialog } from './bulk-panel.js'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { formatCount } from '@/lib/format'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'

/** 「자동 정렬」 메뉴 항목. 순서가 화면 순서다. */
const LAYOUT_ITEMS: ReadonlyArray<{ strategy: LayoutStrategy; label: string }> = [
  { strategy: 'tb', label: '위에서 아래로' },
  { strategy: 'lr', label: '왼쪽에서 오른쪽으로' },
  { strategy: 'groups', label: '그룹별로 묶기' },
  { strategy: 'grid', label: '격자로 촘촘하게' },
]

export function Toolbar({ projectId }: { projectId: string }) {
  const canEdit = useEditorStore((s) => s.canEdit)
  const mutate = useModelMutation(projectId)
  const { undo, redo, canUndo, canRedo } = useUndoRedo(projectId)
  const model = useEditorStore((s) => s.model)
  const selectedTableIds = useEditorStore((s) => s.selectedTableIds)
  const [confirmingBulk, setConfirmingBulk] = useState(false)
  const activeGroupView = useEditorStore((s) => s.activeGroupView)
  const viewMode = useEditorStore((s) => s.viewMode)
  const select = useEditorStore((s) => s.select)
  const selectNote = useEditorStore((s) => s.selectNote)
  const rf = useReactFlow()
  const visibleTables = Object.values(model.tables).filter((t) =>
    activeGroupView ? t.groupId === activeGroupView : true,
  )

  useEffect(() => {
    if (!canEdit) return
    const onKey = (e: KeyboardEvent) => {
      const meta = e.metaKey || e.ctrlKey
      if (!meta || e.key.toLowerCase() !== 'z') return
      const target = e.target as HTMLElement | null
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      )
        return
      e.preventDefault()
      if (e.shiftKey) void redo()
      else void undo()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [undo, redo, canEdit])

  const onAdd = () => {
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
  // 다중 선택이면 일괄 패널과 **같은 확인 다이얼로그**를 띄운다. 여기서 주 선택 하나만 지우면
  // 화면에 3개가 하이라이트된 채 1개만 사라져 무엇이 지워질지 예측할 수 없다(설계 7절).
  // 선택 정리는 여기서 하지 않는다 — useSubmit의 낙관적 setModel 직후 pruneSelection이
  // 모든 로컬 쓰기 경로를 덮으므로, 여기서 또 비우면 규칙이 두 벌이 된다.
  const onDelete = () => {
    if (selectedTableIds.length === 0) return
    if (selectedTableIds.length >= 2) {
      setConfirmingBulk(true)
      return
    }
    const id = selectedTableIds[0]!
    void mutate((m) => removeTable(m, id), { summary: '테이블 삭제' })
  }
  const onAddNote = () => {
    const id = newId()
    const center = rf.screenToFlowPosition({ x: window.innerWidth / 2, y: window.innerHeight / 2 })
    void mutate((m) => addNote(m, { id, position: center }), { summary: '메모 추가' })
    selectNote(id)
  }
  // 크기는 React Flow 실측을 넘긴다. 실측이 없는 노드(아직 그려지지 않음)만 보기 방식으로 추정한다.
  // 그룹 뷰에서는 groupPosition 에, 전체 뷰에서는 position 에 쓴다 — 되돌리기는 mutate 한 번이다.
  const onAutoLayout = (strategy: LayoutStrategy) => {
    const agv = activeGroupView
    if (visibleTables.length < 2) return
    const ids = visibleTables.map((t) => t.id)
    const estimated = estimateTableSizes(model, ids, sizeModeOf(viewMode))
    const sizes = new Map(
      ids.map((id) => {
        const m = rf.getNode(id)?.measured
        const est = estimated.get(id)!
        // 「그룹별」은 큰 쪽을 넣는다 — 그룹 색상 영역은 추정 크기로 그려지므로(buildGroupNodes),
        // 실측만 넣으면 영역이 묶음 상자 밖으로 나가 이웃 묶음의 영역과 겹칠 수 있다.
        if (strategy === 'groups') {
          return [
            id,
            {
              width: Math.max(m?.width ?? 0, est.width),
              height: Math.max(m?.height ?? 0, est.height),
            },
          ]
        }
        return [id, { width: m?.width ?? est.width, height: m?.height ?? est.height }]
      }),
    )
    const pos = computeLayout(strategyRequest(model, strategy, ids, sizes), dagreLayered)
    void mutate(
      (m) => {
        let n = m
        for (const [id, p] of pos) n = agv ? moveTableGroupPosition(n, id, p) : moveTable(n, id, p)
        return n
      },
      { summary: '자동 정렬' },
    )
  }

  if (!canEdit) {
    return (
      <div className="flex items-center gap-2">
        <Badge variant="secondary">읽기 전용</Badge>
      </div>
    )
  }

  return (
    <div className="flex items-center gap-2">
      <Button size="sm" onClick={onAdd}>
        <Plus /> 테이블 추가
      </Button>
      <Button size="sm" variant="outline" disabled={!!activeGroupView} onClick={onAddNote}>
        <FileText /> 메모
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="sm" variant="outline" disabled={visibleTables.length < 2}>
            <LayoutGrid /> 자동 정렬 <ChevronDown className="size-3" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          {LAYOUT_ITEMS.map((item) => (
            <DropdownMenuItem
              key={item.strategy}
              // 그룹 뷰는 한 그룹만 보이므로 「그룹별」 묶음이 하나뿐이라 의미가 없다.
              disabled={item.strategy === 'groups' && !!activeGroupView}
              onSelect={() => onAutoLayout(item.strategy)}
            >
              {item.label}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <BulkDeleteDialog
        projectId={projectId}
        ids={selectedTableIds}
        open={confirmingBulk}
        onOpenChange={setConfirmingBulk}
      />
      <div className="mx-1 h-5 w-px bg-border" />
      <Button
        size="icon"
        variant="ghost"
        className="size-8"
        disabled={!canUndo}
        aria-label="실행 취소"
        onClick={() => void undo()}
      >
        <Undo2 className="size-4" />
      </Button>
      <Button
        size="icon"
        variant="ghost"
        className="size-8"
        disabled={!canRedo}
        aria-label="다시 실행"
        onClick={() => void redo()}
      >
        <Redo2 className="size-4" />
      </Button>
      {/* 선택이 있을 때만 나타난다 — 늘 비활성으로 자리를 차지하던 「삭제」를 대신한다. 버튼의 접근
          이름은 「삭제」 그대로다(단축키 Delete 와 같은 동작). */}
      {selectedTableIds.length >= 1 && (
        <div className="flex h-8 items-center gap-1 rounded-md bg-primary/10 pr-0.5 pl-2.5 text-xs font-semibold text-primary">
          <span>{formatCount(selectedTableIds.length)}개 선택됨</span>
          <Button
            size="sm"
            variant="ghost"
            className="h-7 px-2 text-xs text-destructive hover:bg-destructive/10 hover:text-destructive"
            onClick={onDelete}
          >
            <Trash2 /> 삭제
          </Button>
        </div>
      )}
    </div>
  )
}
