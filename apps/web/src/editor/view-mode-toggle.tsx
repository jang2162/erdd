import { Segment, SegmentedControl } from '@develma/ui'
import { useEditorStore, type ViewMode } from './store.js'

const MODES: { value: ViewMode; label: string }[] = [
  { value: 'logical', label: '논리명' },
  { value: 'physical', label: '물리명' },
  { value: 'mixed', label: '혼합' },
]

/** 표시 모드 — 테이블 이름을 무엇으로 보일지. */
export function ViewModeToggle() {
  const viewMode = useEditorStore((s) => s.viewMode)
  const setViewMode = useEditorStore((s) => s.setViewMode)
  return (
    <SegmentedControl
      aria-label="표시 모드"
      value={viewMode}
      onChange={(value) => setViewMode(value as ViewMode)}
    >
      {MODES.map((m) => (
        <Segment key={m.value} value={m.value}>
          {m.label}
        </Segment>
      ))}
    </SegmentedControl>
  )
}
