import { AlertTriangle } from 'lucide-react'
import type { Warning } from '@erdd/core'
import { cn } from '@/lib/utils'
import { formatCount } from '@/lib/format'

/**
 * 경고 건수 알약. 색은 `warning` 토큰이다 — `key`(PK 골드)를 쓰면 금색 아이콘만 보고 「키인가,
 * 문제인가」를 모양으로 가려야 한다.
 *
 * ⚠️ 높이는 20px(줄 18 + 테두리)를 넘기지 않는다 — 테이블 노드 헤더의 한 줄(`text-sm`, 20px) 안에
 * 들어가야 core `estimateTableSizes` 의 헤더 높이가 맞는다. 폭은 `HEADER_BADGE_W` 가 잡는다.
 */
export function WarningBadge({ warnings, className }: { warnings: Warning[]; className?: string }) {
  if (warnings.length === 0) return null
  const title = warnings.map((w) => w.message).join('\n')
  return (
    <span
      title={title}
      aria-label={`경고 ${formatCount(warnings.length)}건: ${title}`}
      className={cn(
        'inline-flex items-center gap-0.5 rounded-full border border-ui-warn-text/40 bg-ui-warn-soft px-1.5 text-[11px] leading-[18px] font-semibold text-ui-warn-text tabular-nums',
        className,
      )}
    >
      <AlertTriangle className="size-3" />
      {formatCount(warnings.length)}
    </span>
  )
}
