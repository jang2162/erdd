import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { useMutation } from '@tanstack/react-query'
import { Button, Field, PasswordInput } from '@develma/ui'
import { useTRPC } from '@/lib/trpc'
import { TRANSIENT_FAILURE_MESSAGE, terminalLinkFailure } from '@/lib/link-error'
import { AuthCard } from '@/components/auth-card'
import { LinkFailure } from '@/components/link-failure'
import { Loading, LoadError } from '@/components/load-state'

/**
 * 비밀번호 재설정 화면. **비보호 라우트다** — 비밀번호를 잊어 로그인하지 못하는 사람이
 * 여는 화면이므로 로그인을 요구하면 이 경로 자체가 성립하지 않는다.
 *
 * 열자마자 링크가 살아 있는지 묻는다 — 비밀번호를 다 적은 뒤에야 만료를 알게 하지 않는다.
 * **종료성 오류로 죽은 것이 확인됐을 때만** 폼을 지운다. 묻는 것이 실패했을 뿐이면 폼을 그대로 보인다.
 * 권위 있는 판정은 제출이 한다.
 */
export function ResetPasswordPage() {
  const trpc = useTRPC()
  const navigate = useNavigate()
  const { token = '' } = useParams()
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [mismatch, setMismatch] = useState(false)
  // 아직 묻는 중이면 undefined. 살아 있으면 null, 실패했으면 그 오류다.
  const [peekError, setPeekError] = useState<unknown>(undefined)

  // mutateAsync 의 프로미스로 받고 ref 로 한 번만 부르는 까닭은 invite-accept.tsx 와 같다
  // (auth-links.md 「`peek` 의 결과는 mutation 객체가 아니라 로컬 상태로 받는다」).
  const { mutateAsync: peek } = useMutation(trpc.auth.peekReset.mutationOptions())
  const asked = useRef(false)
  useEffect(() => {
    if (asked.current) return
    asked.current = true
    peek({ token }).then(() => setPeekError(null), setPeekError)
  }, [peek, token])

  const reset = useMutation(
    trpc.auth.resetPassword.mutationOptions({
      // 성공 시 서버가 이 사용자의 세션을 전부 지운다. 자동 로그인하지 않고 로그인 화면으로
      // 보낸다. replace라 뒤로 가기가 이미 소비된 재설정 URL로 돌아가지 않는다.
      onSuccess: () => navigate('/login', { replace: true }),
    }),
  )

  // 폼을 지우는 판정은 "오류가 있는가"가 아니라 **"다시 제출해도 결과가 같은가"**다. 그 판정은
  // 서버가 명시한 표식으로만 한다 — 네트워크가 끊겼거나 5xx를 받은 것뿐이면, **또는 입력 검증이
  // 걸린 것뿐이면** 토큰은 아직 살아 있다. 여기서 폼을 지우면 살아 있는 링크가 죽은 것으로
  // 보이고, 사용자는 헛되이 새 링크를 요청한다.
  const failure = terminalLinkFailure(peekError) ?? terminalLinkFailure(reset.error)

  return (
    <AuthCard
      title="비밀번호 재설정"
      description={failure === null ? '변경하면 다른 기기에서 로그아웃됩니다.' : undefined}
    >
      {failure !== null ? (
        <LinkFailure failure={failure} />
      ) : peekError === undefined ? (
        <Loading className="text-center" />
      ) : (
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            if (password !== confirm) {
              setMismatch(true)
              return
            }
            setMismatch(false)
            reset.mutate({ token, newPassword: password })
          }}
        >
          <Field label="새 비밀번호" description="8자 이상">
            <PasswordInput
              required
              minLength={8}
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Field>
          <Field
            label="새 비밀번호 확인"
            isInvalid={mismatch}
            errorMessage={mismatch && <span role="alert">비밀번호가 일치하지 않습니다</span>}
          >
            <PasswordInput
              required
              autoComplete="new-password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
            />
          </Field>
          {/* 비종료성 오류. 재시도 수단은 아래 제출 버튼 그대로다 — 입력을 잃지 않는다. */}
          {reset.error && <LoadError message={TRANSIENT_FAILURE_MESSAGE} />}
          <Button
            type="submit"
            label="비밀번호 변경"
            loading={reset.isPending}
            disabledMode="aria"
          />
        </form>
      )}
    </AuthCard>
  )
}
