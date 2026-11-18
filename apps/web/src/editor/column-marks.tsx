import { AlertTriangle, KeyRound, Link } from 'lucide-react'
import type { Column, ProjectModel, Warning } from '@erdd/core'
import { cn } from '@/lib/utils'
import { formatCount } from '@/lib/format'
import type { ViewMode } from './store.js'

/**
 * 외래 키 컬럼 = 관계의 **자식 쪽**(참조하는 쪽) 매핑 컬럼. 부모 쪽 컬럼은 참조되는 쪽이라 넣지 않는다.
 *
 * 매핑이 자식 테이블 밖의 컬럼을 가리키는 깨진 모델은 건너뛴다(`anchors.ts` 의 소속 검사와 같은 이유 —
 * 엉뚱한 테이블의 행에 표시가 붙는다).
 */
export function foreignKeyColumnIds(model: ProjectModel): Set<string> {
  const out = new Set<string>()
  for (const r of Object.values(model.relationships)) {
    for (const m of r.columnMappings) {
      if (model.columns[m.childColumnId]?.tableId === r.childTableId) out.add(m.childColumnId)
    }
  }
  return out
}

/**
 * 컬럼 행 맨 앞 칸(16px)의 표시. 한 칸에 하나만 그린다 — 경고 > PK > FK 순이다.
 * 경고가 앞서는 것은 고칠 일이 있다는 신호가 가장 급해서다. PK 는 이름 굵기로도 드러난다(호출자).
 * 노드(`table-node.tsx`)와 편집 패널의 압축 행이 같은 규칙을 쓴다.
 */
export function ColumnMark({
  column,
  isFk,
  warnings,
}: {
  column: Column
  isFk: boolean
  warnings: readonly Warning[]
}) {
  let mark = null
  if (warnings.length > 0) {
    const text = warnings.map((w) => w.message).join('\n')
    mark = (
      <span title={text} aria-label={`컬럼 경고 ${formatCount(warnings.length)}건: ${text}`}>
        <AlertTriangle className="size-[13px] text-warning" />
      </span>
    )
  } else if (column.isPk) {
    mark = <KeyRound className="size-[13px] text-key-strong" aria-label="기본 키" />
  } else if (isFk) {
    mark = <Link className="size-[13px] text-primary" aria-label="외래 키" />
  }
  return <span className="flex w-4 shrink-0 items-center justify-center">{mark}</span>
}

/** 컬럼 이름 칸. 보기 방식에 따라 논리명·물리명(mono)·혼합(물리명 mono + 논리명 muted)이다. */
export function ColumnLabel({
  column: c,
  viewMode,
  className,
}: {
  column: Column
  viewMode: ViewMode
  className?: string
}) {
  if (viewMode === 'mixed') {
    return (
      <span className={cn('min-w-0 flex-1 truncate', className)}>
        <span className="font-mono">{c.physicalName}</span>{' '}
        <span className="font-normal text-muted-foreground">{c.logicalName}</span>
      </span>
    )
  }
  return (
    <span
      className={cn('min-w-0 flex-1 truncate', viewMode === 'physical' && 'font-mono', className)}
    >
      {viewMode === 'logical' ? c.logicalName : c.physicalName}
    </span>
  )
}
