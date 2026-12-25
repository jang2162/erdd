import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import {
  Button,
  Card,
  CardBody,
  Field,
  Heading,
  PageHeader,
  PasswordInput,
  Text,
} from '@develma/ui'
import { toast } from '@/lib/toast'
import { useTRPC } from '@/lib/trpc'
import { AccessTokensCard } from './settings-tokens.js'

export function SettingsPage() {
  const trpc = useTRPC()
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [mismatch, setMismatch] = useState(false)
  const change = useMutation(
    trpc.auth.changePassword.mutationOptions({
      onSuccess: () => {
        toast.success('비밀번호를 변경했습니다')
        setCurrentPassword('')
        setNewPassword('')
        setConfirm('')
      },
      onError: (err) => toast.error(err.message),
    }),
  )

  return (
    <div className="mx-auto grid w-full max-w-md gap-6">
      <PageHeader size="md" title="설정" />
      <Card>
        <CardBody>
          <section className="grid gap-4">
            <div>
              <Heading level={2} size="title">
                비밀번호 변경
              </Heading>
              <Text as="p" color="muted">
                변경하면 다른 기기에서 로그아웃됩니다.
              </Text>
            </div>
            <form
              className="grid gap-4"
              onSubmit={(e) => {
                e.preventDefault()
                if (newPassword !== confirm) {
                  setMismatch(true)
                  return
                }
                setMismatch(false)
                change.mutate({ currentPassword, newPassword })
              }}
            >
              <Field label="현재 비밀번호">
                <PasswordInput
                  required
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                />
              </Field>
              <Field label="새 비밀번호" description="8자 이상">
                <PasswordInput
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                />
              </Field>
              <Field
                label="새 비밀번호 확인"
                isInvalid={mismatch}
                errorMessage={mismatch && <span role="alert">새 비밀번호가 일치하지 않습니다</span>}
              >
                <PasswordInput
                  required
                  autoComplete="new-password"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                />
              </Field>
              <Button
                type="submit"
                label="비밀번호 변경"
                loading={change.isPending}
                disabledMode="aria"
              />
            </form>
          </section>
        </CardBody>
      </Card>
      <AccessTokensCard />
    </div>
  )
}
