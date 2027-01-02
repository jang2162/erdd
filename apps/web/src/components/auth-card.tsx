import type { ReactNode } from 'react'
import { Card, CardBody, Heading, Text } from '@develma/ui'
import { BrandWordmark } from '@/components/brand-mark'

/** 로그인하지 않은 사람이 보는 화면(첫 설정·로그인·초대 수락·비밀번호 재설정)의 틀. */
export function AuthCard({
  title,
  description,
  children,
}: {
  title: string
  description?: string
  children: ReactNode
}) {
  return (
    <div className="bg-dotgrid flex min-h-dvh items-center justify-center p-4">
      <Card className="w-full max-w-sm">
        <CardBody className="grid gap-5 p-6">
          <div className="grid justify-items-center gap-1 text-center">
            <BrandWordmark className="mb-2" />
            <Heading level={1} size="title">
              {title}
            </Heading>
            {description !== undefined && (
              <Text as="p" color="muted">
                {description}
              </Text>
            )}
          </div>
          {children}
        </CardBody>
      </Card>
    </div>
  )
}
