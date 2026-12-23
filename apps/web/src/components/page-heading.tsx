import type { ReactNode } from 'react'
import { Heading, Text } from '@develma/ui'

/** 화면 맨 위 — 제목, 설명, 오른쪽의 할 일. 좁으면 할 일이 아래로 내려간다. */
export function PageHeading({
  title,
  description,
  action,
}: {
  title: ReactNode
  description?: ReactNode
  action?: ReactNode
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0 flex-1 basis-64">
        <Heading level={1} size="md">
          {title}
        </Heading>
        {description !== undefined && (
          <Text as="p" color="muted">
            {description}
          </Text>
        )}
      </div>
      {action}
    </div>
  )
}
