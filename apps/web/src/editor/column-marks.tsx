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
 * 컬럼 행 맨 앞 칸(16px)의 표시. 한 칸에 아이콘 하나만 그린다 — PK > 경고 > FK 순이다.
 *
 * - PK 가 경고보다 앞선다. 사전에 없는 단어 경고(`unknown-word`)는 PK 에도 흔해서, 경고가 앞서면
 *   실제 프로젝트에서 키 아이콘이 거의 다 사라진다. PK 행의 경고는 행 배경(호출자)과 이 칸의
 *   `title`·「컬럼 경고 N건」 이름으로 전한다.
 * - 경고가 FK 보다 앞선다 — 고칠 일이 있다는 신호가 더 급하다. FK 는 관계선이 붙는 자리로도 보인다.
 *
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
  let icon = null
  if (column.isPk) {
    icon = <KeyRound className="size-[13px] text-key-strong" aria-label="기본 키" />
  } else if (warnings.length > 0) {
    icon = <AlertTriangle className="size-[13px] text-warning" />
  } else if (isFk) {
    icon = <Link className="size-[13px] text-primary-ink" aria-label="외래 키" />
  }
  if (warnings.length > 0) {
    const text = warnings.map((w) => w.message).join('\n')
    icon = (
      <span title={text} aria-label={`컬럼 경고 ${formatCount(warnings.length)}건: ${text}`}>
        {icon}
      </span>
    )
  }
  return <span className="flex w-4 shrink-0 items-center justify-center">{icon}</span>
}

/**
 * 압축 행·노드가 보이는 이름을 글자로. 혼합 보기는 「물리명 논리명」 이다(`ColumnLabel` 과 같은 규칙).
 * 행마다 구분되는 접근 이름(예: 더보기 버튼)에 쓴다.
 */
export function columnDisplayName(c: Column, viewMode: ViewMode): string {
  if (viewMode === 'mixed') return `${c.physicalName} ${c.logicalName}`.trim()
  return viewMode === 'logical' ? c.logicalName : c.physicalName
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
