import { useEffect, useState, type FormEvent } from 'react'
import { Navigate, useNavigate } from 'react-router'
import { Alert, Button, CopyField, Field, Heading, Radio, RadioGroup } from '@develma/ui'
import { useQueryClient } from '@tanstack/react-query'
import {
  useEnrollment,
  useSetup,
  type AuthPageConfig,
  type SignInPolicy,
} from '@sillplate/auth/react'
import { AuthCard } from '@/components/auth-card'
import { Loading } from '@/components/load-state'
import { AuthGate } from '@/auth/auth-gate'
import { authClient } from '@/auth/client'
import { EnrollPage } from '@/auth/enrollment'
import {
  AuthField,
  CONFIRM_MISMATCH,
  FormError,
  PASSWORD_HINT,
  passwordProblem,
} from '@/auth/fields'
import { TwoLineRadio } from '@/auth/two-line-radio'

const TITLE = '초기 설정'
const SHOW_LOG = 'docker compose logs app'
const NEW_KEY = 'docker compose exec app erdd-server setup key'

/** `/setup#<키>` — 새 서버의 첫 설정. 키는 서버의 로그에만 나온다. 마치면 다시 열리지 않는다. */
export function SetupPage() {
  return (
    <AuthGate title={TITLE}>
      {(config) =>
        config.setup?.required ? <Steps config={config} /> : <Navigate to="/login" replace />
      }
    </AuthGate>
  )
}

function Steps({ config }: { config: AuthPageConfig }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const offersPasskey = config.secondFactors.includes('passkey') && authClient.supportsPasskeys()
  const [offered, setOffered] = useState(false)
  const enter = () => {
    queryClient.clear()
    void navigate('/', { replace: true })
  }
  const setup = useSetup({
    config,
    client: authClient,
    onDone: () => (offersPasskey ? setOffered(true) : enter()),
    onAlreadyDone: () => void navigate('/login', { replace: true }),
  })
  const { step, rejectedKey, error, busy } = setup
  const policies = config.setup?.required ? config.setup.signInPolicies : []
  const [key, setKey] = useState('')
  const [name, setName] = useState('')
  const [policy, setPolicy] = useState<SignInPolicy>(policies[0] ?? 'password')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [submitted, setSubmitted] = useState(false)
  useEffect(() => {
    if (rejectedKey) setKey(rejectedKey)
  }, [rejectedKey])

  if (offered) return <PasskeyOffer onDone={enter} />
  if (step === 'enroll')
    return (
      <EnrollPage
        methods={setup.methods}
        onDone={enter}
        onExpired={({ message }) =>
          void navigate('/login', {
            replace: true,
            state: { login: username.trim(), text: message },
          })
        }
      />
    )
  if (step === 'checking')
    return (
      <AuthCard title={TITLE}>
        <Loading className="text-center">설정 키를 확인하는 중…</Loading>
      </AuthCard>
    )
  if (step === 'expired')
    return (
      <AuthCard title={TITLE}>
        <Alert color="warn" live="polite" title="설정 키가 만료되었습니다">
          서버에서 아래 명령을 실행하고 새 링크를 여세요. 키는 24시간 동안 사용할 수 있습니다.
        </Alert>
        <CopyField aria-label="명령" value={NEW_KEY} rows={2} className="font-mono" />
      </AuthCard>
    )
  if (step === 'key') {
    const wrong = error?.kind === 'setup_key_invalid' ? error.message : undefined
    return (
      <AuthCard title={TITLE}>
        <form
          noValidate
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            setSubmitted(key.trim() === '')
            if (key.trim() !== '') void setup.submitKey(key)
          }}
        >
          <AuthField
            label="설정 키"
            hint="서버 로그에 있습니다."
            placeholder="XXXXX-XXXXX-XXXXX-XXXXX"
            className="font-mono"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            autoFocus
            value={key}
            onChange={(e) => setKey(e.target.value)}
            error={wrong ?? (submitted && key.trim() === '' ? '설정 키를 입력하세요' : undefined)}
          />
          <CopyField aria-label="명령" value={SHOW_LOG} size="sm" />
          <FormError error={wrong === undefined ? error?.message : undefined} />
          <Button type="submit" label="다음" loading={busy} />
        </form>
      </AuthCard>
    )
  }

  const fields = error?.fields ?? {}
  const local = {
    name: name.trim() === '' ? '조직 이름을 입력하세요' : undefined,
    password: passwordProblem(password),
    confirm: confirm === password ? undefined : CONFIRM_MISMATCH,
  }
  const shown = (field: keyof typeof local) => (submitted ? local[field] : undefined)
  function submit(e: FormEvent) {
    e.preventDefault()
    setSubmitted(true)
    if (Object.values(local).some((problem) => problem !== undefined)) return
    void setup.submit({ organizationName: name, signInPolicy: policy, username, password })
  }
  return (
    <AuthCard title={TITLE}>
      <form noValidate onSubmit={submit} className="grid gap-4">
        <AuthField
          label="조직 이름"
          hint="이 이름으로 팀 조직을 만듭니다."
          autoComplete="organization"
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          error={fields.organizationName ?? shown('name')}
        />
        {policies.length > 1 && (
          <Field label="로그인 방식">
            <RadioGroup value={policy} onChange={(value) => setPolicy(value as SignInPolicy)}>
              <Radio value="password">비밀번호</Radio>
              <TwoLineRadio
                value="password_and_second_factor"
                description="모든 사용자가 인증 앱이나 패스키를 등록해야 합니다."
              >
                비밀번호와 2단계 인증
              </TwoLineRadio>
            </RadioGroup>
          </Field>
        )}
        <Heading level={2} size="title">
          서비스 관리자 계정
        </Heading>
        <AuthField
          label="사용자 이름"
          hint="영문 소문자와 숫자로 3~32자"
          className="font-mono"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          error={fields.username}
        />
        <AuthField
          label="비밀번호"
          type="password"
          hint={PASSWORD_HINT}
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={fields.password ?? shown('password')}
        />
        <AuthField
          label="비밀번호 확인"
          type="password"
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          error={shown('confirm')}
        />
        <FormError error={Object.keys(fields).length === 0 ? error?.message : undefined} />
        <Button type="submit" label="설정 완료" loading={busy} disabledMode="aria" />
      </form>
    </AuthCard>
  )
}

function PasskeyOffer({ onDone }: { onDone: () => void }) {
  const enrollment = useEnrollment({
    methods: ['passkey'],
    client: authClient,
    onDone,
    onExpired: onDone,
  })
  return (
    <AuthCard
      title="패스키 등록"
      description="다음부터 비밀번호 대신 지문, 얼굴, PIN으로 로그인합니다."
    >
      <FormError error={enrollment.error?.message} />
      <Button
        label="패스키 등록"
        loading={enrollment.busy}
        onClick={() => void enrollment.addPasskey()}
      />
      <Button color="neutral" buttonStyle="plain" label="나중에" onClick={onDone} />
    </AuthCard>
  )
}
