import { useEffect, useRef, useState, type ReactNode, type Ref } from 'react'
import { useNavigate } from 'react-router'
import {
  Alert,
  Button,
  Card,
  CardBody,
  Dialog,
  Heading,
  List,
  ListItem,
  Text,
  useConfirm,
} from '@develma/ui'
import {
  useAuthRequest,
  useConfirmation,
  useEnrollment,
  useSecurity,
  type AuthError,
  type SecurityOverview,
} from '@sillplate/auth/react'
import { authClient } from '@/auth/client'
import { ConfirmIdentity } from '@/auth/confirm-identity'
import { TotpForm } from '@/auth/enrollment'
import { AuthField, FormError, PASSWORD_HINT, passwordProblem } from '@/auth/fields'
import { RecoveryCodes } from '@/auth/recovery-codes'
import { FormDialog } from '@/components/form-dialog'
import { Loading, LoadError } from '@/components/load-state'
import { toast } from '@/lib/toast'

const day = (iso: string) => new Date(iso).toLocaleDateString('ko-KR')

/** 「설정」의 로그인, 2단계 인증, 패스키. 본인의 것만 다룬다. */
export function SecurityCards() {
  const navigate = useNavigate()
  const { overview, error, reload } = useSecurity({ client: authClient })
  useEffect(() => {
    if (error?.kind === 'unauthenticated') void navigate('/login', { replace: true })
  }, [error, navigate])
  if (overview) return <Cards overview={overview} reload={reload} />
  return error ? <LoadError message={error.message} onRetry={() => void reload()} /> : <Loading />
}

function Cards({ overview, reload }: { overview: SecurityOverview; reload: () => Promise<void> }) {
  const navigate = useNavigate()
  const confirm = useConfirm()
  const factors = useRef<HTMLHeadingElement>(null)
  const passkeyHeading = useRef<HTMLHeadingElement>(null)
  const signedOut = () => void navigate('/login', { replace: true })
  const confirmation = useConfirmation({ client: authClient })
  const { client } = confirmation
  const enrollment = useEnrollment({
    methods: overview.addable,
    client,
    onExpired: signedOut,
    onDone: () => {
      enrollment.back()
      void reload()
    },
  })
  const [changing, setChanging] = useState(false)
  const [codes, setCodes] = useState<string[]>()
  const removeTotp = useAuthRequest(client.removeTotp, () => void reload())
  const removePasskey = useAuthRequest(client.removePasskey, () => void reload())
  const newCodes = useAuthRequest(client.newRecoveryCodes, (made) => {
    setCodes(made)
    void reload()
  })
  const { totp, passkeys, enabled, required, recoveryCodesLeft, addable } = overview
  const addsPasskey = addable.includes('passkey') && authClient.supportsPasskeys()
  const ways = passkeys.length + (totp ? 1 : 0)
  const keepsLast = required && ways <= 1
  const requests = [removeTotp, removePasskey, newCodes]
  const busy = [...requests, enrollment].some((r) => r.busy)
  const problem = [
    ...requests.map((r) => r.error),
    enrollment.step === 'choose' ? enrollment.error : null,
  ].find((e): e is AuthError => e !== null && e.kind !== 'confirmation_required')
  const dropping = !enabled
    ? '다른 기기에서는 로그아웃됩니다.'
    : ways > 1
      ? '2단계 인증은 남은 수단으로 계속됩니다. 다른 기기에서는 로그아웃됩니다.'
      : '이제 비밀번호만으로 로그인할 수 있습니다. 복구 코드도 삭제되고, 다른 기기에서는 로그아웃됩니다.'
  const small = (
    label: string,
    onClick: () => void,
    more: { color?: 'danger'; name?: string } = {},
  ) => (
    <Button
      size="sm"
      color={more.color ?? 'neutral'}
      label={label}
      aria-label={more.name}
      disabled={busy}
      onClick={onClick}
    />
  )
  return (
    <>
      {problem && (
        <Alert color="danger" live="assertive">
          {problem.message}
        </Alert>
      )}
      <SettingsCard title="로그인">
        <ListItem
          title="비밀번호"
          action={small('변경', () => setChanging(true), { name: '비밀번호 변경' })}
        >
          변경하면 다른 기기에서는 로그아웃됩니다.
        </ListItem>
      </SettingsCard>
      <SettingsCard
        title="2단계 인증"
        headingRef={factors}
        note={
          keepsLast
            ? '이 서버는 2단계 인증이 필수입니다. 하나뿐인 수단은 삭제할 수 없습니다.'
            : undefined
        }
      >
        <ListItem
          title="인증 앱"
          action={
            <span className="inline-flex gap-2">
              {addable.includes('totp') &&
                small(totp ? '변경' : '등록', () => void enrollment.startTotp(), {
                  name: totp ? '인증 앱 변경' : '인증 앱 등록',
                })}
              {totp &&
                !keepsLast &&
                small(
                  '끄기',
                  () =>
                    void confirm({
                      tone: 'danger',
                      title: '인증 앱을 끌까요?',
                      description: dropping,
                      confirmLabel: '끄기',
                      fallbackFocusRef: factors,
                      onConfirm: () => void removeTotp.submit(),
                    }),
                  { color: 'danger', name: '인증 앱 끄기' },
                )}
            </span>
          }
        >
          {totp ? `${day(totp.createdAt)} 등록` : '로그인할 때 앱에 나온 6자리 코드를 입력합니다.'}
        </ListItem>
        {enabled && (
          <ListItem
            title="복구 코드"
            action={small(
              '새로 발급',
              () =>
                void confirm({
                  title: '복구 코드를 새로 발급할까요?',
                  description: '이전에 발급한 복구 코드는 모두 사용할 수 없게 됩니다.',
                  confirmLabel: '새로 발급',
                  onConfirm: () => void newCodes.submit(),
                }),
              { name: '복구 코드 새로 발급' },
            )}
          >
            {recoveryCodesLeft}개 남음
          </ListItem>
        )}
      </SettingsCard>
      {(passkeys.length > 0 || addsPasskey) && (
        <SettingsCard title="패스키" headingRef={passkeyHeading}>
          {passkeys.map((passkey) => (
            <ListItem
              key={passkey.id}
              title={passkey.name}
              action={
                !keepsLast &&
                small(
                  '삭제',
                  () =>
                    void confirm({
                      tone: 'danger',
                      title: `‘${passkey.name}’ 패스키를 삭제할까요?`,
                      description: dropping,
                      confirmLabel: '삭제',
                      fallbackFocusRef: passkeyHeading,
                      onConfirm: () => void removePasskey.submit(passkey.id),
                    }),
                  { color: 'danger', name: `${passkey.name} 패스키 삭제` },
                )
              }
            >
              {passkey.lastUsedAt
                ? `마지막 사용 ${day(passkey.lastUsedAt)}`
                : `${day(passkey.createdAt)} 등록`}
            </ListItem>
          ))}
          {addsPasskey && (
            <ListItem
              title={passkeys.length > 0 ? '다른 기기' : '이 기기'}
              action={small('패스키 추가', () => void enrollment.addPasskey())}
            >
              {passkeys.length > 0 ? undefined : '지문이나 얼굴, 화면 잠금으로 로그인합니다.'}
            </ListItem>
          )}
        </SettingsCard>
      )}
      {confirmation.asking ? (
        <ConfirmIdentity confirmation={confirmation} overview={overview} />
      ) : changing ? (
        <PasswordDialog onClose={() => setChanging(false)} onExpired={signedOut} />
      ) : codes || enrollment.step === 'recovery_codes' ? (
        <Dialog
          title="복구 코드"
          isOpen
          showCloseButton={false}
          isKeyboardDismissDisabled
          footer={
            <Button
              label="완료"
              onClick={() => (codes ? setCodes(undefined) : enrollment.finish())}
            />
          }
        >
          <RecoveryCodes codes={codes ?? enrollment.recoveryCodes} />
        </Dialog>
      ) : (
        enrollment.step === 'totp' && (
          <Dialog
            title="인증 앱 등록"
            isOpen
            onOpenChange={(open) => {
              if (!open) enrollment.back()
            }}
          >
            <TotpForm enrollment={enrollment} />
          </Dialog>
        )
      )}
    </>
  )
}

