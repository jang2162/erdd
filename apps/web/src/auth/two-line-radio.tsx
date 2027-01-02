import type { ReactNode } from 'react'
import { Radio, Text } from '@develma/ui'

/**
 * 설명이 딸린 선택지. 동그라미를 첫 줄에 맞춘다.
 *
 * TODO(develma-ui): `Radio` 가 두 줄짜리 글에서 동그라미를 첫 줄에 두면 이 파일을 지우고 `Radio` 를 바로 쓴다.
 * 0.14.0 까지는 가운데에 둔다. 글의 한 줄은 20px, 동그라미는 16px 라 2px 내린다.
 */
export function TwoLineRadio({
  value,
  description,
  children,
}: {
  value: string
  description: string
  children: ReactNode
}) {
  return (
    <Radio value={value} className="items-start py-1 [&>span:has(+span)]:mt-0.5">
      <span className="grid gap-0.5">
        {children}
        <Text color="muted">{description}</Text>
      </span>
    </Radio>
  )
}
