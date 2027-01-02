import { useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Badge,
  Button,
  Cell,
  Checkbox,
  Column,
  Dialog,
  EmptyState,
  Field,
  NativeSelect,
  Row,
  Table,
  TableBody,
  TableHeader,
  Text,
  TextInput,
  PageHeader,
} from '@develma/ui'
import { toast } from '@/lib/toast'
import { useTRPC } from '@/lib/trpc'
import { FormDialog } from '@/components/form-dialog'
import { InvitationTable } from '@/components/invitation-table'
import { Loading, LoadError } from '@/components/load-state'
import { inviteUrl, OneTimeLink } from '@/components/one-time-link'
import { ResourceLibraryManager } from '@/components/resource-library-manager'
import { Section } from '@/components/section'

/**
 * 계정을 만들지 않고 **초대 링크만** 만든다. 비밀번호 입력란이 없는 것이 이 화면의 성질이다
 * — 이름도 비밀번호도 수락자가 초대 화면에서 정한다.
 */
function InviteAccountDialog() {
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<'admin' | 'user'>('user')
  // 발급 결과는 다이얼로그를 닫을 때까지 남긴다 — 평문 토큰은 이 응답에서만 나오므로
  // 성공하자마자 닫으면 관리자가 링크를 잃는다. **수신자 이메일도 함께 들고 있는다** — 링크는
  // 그 이메일에 묶여 있고(수락하면 이 주소로 계정이 생긴다) 발급 성공 시 입력은 비워지므로,
  // 여기서 담지 않으면 화면에 "누구에게 줄 링크인지"가 남지 않는다.
  const [issued, setIssued] = useState<{
    token: string
    email: string
    expiresAt: Date | string
  } | null>(null)
  const invite = useMutation(
    trpc.admin.users.invite.mutationOptions({
      onSuccess: async (data, variables) => {
        setIssued({ token: data.token, email: variables.email, expiresAt: data.expiresAt })
        setEmail('')
        setRole('user')
        await queryClient.invalidateQueries({ queryKey: trpc.admin.invitations.list.queryKey() })
      },
      onError: (err) => toast.error(err.message),
    }),
  )

  const close = (next: boolean) => {
    setOpen(next)
    if (!next) setIssued(null)
  }

  return (
    <>
      <Button label="계정 초대" onClick={() => setOpen(true)} />
      {/* 발급하면 창을 바꾸지 않고 내용만 링크로 바꾼다 — 폼 대화상자와 하단 단추가 달라 둘로 나눠 그린다. */}
      {issued === null ? (
        <FormDialog
          title="계정 초대"
          description="이름과 비밀번호는 링크를 받은 사람이 정합니다."
          isOpen={open}
          onOpenChange={close}
          submitLabel="초대 링크 만들기"
          isPending={invite.isPending}
          onSubmit={() => invite.mutate({ email, role })}
        >
          <Field label="이메일">
            <TextInput
              autoFocus
              type="email"
              required
              className="font-mono"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </Field>
          <Field label="역할">
            <NativeSelect
              value={role}
              onChange={(e) => setRole(e.target.value as 'admin' | 'user')}
            >
              <option value="user">일반</option>
              <option value="admin">서비스 관리자</option>
            </NativeSelect>
          </Field>
        </FormDialog>
      ) : (
        <Dialog
          title="계정 초대"
          isOpen={open}
          onOpenChange={close}
          isDismissable
          footer={<Button color="neutral" label="닫기" onClick={() => close(false)} />}
        >
          <OneTimeLink
            url={inviteUrl(issued.token)}
            recipient={issued.email}
            expiresAt={issued.expiresAt}
          />
        </Dialog>
      )}
    </>
  )
}

/**
 * 재설정 **링크만** 발급한다. 이 발급으로 비밀번호가 바뀌지 않고 세션도 죽지 않는다 —
 * 사용자가 링크를 열어 새 비밀번호를 정해야 바뀐다. 화면이 "재설정했다"고
 * 말하면 거짓이고, 관리자는 링크 전달을 그만둔다.
 */
