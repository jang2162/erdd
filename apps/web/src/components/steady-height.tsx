import { useLayoutEffect, useRef, type ReactNode } from 'react'

/**
 * 찾는 동안(`filtering`) 안의 것이 줄어도 높이를 지킨다. 창 안의 목록이 줄면 창도 줄어, 누르려던 자리가 바깥이 되어
 * 창이 닫힌다.
 */
export function SteadyHeight({
  filtering,
  className,
  children,
}: {
  filtering: boolean
  className?: string
  children: ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  const full = useRef(0)
  useLayoutEffect(() => {
    if (!filtering && ref.current) full.current = ref.current.offsetHeight
  })
  return (
    <div
      ref={ref}
      className={className}
      style={filtering && full.current > 0 ? { minHeight: full.current } : undefined}
    >
      {children}
    </div>
  )
}