function SettingsCard({
  title,
  note,
  headingRef,
  children,
}: {
  title: string
  note?: string | undefined
  headingRef?: Ref<HTMLHeadingElement>
  children: ReactNode
}) {
  return (
    <Card>
      <CardBody>
        <section className="grid gap-4">
          <Heading ref={headingRef} level={2} size="title" tabIndex={-1}>
            {title}
          </Heading>
          <List divider wrap flush aria-label={title}>
            {children}
          </List>
          {note && (
            <Text as="p" color="muted">
              {note}
            </Text>
          )}
        </section>
      </CardBody>
    </Card>
  )
}

function PasswordDialog({ onClose, onExpired }: { onClose: () => void; onExpired: () => void }) {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const { busy, error, submit } = useAuthRequest(authClient.changePassword, () => {
    toast.success('비밀번호를 변경했습니다')
    onClose()
  })
  const wrong = error?.kind === 'invalid_credentials'
  const ofNext = error?.fields.newPassword
  useEffect(() => {
    if (error?.kind === 'unauthenticated') onExpired()
  }, [error, onExpired])
  const local = {
    current: current === '' ? '현재 비밀번호를 입력하세요' : undefined,
    next: passwordProblem(next),
    confirm: confirm === next ? undefined : '새 비밀번호가 일치하지 않습니다',
  }
  const shown = (field: keyof typeof local) => (submitted ? local[field] : undefined)
  return (
    <FormDialog
      title="비밀번호 변경"
      isOpen
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
      submitLabel="변경"
      isPending={busy}
      onSubmit={() => {
        setSubmitted(true)
        if (Object.values(local).some((p) => p !== undefined)) return
        void submit({ currentPassword: current, newPassword: next })
      }}
    >
      <AuthField
        label="현재 비밀번호"
        type="password"
        autoFocus
        autoComplete="current-password"
        value={current}
        onChange={(e) => setCurrent(e.target.value)}
        error={wrong ? '현재 비밀번호가 올바르지 않습니다' : shown('current')}
      />
      <AuthField
        label="새 비밀번호"
        type="password"
        hint={PASSWORD_HINT}
        autoComplete="new-password"
        value={next}
        onChange={(e) => setNext(e.target.value)}
        error={ofNext ?? shown('next')}
      />
      <AuthField
        label="새 비밀번호 확인"
        type="password"
        autoComplete="new-password"
        value={confirm}
        onChange={(e) => setConfirm(e.target.value)}
        error={shown('confirm')}
      />
      <FormError error={wrong || ofNext !== undefined ? undefined : error?.message} />
    </FormDialog>
  )
}
