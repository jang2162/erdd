import { Handle, Position } from '@xyflow/react'
import type { Column, Table, Warning } from '@erdd/core'
import { cn } from '@/lib/utils'
import type { ViewMode } from './store.js'
import { WarningBadge } from './warning-badge.js'
import type { PeerMark } from './peer-marks.js'
import { AnchorHandles } from './anchor-handles.js'
import type { Anchor } from './anchors.js'
import { ColumnLabel, ColumnMark } from './column-marks.js'

export type TableNodeData = {
  table: Table
  columns: Column[]
  viewMode: ViewMode
  selected: boolean
  tableWarnings?: Warning[]
  columnWarnings?: Record<string, Warning[]>
  peers?: PeerMark[]
  selectedColumnIds?: readonly string[]
  onColumnClick?: (columnId: string, mode: 'replace' | 'toggle' | 'range') => void
  /** 이 테이블에서 관계선이 붙는 지점들. 단일은 컬럼 행에, 복합은 합성 행에 렌더된다. */
  anchors?: Anchor[]
  /** 이 테이블 컬럼 중 관계의 자식 쪽(외래 키)인 것. `buildNodes` 가 `foreignKeyColumnIds` 로 채운다. */
  fkColumnIds?: readonly string[]
  /** 소속 그룹의 색. 미분류면 null — 헤더 위 띠를 그리지 않는다. */
  groupColor?: string | null
}

function name(logical: string, physical: string, mode: ViewMode) {
  if (mode === 'logical') return logical
  if (mode === 'physical') return physical
  return null // mixed는 둘 다 표시
}

