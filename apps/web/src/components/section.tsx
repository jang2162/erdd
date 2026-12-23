import { useRef, type ReactNode, type RefObject } from 'react'
import { Heading, Text } from '@develma/ui'

/**
 * 화면의 한 구역 — 제목, 설명, 오른쪽의 할 일.
 *
 * 목록에서 지운 항목의 단추로 연 확인 창은 닫힌 뒤 돌아갈 자리가 없다. `useSectionHeading` 이 준 `ref` 를
 * 여기와 확인 창의 `fallbackFocusRef` 에 함께 주면 포커스가 body 대신 구역 제목으로 간다.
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
  headingRef?: SectionHeadingRef
  children: ReactNode
}) {
  return (
    <section ref={headingRef?.section} className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Heading level={2} size="title" tabIndex={-1}>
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

export type SectionHeadingRef = RefObject<HTMLElement | null> & {
  section: RefObject<HTMLElement | null>
}

/** `Heading` 이 `ref` 를 받지 않아(@develma/ui 0.8.0) 구역에서 찾는다. 읽을 때 찾는다. */
export function useSectionHeading(): SectionHeadingRef {
  const section = useRef<HTMLElement>(null)
  return useRef({
    section,
    get current() {
      return section.current?.querySelector<HTMLElement>('h2') ?? null
    },
  }).current
}