function ResetLinkDialog({
  userId,
  email,
  secondFactor,
}: {
  userId: string
  email: string
  secondFactor: boolean
}) {
  const trpc = useTRPC()
  const [open, setOpen] = useState(false)
  // 재설정 링크는 24시간짜리다 — 초대(7일)보다 훨씬 짧고 목록 화면도 없어서, 이 상자가
  // 기한을 말하지 않으면 관리자가 확인할 자리가 어디에도 없다. 그래서 만료도 함께 들고 있는다.
  const [issued, setIssued] = useState<{ url: string; expiresAt: Date | string } | null>(null)
  const [resetSecondFactor, setResetSecondFactor] = useState(false)
  const resetLink = useMutation(
    trpc.admin.users.resetLink.mutationOptions({
      onSuccess: (data) => setIssued({ url: data.url, expiresAt: data.expiresAt }),
      onError: (err) => toast.error(err.message),
    }),
  )
  const close = (next: boolean) => {
    setOpen(next)
    if (!next) {
      setIssued(null)
      setResetSecondFactor(false)
    }
  }
  return (
    <>
      <Button
        color="neutral"
        size="sm"
        label="비밀번호 재설정 링크"
        onClick={() => setOpen(true)}
      />
      <Dialog
        title="비밀번호 재설정 링크"
        isOpen={open}
        onOpenChange={close}
        isDismissable
        footer={
          issued !== null ? (
            <Button color="neutral" label="닫기" onClick={() => close(false)} />
          ) : (
            <>
              <Button color="neutral" label="취소" onClick={() => close(false)} />
              <Button
                label="링크 만들기"
                loading={resetLink.isPending}
                onClick={() => resetLink.mutate({ userId, resetSecondFactor })}
              />
            </>
          )
        }
      >
        <div className="grid gap-3">
          <p className="font-mono wrap-anywhere">{email}</p>
          {issued !== null ? (
            <>
              <OneTimeLink url={issued.url} expiresAt={issued.expiresAt} />
              <Text as="p" color="muted">
                사용자에게 링크를 전달하세요. 새 비밀번호를 정할 때까지 기존 비밀번호를 쓸 수
                있습니다.
              </Text>
            </>
          ) : (
            <>
              <Text as="p" color="muted">
                링크를 받은 사용자가 새 비밀번호를 정할 때까지 기존 비밀번호와 로그인은 유지됩니다.
              </Text>
              {secondFactor && (
                <div className="grid gap-1">
                  <Checkbox isSelected={resetSecondFactor} onChange={setResetSecondFactor}>
                    2단계 인증도 초기화
                  </Checkbox>
                  <Text as="p" color="muted" className="pl-6">
                    기기와 복구 코드를 모두 잃은 사용자에게만 사용하세요.
                  </Text>
                </div>
              )}
            </>
          )}
        </div>
      </Dialog>
    </>
  )
}

/**
 * 관리자 초대 목록 — `orgId`가 null인 초대만이다. 조직 초대(`invitation.listForOrg`)와는
 * 다른 묶음이고 권한 축도 다르다(auth-links.md 「초대 취소·조회 경로가 둘인 것은 …」). 여기서 만든 초대를 취소할 자리가 이 화면뿐이다.
 */
function InvitationsSection() {
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  const heading = useRef<HTMLHeadingElement>(null)
  const listOptions = trpc.admin.invitations.list.queryOptions()
  const list = useQuery(listOptions)
  const revoke = useMutation(
    trpc.admin.invitations.revoke.mutationOptions({
      onSuccess: async () => {
        await queryClient.invalidateQueries({ queryKey: listOptions.queryKey })
      },
    }),
  )

  return (
    <Section title="초대" headingRef={heading}>
      {list.isError && (
        <LoadError message={list.error.message} onRetry={() => void list.refetch()} />
      )}
      <InvitationTable
        rows={list.data ?? []}
        isPending={list.isPending}
        isError={list.isError}
        renderRole={(inv) => (inv.userRole === 'admin' ? '서비스 관리자' : '일반')}
        headingRef={heading}
        onRevoke={(inv) => revoke.mutateAsync({ id: inv.id })}
      />
    </Section>
  )
}

export function AdminPage() {
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  const users = useQuery(trpc.admin.users.list.queryOptions())
  const setActive = useMutation(
    trpc.admin.users.setActive.mutationOptions({
      onSuccess: async () => {
        await queryClient.invalidateQueries({ queryKey: trpc.admin.users.list.queryKey() })
      },
      onError: (err) => toast.error(err.message),
    }),
  )

  return (
    <div className="grid gap-8">
      <PageHeader size="md" title="계정 관리" end={<InviteAccountDialog />} />
      {users.isError && (
        <LoadError message={users.error.message} onRetry={() => void users.refetch()} />
      )}
      <Table aria-label="계정" narrow="stack">
        <TableHeader>
          <Column isRowHeader>계정</Column>
          <Column>이름</Column>
          <Column>역할</Column>
          <Column>2단계 인증</Column>
          <Column align="end">동작</Column>
        </TableHeader>
        <TableBody
          renderEmptyState={() =>
            users.isPending ? (
              <Loading className="py-8 text-center" />
            ) : users.isError ? null : (
              <EmptyState size="sm" title="계정이 없습니다" />
            )
          }
        >
          {(users.data ?? []).map((u) => (
            <Row key={u.id} id={u.id}>
              <Cell className="font-mono">{u.email}</Cell>
              <Cell nowrap>
                <span className="inline-flex items-center gap-2">
                  {u.name}
                  {!u.isActive && <Badge color="danger">비활성</Badge>}
                </span>
              </Cell>
              <Cell nowrap>{u.role === 'admin' ? '서비스 관리자' : '일반'}</Cell>
              <Cell nowrap>
                {u.secondFactor ? '켜짐' : <span className="text-ui-muted">꺼짐</span>}
              </Cell>
              <Cell align="end" label="">
                <span className="inline-flex gap-2">
                  <ResetLinkDialog userId={u.id} email={u.email} secondFactor={u.secondFactor} />
                  <Button
                    color="neutral"
                    size="sm"
                    label={u.isActive ? '비활성화' : '활성화'}
                    disabled={setActive.isPending}
                    onClick={() => setActive.mutate({ userId: u.id, isActive: !u.isActive })}
                  />
                </span>
              </Cell>
            </Row>
          ))}
        </TableBody>
      </Table>
      <InvitationsSection />
      <ResourceLibraryManager scope="global" canManage />
    </div>
  )
}
