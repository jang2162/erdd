import { Maximize, Minus, Plus } from 'lucide-react'
import { useReactFlow, useStore } from '@xyflow/react'
import { Button, IconButton } from '@develma/ui'
import { icon } from '@/components/icon'

/**
 * 하단 바의 줌 컨트롤. React Flow 기본 `<Controls>`를 대신한다 — 전체 폭 하단 바를 깔면 캔버스
 * 좌하단의 기본 컨트롤이 그 위에 겹쳐 "두 겹 툴바"가 되기 때문이다.
 *
 * 뷰 조작이지 편집이 아니므로 읽기 전용에서도 그대로 동작한다.
 */
export function ZoomControls() {
  const { zoomIn, zoomOut, zoomTo, fitView } = useReactFlow()
  const zoom = useStore((s) => s.transform[2])

  return (
    <div className="flex items-center gap-0.5">
      <IconButton label="축소" icon={icon(Minus)} onClick={() => void zoomOut()} />
      <Button
        color="neutral"
        buttonStyle="plain"
        sizing="compact"
        className="w-14 tabular-nums"
        aria-label="배율 100%로"
        label={`${Math.round(zoom * 100)}%`}
        onClick={() => void zoomTo(1)}
      />
      <IconButton label="확대" icon={icon(Plus)} onClick={() => void zoomIn()} />
      <IconButton label="화면에 맞춤" icon={icon(Maximize)} onClick={() => void fitView()} />
    </div>
  )
}
