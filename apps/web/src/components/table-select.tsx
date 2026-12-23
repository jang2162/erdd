import { useEffect, useRef, type ComponentProps } from 'react'
import { NativeSelect } from '@develma/ui'

/**
 * `Table` 의 칸 안에 두는 선택 상자. 그냥 `NativeSelect` 를 넣으면 표가 화살표 키를 먼저 가로채, 값을 고르는 대신
 * 포커스가 옆 행으로 간다. ↑/↓ 만 지킨다 — ←/→ 는 옆 칸의 단추로 가는 하나뿐인 길이다.
 *
 * TODO(develma-ui): `Table` 이 칸 안의 입력에 ↑/↓ 를 넘기면 지운다. 0.8.0 에는 그 길이 없다.
 */
export function TableSelect(props: Omit<ComponentProps<typeof NativeSelect>, 'ref'>) {
  const ref = useRef<HTMLSelectElement>(null)
  useEffect(() => {
    // 표는 React 의 캡처 단계에서 키를 받는다. 그보다 앞선 window 에서 멈춰야 하고, 멈춰도 브라우저의 기본 동작
    // (값 고르기)은 그대로 일어난다.
    const keepArrows = (e: KeyboardEvent) => {
      if (e.target !== ref.current) return
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') e.stopPropagation()
    }
    window.addEventListener('keydown', keepArrows, true)
    return () => window.removeEventListener('keydown', keepArrows, true)
  }, [])
  return <NativeSelect ref={ref} {...props} />
}
