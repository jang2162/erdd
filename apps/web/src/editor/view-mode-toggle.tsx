import { useEditorStore, type ViewMode } from './store.js'
import { cn } from '@/lib/utils'

const MODES: { value: ViewMode; label: string }[] = [
  { value: 'logical', label: '논리명' },
  { value: 'physical', label: '물리명' },
  { value: 'mixed', label: '혼합' },
]

/**
 * 표시 모드 세그먼트. 활성 칸은 흰 바탕 + 그림자 + 강조색(`primary-ink`) 굵은 글자다 — `secondary` 를 깔면 흰 카드
 * 위에서 대비가 1.14:1 이라 지금 값이 안 읽힌다. 현재 값은 `aria-pressed` 로도 알린다.
 */
export function ViewModeToggle() {
  const viewMode = useEditorStore((s) => s.viewMode)
  const setViewMode = useEditorStore((s) => s.setViewMode)
  return (
    <div role="group" aria-label="표시 모드" className="flex rounded-md bg-secondary p-0.5">
      {MODES.map((m) => {
        const on = viewMode === m.value
        return (
          <button
            key={m.value}
            type="button"
            aria-pressed={on}
            className={cn(
              'inline-flex h-7 items-center rounded-sm px-2.5 text-xs font-medium text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring',
              on &&
                'bg-card font-semibold text-primary-ink shadow-sm ring-1 ring-border hover:text-primary-ink',
            )}
            onClick={() => setViewMode(m.value)}
          >
            {m.label}
          </button>
        )
      })}
    </div>
  )
}
