import { useState } from 'react'
import { useNavigate } from 'react-router'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Alert, Button, Field, PasswordInput, TextInput } from '@develma/ui'
import { useTRPC } from '@/lib/trpc'
import { AuthCard } from '@/components/auth-card'

export function LoginPage() {
  const trpc = useTRPC()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const login = useMutation(
    trpc.auth.login.mutationOptions({
      onSuccess: async () => {
        await queryClient.clear()
        navigate('/', { replace: true })
      },
    }),
  )
  // 틀린 입력은 입력 칸 아래에, 그 밖의 실패(끊김·시도 횟수 초과)는 상자에 보인다.
  const rejected = login.error?.data?.code === 'UNAUTHORIZED'

  return (
    <AuthCard title="로그인" description="계정이 없으면 관리자에게 요청하세요.">
      <form
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          login.mutate({ email, password })
        }}
      >
        <Field label="이메일">
          <TextInput
            type="email"
            required
            autoComplete="username"
            className="font-mono"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </Field>
        <Field
          label="비밀번호"
          isInvalid={rejected}
          errorMessage={rejected && <span role="alert">{login.error?.message}</span>}
        >
          <PasswordInput
            required
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </Field>
        {login.error && !rejected && (
          <Alert color="danger" live="assertive">
            {login.error.message}
          </Alert>
        )}
        <Button type="submit" label="로그인" loading={login.isPending} disabledMode="aria" />
      </form>
    </AuthCard>
  )
}
