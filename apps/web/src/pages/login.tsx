import { useState, type FormEvent } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { Alert, Button } from '@develma/ui'
import { useSignIn, type AuthError, type AuthPageConfig } from '@sillplate/auth/react'
import { AuthCard } from '@/components/auth-card'
import { AuthGate } from '@/auth/auth-gate'
import { authClient } from '@/auth/client'
import { EnrollPage } from '@/auth/enrollment'
import { AuthField, FormError, OrDivider } from '@/auth/fields'
import { RecoveryCodes } from '@/auth/recovery-codes'
import { SecondStep } from '@/auth/second-step'

const TITLE = '로그인'
/** 가입이나 재설정을 마치고 왔을 때 미리 채울 계정과 알릴 글. */
type Notice = { login?: string; text?: string }

export function LoginPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const enter = () => {
    queryClient.clear()
    void navigate('/', { replace: true })
  }
  const signIn = useSignIn({ client: authClient, onDone: enter })
  const { step, startOver } = signIn
  return (
    <AuthGate title={TITLE}>
      {(config) => {
        if (config.setup?.required) return <Navigate to="/setup" replace />
        if (step === 'enroll')
          return (
            <EnrollPage
              methods={signIn.enrollable}
              onDone={enter}
              onExpired={startOver}
              onLeave={() => startOver()}
            />
          )
        if (step === 'recovery_codes')
          return (
            <AuthCard title="복구 코드">
              <RecoveryCodes codes={signIn.recoveryCodes} />
              <Button label="완료" onClick={signIn.finish} />
            </AuthCard>
          )
        if (step !== 'password') return <SecondStep signIn={signIn} />
        return (
          <PasswordStep
            config={config}
            busy={signIn.busy}
            error={signIn.error}
            onSubmit={(input) => void signIn.submitPassword(input)}
            onPasskey={() => void signIn.signInWithPasskey()}
          />
        )
      }}
    </AuthGate>
  )
}

function PasswordStep({
  config,
  busy,
  error,
  onSubmit,
  onPasskey,
}: {
  config: AuthPageConfig
  busy: boolean
  error: AuthError | null
  onSubmit: (input: { login: string; password: string }) => void
  onPasskey: () => void
}) {
  const notice = (useLocation().state ?? {}) as Notice
  const [login, setLogin] = useState(notice.login ?? '')
  const [password, setPassword] = useState('')
  const rejected = error?.kind === 'invalid_credentials'
  function submit(e: FormEvent) {
    e.preventDefault()
    onSubmit({ login: login.trim(), password })
  }
  return (
    <AuthCard title={TITLE} description="계정이 없으면 관리자에게 요청하세요.">
      {notice.text !== undefined && !error && (
        <Alert color="success" live="polite">
          {notice.text}
        </Alert>
      )}
      <form className="grid gap-4" onSubmit={submit}>
        <AuthField
          label="이메일 또는 사용자 이름"
          required
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          className="font-mono"
          value={login}
          onChange={(e) => setLogin(e.target.value)}
        />
        <AuthField
          label="비밀번호"
          type="password"
          hint="잊었으면 관리자에게 재설정 링크를 요청하세요."
          required
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={rejected ? error.message : undefined}
        />
        <FormError error={rejected ? undefined : error?.message} />
        <Button type="submit" label="로그인" loading={busy} disabledMode="aria" />
      </form>
      {config.methods.includes('passkey') && authClient.supportsPasskeys() && (
        <>
          <OrDivider />
          <Button color="neutral" label="패스키로 로그인" disabled={busy} onClick={onPasskey} />
        </>
      )}
    </AuthCard>
  )
}
