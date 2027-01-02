import { useId, useState, type FormEvent } from 'react'
import { Button, Dialog, Text } from '@develma/ui'
import type { ConfirmationState, SecurityOverview } from '@sillplate/auth/react'
import { authClient } from './client'
import { AuthField, CodeField, FormError, RecoveryCodeField } from './fields'

type Way = 'password' | 'totp' | 'recovery' | 'passkey'
const SWITCH: Record<Way, string> = {
  password: '비밀번호 사용',
  totp: '인증 앱의 코드 사용',
  recovery: '복구 코드 사용',
  passkey: '패스키 사용',
}
function waysOf(overview: SecurityOverview): Way[] {
  const passkey: Way[] =
    overview.passkeys.length > 0 && authClient.supportsPasskeys() ? ['passkey'] : []
  if (!overview.enabled) return ['password', ...passkey]
  return [
    ...(overview.totp ? (['totp'] as const) : []),
    ...passkey,
    ...(overview.recoveryCodesLeft > 0 ? (['recovery'] as const) : []),
  ]
}

/** 보안 설정을 바꾸기 전의 본인 확인. 확인한 지 10분이 지났을 때만 나오고, 확인하면 하던 일이 이어진다. */
export function ConfirmIdentity({
  confirmation,
  overview,
}: {
  confirmation: ConfirmationState
  overview: SecurityOverview
}) {
  const ways = waysOf(overview)
  const [way, setWay] = useState<Way | undefined>(ways[0])
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [recoveryCode, setRecoveryCode] = useState('')
  const formId = useId()
  const { busy, error, cancel } = confirmation
  const wrongPassword = error?.kind === 'invalid_credentials'
  const wrongCode = error?.kind === 'second_factor_invalid' ? error.message : undefined
  function submit(e: FormEvent) {
    e.preventDefault()
    if (way === 'passkey') return void confirmation.submitPasskey()
    void confirmation.submit({
      password,
      ...(way === 'totp' ? { code } : way === 'recovery' ? { recoveryCode } : {}),
    })
  }
  return (
    <Dialog
      title="본인 확인"
      isOpen
      onOpenChange={(open) => {
        if (!open) cancel()
      }}
      footer={
        <>
          <Button color="neutral" label="취소" disabled={busy} onClick={cancel} />
          {way && (
            <Button
              type="submit"
              form={formId}
              label={way === 'passkey' ? '패스키로 확인' : '확인'}
              loading={busy}
            />
          )}
        </>
      }
    >
      <form id={formId} noValidate onSubmit={submit} className="grid gap-4">
        {way === undefined && (
          <Text as="p">
            이 브라우저에서는 패스키로 확인할 수 없습니다. 다른 브라우저에서 보안 설정을 변경하세요.
          </Text>
        )}
        {way === 'passkey' && (
          <Text as="p" color="muted">
            지문, 얼굴, PIN으로 확인합니다.
          </Text>
        )}
        {way !== undefined && way !== 'passkey' && (
          <AuthField
            label="비밀번호"
            type="password"
            autoFocus
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            error={wrongPassword ? '비밀번호가 올바르지 않습니다' : undefined}
          />
        )}
        {way === 'totp' && (
          <CodeField label="인증 앱의 코드" value={code} onChange={setCode} error={wrongCode} />
        )}
        {way === 'recovery' && (
          <RecoveryCodeField value={recoveryCode} onChange={setRecoveryCode} error={wrongCode} />
        )}
        <FormError error={wrongPassword || wrongCode !== undefined ? undefined : error?.message} />
        <div className="flex flex-wrap gap-1 empty:hidden">
          {ways
            .filter((w) => w !== way)
            .map((w) => (
              <Button
                key={w}
                size="sm"
                color="neutral"
                buttonStyle="plain"
                label={SWITCH[w]}
                onClick={() => setWay(w)}
              />
            ))}
        </div>
      </form>
    </Dialog>
  )
}