export function TableNode({
  data,
  isConnectable,
}: {
  data: TableNodeData
  /**
   * React Flow가 store의 `nodesConnectable`(및 노드별 `connectable` 오버라이드)로부터 계산해
   * 커스텀 노드에 주입하는 값. 캔버스를 통해 렌더될 때는 항상 전달되지만, 이 컴포넌트를 직접
   * 렌더하는 테스트 등에서는 생략될 수 있어 optional로 둔다 — 생략 시 `<Handle>` 자체의
   * 기본값(true, 연결 가능)을 그대로 따른다.
   */
  isConnectable?: boolean
}) {
  const {
    table,
    columns,
    viewMode,
    selected,
    tableWarnings = [],
    columnWarnings = {},
    peers = [],
    selectedColumnIds = [],
    onColumnClick,
    anchors = [],
    fkColumnIds = [],
    groupColor = null,
  } = data
  const peerColorHex = peers[0]?.color
  const sorted = [...columns].sort((a, b) => a.order - b.order)
  const mixed = viewMode === 'mixed'
  const fk = new Set(fkColumnIds)
  // 구분선은 PK 묶음 아래 한 줄만 — 마지막 PK 행에 붙인다.
  const lastPkId = sorted.filter((c) => c.isPk).at(-1)?.id
  // 단일 앵커는 그 컬럼 행에, 복합 앵커는 맨 아래 합성 행에 붙는다.
  const anchorByColumn = new Map(
    anchors.filter((a) => a.columnIds.length === 1).map((a) => [a.columnIds[0]!, a]),
  )
  const composites = anchors.filter((a) => a.columnIds.length > 1)
  const columnById = new Map(columns.map((c) => [c.id, c]))
  /** 합성 행 라벨. 혼합 모드는 물리명만 쓴다 — 둘 다 넣으면 노드가 과하게 넓어진다. */
  const compositeLabel = (a: Anchor) =>
    `(${a.columnIds
      .map((id) => {
        const c = columnById.get(id)
        if (c === undefined) return id
        return viewMode === 'logical' ? c.logicalName : c.physicalName
      })
      .join(', ')})`

  return (
    <div
      className={cn(
        'min-w-48 overflow-hidden rounded-lg border border-ui-border bg-ui-card shadow-sm',
        selected && 'ring-2 ring-ui-accent-text',
      )}
      // 로컬 선택(ring)과 구분되도록 peer는 바깥쪽 외곽선을 쓴다.
      style={
        peerColorHex ? { outline: `2px solid ${peerColorHex}`, outlineOffset: '2px' } : undefined
      }
    >
      <Handle
        id="l"
        type="source"
        position={Position.Left}
        isConnectable={isConnectable}
        className="!h-3 !w-3 !border !border-ui-control !bg-ui-bg"
      />
      <Handle
        id="r"
        type="source"
        position={Position.Right}
        isConnectable={isConnectable}
        className="!h-3 !w-3 !border !border-ui-control !bg-ui-bg"
      />
      {peers.length > 0 && (
        <div className="flex flex-wrap gap-1 px-2 py-0.5" style={{ background: peerColorHex }}>
          {peers.map((p) => (
            <span key={p.userId} className="text-[11px] font-semibold text-ui-on-accent">
              {p.name}
            </span>
          ))}
        </div>
      )}
      {/* ⚠️ 높이(4px)는 core estimateTableSizes 의 GROUP_BAND_H 와 맞물린다. */}
      {groupColor !== null && (
        <div
          data-testid="group-band"
          aria-hidden
          className="h-1"
          style={{ background: groupColor }}
        />
      )}
      {mixed ? (
        <div className="grid border-b border-ui-border bg-ui-sunken/60 px-3 py-2">
          <div className="flex items-center justify-between gap-2">
            <span className="flex-1 font-mono text-sm font-bold">{table.physicalName}</span>
            <WarningBadge warnings={tableWarnings} className="shrink-0" />
          </div>
          <span className="text-[11px] leading-4 text-ui-muted">{table.logicalName}</span>
        </div>
      ) : (
        <div className="flex items-center justify-between gap-2 border-b border-ui-border bg-ui-sunken/60 px-3 py-2">
          <span className={cn('flex-1 text-sm font-bold', viewMode === 'physical' && 'font-mono')}>
            {name(table.logicalName, table.physicalName, viewMode)}
          </span>
          <WarningBadge warnings={tableWarnings} className="shrink-0" />
        </div>
      )}
      <ul>
        {sorted.map((c) => {
          const cWarnings = columnWarnings[c.id] ?? []
          return (
            <li
              key={c.id}
              role="button"
              tabIndex={0}
              aria-selected={selectedColumnIds.includes(c.id)}
              className={cn(
                'relative flex items-center gap-2 px-3 py-1.5 text-xs',
                c.id === lastPkId && 'border-b border-ui-border',
                cWarnings.length > 0 && 'bg-ui-warn-soft',
                selectedColumnIds.includes(c.id) && 'bg-ui-accent-soft',
                onColumnClick && 'cursor-pointer',
              )}
              onClick={(e) => {
                if (!onColumnClick) return
                e.stopPropagation() // React Flow의 onNodeClick이 테이블 선택으로 덮어쓰는 것을 막는다
                const mode = e.shiftKey ? 'range' : e.metaKey || e.ctrlKey ? 'toggle' : 'replace'
                onColumnClick(c.id, mode)
              }}
            >
              {anchorByColumn.has(c.id) && (
                <AnchorHandles anchorKey={anchorByColumn.get(c.id)!.key} />
              )}
              <ColumnMark column={c} isFk={fk.has(c.id)} warnings={cWarnings} />
              <ColumnLabel
                column={c}
                viewMode={viewMode}
                className={cn(c.isPk && 'font-semibold')}
              />
              <span className="shrink-0 font-mono text-ui-muted">{c.type}</span>
              {/* NN 이 아닌 행도 같은 폭을 비워 둔다 — 타입 열이 줄 맞춤된다. 칩 높이는 줄(16px)을 넘지 않는다. */}
              <span
                aria-hidden={c.nullable || undefined}
                className={cn(
                  'shrink-0 rounded border border-ui-control px-1 font-mono text-[11px] leading-[14px] text-ui-muted',
                  c.nullable && 'invisible',
                )}
              >
                NN
              </span>
            </li>
          )
        })}
        {sorted.length === 0 && <li className="px-3 py-1.5 text-xs text-ui-muted">컬럼 없음</li>}
        {composites.map((a) => (
          <li key={a.key} className="relative bg-ui-sunken/40 px-3 py-1.5 text-xs font-medium">
            <AnchorHandles anchorKey={a.key} />
            <span className={cn(viewMode !== 'logical' && 'font-mono')}>{compositeLabel(a)}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
