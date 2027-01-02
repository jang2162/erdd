import type { ReactNode } from 'react'
import { useAuthConfig, type AuthPageConfig } from '@sillplate/auth/react'
import { AuthCard } from '@/components/auth-card'
import { Loading, LoadError } from '@/components/load-state'
import { authClient } from './client'

/** 비밀값을 받는 화면은 서버의 설정을 받은 뒤에 칸을 그린다. 공개 주소가 https 인데 http 로 열렸으면 그 전에 옮긴다. */
export function AuthGate({
  title,
  children,
}: {
  title: string
  children: (config: AuthPageConfig) => ReactNode
}) {
  const page = useAuthConfig({ client: authClient })
  if (page.status === 'ready') return children(page.config)
  return (
    <AuthCard title={title}>
      {page.status === 'loading' ? (
        <Loading className="text-center" />
      ) : (
        <LoadError message={page.error.message} onRetry={page.retry} />
      )}
    </AuthCard>
  )
}
