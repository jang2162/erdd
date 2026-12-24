import type { ReactNode, Ref } from 'react'
import { Heading, Text } from '@develma/ui'

/**
 * 화면의 한 구역 — 제목, 설명, 오른쪽의 할 일.
 *
 * 목록에서 지운 항목의 단추로 연 확인 창은 닫힌 뒤 돌아갈 자리가 없다. 같은 `ref` 를 여기와
 * 확인 창의 `fallbackFocusRef` 에 함께 주면 포커스가 body 대신 구역 제목으로 간다.
 */
export function Section({
  title,
  description,
  action,
  headingRef,
  children,
}: {
  title: string
  description?: ReactNode
  action?: ReactNode
  headingRef?: Ref<HTMLHeadingElement>
  children: ReactNode
}) {
  return (
    <section className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Heading ref={headingRef} level={2} size="title" tabIndex={-1}>
          {title}
        </Heading>
        {action}
      </div>
      {description !== undefined && (
        <Text as="p" color="muted">
          {description}
        </Text>
      )}
      {children}
    </section>
  )
}
