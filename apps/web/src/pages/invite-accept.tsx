import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { useMutation } from '@tanstack/react-query'
import { Button, Field, PasswordInput, TextInput } from '@develma/ui'
import { useTRPC } from '@/lib/trpc'
import { PASSWORD_HINT } from '@/auth/fields'
import { ROLE_LABEL } from '@/lib/labels'
import { TRANSIENT_FAILURE_MESSAGE, terminalLinkFailure } from '@/lib/link-error'
import { AuthCard } from '@/components/auth-card'
import { LinkFailure } from '@/components/link-failure'
import { Loading, LoadError } from '@/components/load-state'

/**
 * 초대 수락 화면. **비보호 라우트다** — 아직 계정이 없는 사람이 여는 화면이므로 로그인을
 * 요구하면 이 경로 자체가 성립하지 않는다.
 */
export function InviteAcceptPage() {
  const trpc = useTRPC()
  const navigate = useNavigate()
  const { token = '' } = useParams()
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [mismatch, setMismatch] = useState(false)
  const [invitation, setInvitation] = useState<{
    email: string
    orgName: string | null
    orgRole: 'admin' | 'member' | null
    secondFactor: boolean
  } | null>(null)
  const [peekError, setPeekError] = useState<unknown>(null)
  // 재시도 카운터. peek은 마운트 1회로 묶여 있어(아래 ref) 이 값을 올리는 것 말고는 다시 부를
  // 길이 없다 — 비종료성 실패에 재시도 수단이 없으면 화면이 영구히 멈춘다.
  const [peekAttempt, setPeekAttempt] = useState(0)

  const peek = useMutation(trpc.invitation.peek.mutationOptions())
  const accept = useMutation(
    trpc.invitation.accept.mutationOptions({
      // 자동 로그인하지 않는다 — 세션을 만드는 길은 로그인 화면 하나다.
      // replace라 뒤로 가기가 이미 소비된 초대 URL로 돌아가지 않는다.
      onSuccess: ({ email }) =>
        navigate('/login', {
          replace: true,
          state: { login: email, text: '계정을 만들었습니다. 로그인하세요.' },
        }),
    }),
  )

  // peek은 query가 아니라 mutation이다(auth-links.md 「`peek` 도 mutation(POST)이다」) — query면 토큰이 GET URL의 쿼리스트링에
  // 실려 역방향 프록시·접근 로그에 평문으로 남는다. 그래서 마운트 시 이 이펙트가 대신 부른다.
  //
  // 결과를 mutation이 아니라 **로컬 상태로 받는 것이 의도다.** MutationObserver는
  // onUnsubscribe에서 실행 중인 mutation에서 자신을 떼어내는데 다시 붙이는 onSubscribe가
  // 없다(query-core 5.101.4). StrictMode는 마운트 이펙트를 "실행→정리→재실행"으로 두 번
  // 돌리므로 그 사이 구독이 한 번 끊기고, 이 시점에 떠 있던 요청의 응답은 관찰자에게 영영
  // 도달하지 않는다 — 화면이 "불러오는 중…"에 멈춘다. mutateAsync가 돌려주는 프로미스는
  // 구독과 무관하게 실행 자체에 매여 있어 그 구멍을 타지 않는다.
  // ref는 별개 방어다 — 없으면 이펙트 2회 호출로 POST가 두 번 나간다. 시도 번호를 담는 것이
  // 의도다: 재시도로 카운터가 올라간 때만 다시 부르고, StrictMode의 재실행은 걸러 낸다.
  const askedFor = useRef(-1)
  const peekAsync = peek.mutateAsync
  useEffect(() => {
    if (askedFor.current === peekAttempt) return
    askedFor.current = peekAttempt
    peekAsync({ token })
      .then((inv) => {
        setInvitation(inv)
        setPeekError(null)
      })
      .catch(setPeekError)
  }, [peekAsync, token, peekAttempt])

  // 폼을 지우는 판정은 "오류가 있는가"가 아니라 **"다시 제출해도 결과가 같은가"**다(auth-links.md 「링크 화면의 오류 판정」).
  // 그 판정은 서버가 명시한 표식으로만 한다 — 네트워크 단절·5xx·입력 검증 실패로 폼을 지우면
  // 살아 있는 토큰이 죽은 것으로 보이고 입력한 이름까지 사라진다. 최악은 accept가 서버에서
  // 커밋된 뒤 응답만 유실되는 경우다 — 계정은 만들어졌는데 화면이 "링크가 죽었다"고 말한다.
  const failure = terminalLinkFailure(peekError) ?? terminalLinkFailure(accept.error)
  // 비밀번호의 규칙에 걸린 것이다. 「잠시 후 다시」 로 뭉개면 무엇을 고칠지 알 수 없다.
  // 코드로는 가르지 못한다. 입력의 모양이 틀린 것도 `BAD_REQUEST` 다.
  const refused =
    accept.error?.data?.problem?.reason === 'password_rejected' ? accept.error.message : undefined
  // 죽지 않은 peek 실패. 토큰은 아직 살아 있으므로 안내가 아니라 재시도를 준다.
  const peekStalled = failure === null && peekError !== null

  return (
    <AuthCard title="초대 수락">
      {failure !== null ? (
        <LinkFailure failure={failure} />
      ) : peekStalled ? (
        <LoadError
          message={TRANSIENT_FAILURE_MESSAGE}
          onRetry={() => {
            setPeekError(null)
            setPeekAttempt((n) => n + 1)
          }}
        />
      ) : !invitation ? (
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
            accept.mutate({ token, name, password })
          }}
        >
          <div className="grid gap-1 rounded-ui bg-ui-sunken p-3">
            <p className="font-mono wrap-anywhere">{invitation.email}</p>
            {invitation.orgName !== null && (
              <p className="text-ui-muted">
                조직 <span className="font-medium text-ui-fg">{invitation.orgName}</span> · 역할{' '}
                <span className="font-medium text-ui-fg">
                  {ROLE_LABEL[invitation.orgRole ?? 'member']}
                </span>
              </p>
            )}
          </div>
          {/*
            브라우저 비밀번호 관리자는 새 비밀번호를 어느 계정에 묶을지 폼의 username 필드로
            판단한다. 없으면 다음 로그인에서 자동완성이 나오지 않는다. 이메일은 바로 위에
            이미 보이므로 이 입력은 숨긴다.
          */}
          <input type="email" autoComplete="username" value={invitation.email} readOnly hidden />
          <Field label="이름">
            <TextInput
              required
              autoComplete="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
          <Field
            label="비밀번호"
            description={PASSWORD_HINT}
            isInvalid={refused !== undefined}
            errorMessage={refused !== undefined && <span role="alert">{refused}</span>}
          >
            <PasswordInput
              required
              minLength={12}
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Field>
          <Field
            label="비밀번호 확인"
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
          {/* 비종료성 오류. 재시도 수단은 아래 제출 버튼 그대로다 — 입력한 이름을 잃지 않는다. */}
          {accept.error && refused === undefined && (
            <LoadError message={TRANSIENT_FAILURE_MESSAGE} />
          )}
          {invitation.secondFactor && (
            <p className="text-ui-muted">
              로그인할 때 2단계 인증을 등록합니다. 인증 앱이나 패스키를 사용할 기기를 준비하세요.
            </p>
          )}
          <Button
            type="submit"
            label="계정 만들기"
            loading={accept.isPending}
            disabledMode="aria"
          />
        </form>
      )}
    </AuthCard>
  )
}
