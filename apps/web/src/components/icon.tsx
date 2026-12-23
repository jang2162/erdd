import type { ComponentType, SVGProps } from 'react'
import { Icon } from '@develma/ui'

/** lucide 그림을 `@develma/ui` 부품의 아이콘 자리에 넣는다. 크기는 부품이 정한다. */
export function icon(Glyph: ComponentType<SVGProps<SVGSVGElement>>) {
  return (
    <Icon>
      <Glyph />
    </Icon>
  )
}
