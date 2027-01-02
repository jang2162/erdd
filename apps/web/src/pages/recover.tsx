import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router'
import { Alert, Button, Text } from '@develma/ui'
import { useRecovery } from '@sillplate/auth/react'
import { AuthCard } from '@/components/auth-card'
import { Loading, LoadError } from '@/components/load-state'
import { AuthGate } from '@/auth/auth-gate'
import { authClient } from '@/auth/client'
import {
  AuthField,
  CONFIRM_MISMATCH,
  FormError,
  PASSWORD_HINT,
  passwordProblem,
} from '@/auth/fields'

const TITLE = '비밀번호 재설정'

/** `/recover#<키>` — 관리자가 화면에서 만들었거나 `admin reset-link` 가 낸 링크. 마쳐도 로그인시키지 않는다. */
export function RecoverPage() {
  return <AuthGate title={TITLE}>{() => <RecoverForm />}</AuthGate>
}

/** 없어진 `/reset/<토큰>`. 배포하기 전에 만든 링크(24시간)가 여기로 온다. */
export function OldResetPage() {
  return <DeadLink />
}

const DeadLink = () => (
  <AuthCard title={TITLE}>
    <Alert color="danger" live="assertive">
      만료되었거나 이미 사용한 링크입니다
    </Alert>
    <Text as="p" color="muted">
      관리자에게 새 링크를 요청하세요.
    </Text>
  </AuthCard>
)

function RecoverForm() {
  const navigate = useNavigate()
  const recovery = useRecovery({
    client: authClient,
    onDone: (username) =>
      void navigate('/login', {
        replace: true,
        state: { login: username, text: '비밀번호를 변경했습니다. 새 비밀번호로 로그인하세요.' },
      }),
  })
  const { step, error, busy } = recovery
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [submitted, setSubmitted] = useState(false)
  if (step === 'checking')
    return (
      <AuthCard title={TITLE}>
        <Loading className="text-center">링크를 확인하는 중…</Loading>
      </AuthCard>
    )
  if (step === 'key') {
    if (error && error.kind !== 'recovery_key_invalid')
      return (
        <AuthCard title={TITLE}>
          <LoadError
            message={error.message}
            onRetry={() => void recovery.submitKey(recovery.rejectedKey)}
          />
        </AuthCard>
      )
    return <DeadLink />
  }
  const tooShort = passwordProblem(password)
  const mismatch = confirm === password ? undefined : CONFIRM_MISMATCH
  function submit(e: FormEvent) {
    e.preventDefault()
    setSubmitted(true)
    if (tooShort === undefined && mismatch === undefined) void recovery.submit(password)
  }
  return (
    <AuthCard title={TITLE} description={`${recovery.username} 계정의 새 비밀번호를 입력하세요.`}>
      <form noValidate onSubmit={submit} className="grid gap-4">
        <input type="text" autoComplete="username" value={recovery.username} readOnly hidden />
        {recovery.resetsSecondFactor && (
          <Alert color="warn" live="polite">
            비밀번호를 변경하면 인증 앱, 복구 코드, 패스키가 모두 삭제됩니다.
          </Alert>
        )}
        <AuthField
          label="새 비밀번호"
          type="password"
          hint={PASSWORD_HINT}
          autoFocus
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={error?.fields.password ?? (submitted ? tooShort : undefined)}
        />
        <AuthField
          label="새 비밀번호 확인"
          type="password"
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          error={submitted ? mismatch : undefined}
        />
        <Text as="p" color="muted">
          변경하면 로그인된 모든 기기에서 로그아웃됩니다.
        </Text>
        <FormError error={error?.fields.password === undefined ? error?.message : undefined} />
        <Button type="submit" label="비밀번호 변경" loading={busy} disabledMode="aria" />
      </form>
    </AuthCard>
  )
}
