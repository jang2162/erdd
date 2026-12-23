import type { ReactNode } from 'react'
import { Alert, Button, Spinner, Text } from '@develma/ui'

/** 불러오는 중. 글이 함께 보이므로 스피너는 장식이다. */
export function Loading({
  children = '불러오는 중…',
  className,
}: {
  children?: ReactNode
  className?: string
}) {
  return (
    <div role="status" className={className}>
      <Text color="muted" className="inline-flex items-center gap-2">
        <Spinner decorative size="control" />
        {children}
      </Text>
    </div>
  )
}

/** 화면이나 구역을 못 불러옴 — 까닭과 「다시 시도」. */
export function LoadError({
  message,
  onRetry,
  className,
}: {
  message: ReactNode
  onRetry?: () => void
  className?: string
}) {
  return (
    <Alert
      color="danger"
      live="assertive"
      className={className}
      action={
        onRetry && <Button size="sm" color="neutral" label="다시 시도" onClick={() => onRetry()} />
      }
    >
      {message}
    </Alert>
  )
}
