import { useState, type FormEvent } from 'react'
import { Button, CopyField, Field, List, ListItem, SystemIcon, Text } from '@develma/ui'
import {
  useEnrollment,
  type AuthError,
  type EnrollmentState,
  type FactorMethod,
  type SessionUser,
} from '@sillplate/auth/react'
import { AuthCard } from '@/components/auth-card'
import { authClient } from './client'
import { CODE_MISSING, CodeField, FormError, isShortCode } from './fields'
import { QrCode } from './qr-code'
import { RecoveryCodes } from './recovery-codes'

const WAYS: { method: FactorMethod; name: string; hint: string }[] = [
  { method: 'passkey', name: '패스키', hint: '지문, 얼굴, PIN으로 로그인합니다.' },
  { method: 'totp', name: '인증 앱', hint: '로그인할 때 6자리 코드를 입력합니다.' },
]

/** 2단계 인증이 필수인 서버에서 등록해야 로그인되는 사람의 화면. 복구 코드를 다 볼 때까지 여기 있는다. */
export function EnrollPage({
  methods,
  onDone,
  onExpired,
  onLeave,
}: {
  methods: readonly FactorMethod[]
  onDone: (user: SessionUser) => void
  onExpired: (error: AuthError) => void
  onLeave?: () => void
}) {
  const enrollment = useEnrollment({ methods, client: authClient, onDone, onExpired })
  if (enrollment.step === 'recovery_codes')
    return (
      <AuthCard title="복구 코드">
        <RecoveryCodes codes={enrollment.recoveryCodes} />
        <Button label="완료" onClick={enrollment.finish} />
      </AuthCard>
    )
  if (enrollment.step === 'totp')
    return (
      <AuthCard title="인증 앱 등록">
        <TotpForm enrollment={enrollment} />
      </AuthCard>
    )
  const start = { passkey: () => enrollment.addPasskey(), totp: () => enrollment.startTotp() }
  return (
    <AuthCard
      title="2단계 인증 등록"
      description="이 서버는 2단계 인증을 등록해야 로그인할 수 있습니다."
    >
      <div className="rounded-ui border border-ui-border p-1">
        <List divider wrap aria-label="2단계 인증 등록">
          {WAYS.filter(({ method }) => enrollment.methods.includes(method)).map(
            ({ method, name, hint }) => (
              <ListItem
                key={method}
                title={name}
                action={<SystemIcon name="chevronRight" />}
                isDisabled={enrollment.busy}
                onClick={() => void start[method]()}
              >
                {hint}
              </ListItem>
            ),
          )}
        </List>
      </div>
      <FormError error={enrollment.error?.message} />
      {onLeave && (
        <Button
          color="neutral"
          buttonStyle="plain"
          label="다른 계정으로 로그인"
          onClick={onLeave}
        />
      )}
    </AuthCard>
  )
}

const grouped = (secret: string) => secret.replace(/(.{4})(?=.)/g, '$1 ')

/** 인증 앱에 넣고, 앱에 나온 코드로 확인한다. 「설정」의 창에서도 쓴다. */
export function TotpForm({ enrollment }: { enrollment: EnrollmentState }) {
  const { totp, busy, error } = enrollment
  const [code, setCode] = useState('')
  const [missing, setMissing] = useState(false)
  const wrong = error?.kind === 'second_factor_invalid' ? error.message : undefined
  function submit(e: FormEvent) {
    e.preventDefault()
    const short = isShortCode(code)
    setMissing(short)
    if (!short) void enrollment.submitCode(code)
  }
  return (
    <form noValidate onSubmit={submit} className="grid gap-4">
      <Text as="p" color="muted">
        인증 앱으로 QR 코드를 스캔하세요.
      </Text>
      <QrCode text={totp?.uri ?? ''} label="인증 앱에 등록하는 QR 코드" />
      <Field label="직접 입력할 키">
        <CopyField value={grouped(totp?.secret ?? '')} className="font-mono" />
      </Field>
      <CodeField
        label="앱에 표시된 코드"
        autoFocus
        value={code}
        onChange={setCode}
        error={missing ? CODE_MISSING : wrong}
      />
      <FormError error={wrong === undefined ? error?.message : undefined} />
      <Button type="submit" label="등록" loading={busy} />
      <Button color="neutral" buttonStyle="plain" label="이전" onClick={enrollment.back} />
    </form>
  )
}
