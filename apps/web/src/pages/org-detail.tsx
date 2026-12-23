import { useState } from 'react'
import { useParams } from 'react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Database, Plus } from 'lucide-react'
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  Cell,
  Column,
  EmptyState,
  Field,
  Icon,
  NativeSelect,
  Row,
  Table,
  TableBody,
  TableHeader,
  Text,
  TextInput,
  useConfirm,
} from '@develma/ui'
import { toast } from '@/lib/toast'
import type { Dialect } from '@erdd/core'
import { useTRPC } from '@/lib/trpc'
import { DialectPicker } from '@/components/dialect-picker'
import { FormDialog } from '@/components/form-dialog'
import { InvitationTable } from '@/components/invitation-table'
import { Loading, LoadError } from '@/components/load-state'
import { OneTimeLink } from '@/components/one-time-link'
import { PageHeading } from '@/components/page-heading'
import { PromotionRequestsSection } from '@/components/promotion-requests-section'
import { ResourceLibraryManager } from '@/components/resource-library-manager'
import { Section, useSectionHeading } from '@/components/section'

function CreateProjectDialog({ orgId }: { orgId: string }) {
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [dialects, setDialects] = useState<Dialect[]>(['postgresql'])
  const [noDialect, setNoDialect] = useState(false)
  const create = useMutation(
    trpc.project.create.mutationOptions({
      onSuccess: async () => {
        toast.success('프로젝트를 만들었습니다')
        await queryClient.invalidateQueries({ queryKey: trpc.project.list.queryKey({ orgId }) })
        setOpen(false)
        setName('')
        setDescription('')
        setDialects(['postgresql'])
      },
      onError: (err) => toast.error(err.message),
    }),
  )
  return (
    <>
      <Button
        label="프로젝트 만들기"
        startIcon={
          <Icon>
            <Plus />
          </Icon>
        }
        onClick={() => setOpen(true)}
      />
      <FormDialog
        title="프로젝트 만들기"
        isOpen={open}
        onOpenChange={setOpen}
        submitLabel="만들기"
        isPending={create.isPending}
        onSubmit={() => {
          if (dialects.length === 0) {
            setNoDialect(true)
            return
          }
          create.mutate({ orgId, name, description, dialects })
        }}
      >
        <Field label="이름" isRequired>
          <TextInput autoFocus value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="설명">
          <TextInput value={description} onChange={(e) => setDescription(e.target.value)} />
        </Field>
        <DialectPicker
          label="대상 DB 방언"
          value={dialects}
          onChange={(next) => {
            setDialects(next)
            setNoDialect(false)
          }}
          errorMessage={noDialect ? '대상 DB를 하나 이상 선택하세요' : undefined}
        />
      </FormDialog>
    </>
  )
}

function MembersSection({ orgId, myRole }: { orgId: string; myRole: string }) {
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  const confirm = useConfirm()
  const heading = useSectionHeading()
  const members = useQuery(trpc.org.members.list.queryOptions({ orgId }))
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<'admin' | 'member'>('member')
  const canManage = myRole === 'owner' || myRole === 'admin'
  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: trpc.org.members.list.queryKey({ orgId }) })
  const add = useMutation(
    trpc.org.members.add.mutationOptions({
      onSuccess: async () => {
        toast.success('멤버를 추가했습니다')
        setEmail('')
        await invalidate()
      },
      onError: (err) => toast.error(err.message),
    }),
  )
  const setMemberRole = useMutation(
    trpc.org.members.setRole.mutationOptions({
      onSuccess: invalidate,
      onError: (err) => toast.error(err.message),
    }),
  )
  const remove = useMutation(trpc.org.members.remove.mutationOptions({ onSuccess: invalidate }))

  return (
    <Section title="멤버" headingRef={heading}>
      {canManage && (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            add.mutate({ orgId, email, role })
          }}
        >
          <Field label="이메일로 추가" className="w-64">
            <TextInput
              type="email"
              required
              placeholder="user@example.com"
              className="font-mono"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </Field>
          <Field label="역할" className="w-28">
            <NativeSelect
              value={role}
              onChange={(e) => setRole(e.target.value as 'admin' | 'member')}
            >
              <option value="member">Member</option>
              <option value="admin">Admin</option>
            </NativeSelect>
          </Field>
          <Button type="submit" label="추가" loading={add.isPending} />
        </form>
      )}
      {members.isError && (
        <LoadError message={members.error.message} onRetry={() => void members.refetch()} />
      )}
      <Table aria-label="멤버">
        <TableHeader>
          <Column isRowHeader>이름</Column>
          <Column>이메일</Column>
          <Column>역할</Column>
          {canManage && <Column align="end">동작</Column>}
        </TableHeader>
        <TableBody
          renderEmptyState={() =>
            members.isPending ? <Loading className="py-8 text-center" /> : null
          }
        >
          {(members.data ?? []).map((m) => (
            <Row key={m.id} id={m.id}>
              <Cell nowrap>{m.name}</Cell>
              <Cell className="font-mono">{m.email}</Cell>
              <Cell>
                {canManage ? (
                  <NativeSelect
                    size="sm"
                    className="w-28"
                    aria-label={`${m.name} 역할`}
                    value={m.role}
                    onChange={(e) =>
                      setMemberRole.mutate({
                        orgId,
                        memberId: m.id,
                        role: e.target.value as 'owner' | 'admin' | 'member',
                      })
                    }
                  >
                    <option value="owner">Owner</option>
                    <option value="admin">Admin</option>
                    <option value="member">Member</option>
                  </NativeSelect>
                ) : (
                  <Badge>{m.role}</Badge>
                )}
              </Cell>
              {canManage && (
                <Cell align="end">
                  <Button
                    color="danger"
                    size="sm"
                    label="제거"
                    onClick={() =>
                      void confirm({
                        tone: 'danger',
                        title: `${m.name}님을 조직에서 제거할까요?`,
                        description: '이 조직의 프로젝트와 공용 리소스에 들어올 수 없게 됩니다.',
                        confirmLabel: '제거',
                        fallbackFocusRef: heading,
                        onConfirm: () => remove.mutateAsync({ orgId, memberId: m.id }),
                      })
                    }
                  />
                </Cell>
              )}
            </Row>
          ))}
        </TableBody>
      </Table>
    </Section>
  )
}

/**
 * 조직 초대 섹션. **Org Owner/Admin에게만 보인다** — 서버도 `requireOrgManager`로 막지만,
 * 멤버에게 보여 주면 누를 때마다 403이 나는 폼이 된다.
 *
 * 여기 목록은 **이 조직의 초대만**이다(`orgId`가 이 조직). 관리자 초대(`orgId`가 null)는
 * 다른 묶음이고 관리자 화면에서만 보인다(auth-links.md 「초대 취소·조회 경로가 둘인 것은 …」).
 */
function InvitationsSection({ orgId, canManage }: { orgId: string; canManage: boolean }) {
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  const [email, setEmail] = useState('')
  const [orgRole, setOrgRole] = useState<'admin' | 'member'>('member')
  // 발급 결과는 관리자가 닫을 때까지 남긴다 — 평문 토큰은 생성 응답에서만 나오므로 마음대로
  // 지우면 다시 볼 방법이 없다(목록에도 없다). **수신자 이메일도 함께 들고 있는다** — 링크는
  // 그 이메일에 묶여 있고(수락하면 이 주소로 계정이 생긴다) 발급 성공 시 입력은 비워지므로,
  // 여기서 담지 않으면 화면에 "누구에게 줄 링크인지"가 남지 않는다.
  const [issued, setIssued] = useState<{
    token: string
    email: string
    expiresAt: Date | string
  } | null>(null)
  const listOptions = trpc.invitation.listForOrg.queryOptions({ orgId })
  const list = useQuery({ ...listOptions, enabled: canManage })
  const invalidate = () => queryClient.invalidateQueries({ queryKey: listOptions.queryKey })
  const create = useMutation(
    trpc.invitation.create.mutationOptions({
      onSuccess: async (data, variables) => {
        setIssued({ token: data.token, email: variables.email, expiresAt: data.expiresAt })
        setEmail('')
        await invalidate()
      },
      onError: (err) => toast.error(err.message),
    }),
  )
  const revoke = useMutation(
    trpc.invitation.revoke.mutationOptions({
      onSuccess: async () => {
        toast.success('초대를 취소했습니다')
        // 취소된 초대의 링크는 이미 죽었다. 상자를 남겨 두면 "지금만 볼 수 있습니다"를 달고
        // 못 쓰는 링크가 화면에 서 있게 된다 — 취소한 그 초대의 것이면 특히 그렇다.
        setIssued(null)
        await invalidate()
      },
      onError: (err) => toast.error(err.message),
    }),
  )

  if (!canManage) return null

  return (
    <Section
      title="초대"
      description="아직 계정이 없는 사람을 부릅니다. 이미 가입한 사람은 위 멤버 추가를 쓰세요."
    >
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          create.mutate({ orgId, email, orgRole })
        }}
      >
        <Field label="초대할 이메일" className="w-64">
          <TextInput
            type="email"
            required
            placeholder="user@example.com"
            className="font-mono"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </Field>
        <Field label="초대 역할" className="w-28">
          <NativeSelect
            value={orgRole}
            onChange={(e) => setOrgRole(e.target.value as 'admin' | 'member')}
          >
            <option value="member">Member</option>
            <option value="admin">Admin</option>
          </NativeSelect>
        </Field>
        <Button type="submit" label="초대 링크 만들기" loading={create.isPending} />
      </form>
      {/* 관리자 화면과 달리 다이얼로그가 아니라 섹션 안이라 닫을 자리가 따로 없다 — 상자가 낸다. */}
      {issued !== null && (
        <OneTimeLink
          kind="invite"
          token={issued.token}
          recipient={issued.email}
          expiresAt={issued.expiresAt}
          onDismiss={() => setIssued(null)}
        />
      )}
      {list.isError && (
        <LoadError message={list.error.message} onRetry={() => void list.refetch()} />
      )}
      <InvitationTable
        rows={list.data ?? []}
        isPending={list.isPending}
        isError={list.isError}
        renderRole={(inv) => <Badge>{inv.orgRole}</Badge>}
        revoking={revoke.isPending}
        onRevoke={(inv) => revoke.mutate({ orgId, id: inv.id })}
      />
    </Section>
  )
}

export function OrgDetailPage() {
  const { orgId = '' } = useParams()
  const trpc = useTRPC()
  const orgs = useQuery(trpc.org.list.queryOptions())
  const projects = useQuery(trpc.project.list.queryOptions({ orgId }))
  const org = orgs.data?.find((o) => o.id === orgId)

  if (orgs.isSuccess && !org) {
    return (
      <EmptyState
        variant="outlined"
        title="조직을 찾을 수 없습니다"
        action={<Button color="neutral" href="/" label="홈으로" />}
      />
    )
  }

  return (
    <div className="grid gap-8">
      <PageHeading
        title={org?.name ?? '조직'}
        description={org?.kind === 'personal' ? '개인 공간' : '팀 조직'}
        action={<CreateProjectDialog orgId={orgId} />}
      />

      {projects.isError ? (
        <LoadError message={projects.error.message} onRetry={() => void projects.refetch()} />
      ) : projects.isPending ? (
        <Loading />
      ) : projects.data.length === 0 ? (
        <EmptyState
          variant="outlined"
          icon={
            <Icon>
              <Database />
            </Icon>
          }
          title="첫 프로젝트를 만들어 보세요"
        >
          프로젝트 하나가 DB 스키마 하나입니다.
        </EmptyState>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {projects.data.map((p) => (
            <Card key={p.id} href={`/p/${p.id}`}>
              <CardHeader className="wrap-anywhere">{p.name}</CardHeader>
              <CardBody className="grid gap-2">
                <Text as="p" color="muted">
                  {p.description || '설명 없음'}
                </Text>
                <span className="flex flex-wrap gap-1">
                  {p.dialects.map((d) => (
                    <Badge key={d} variant="outline" className="font-mono">
                      {d}
                    </Badge>
                  ))}
                </span>
              </CardBody>
            </Card>
          ))}
        </div>
      )}

      {org && org.kind === 'team' && <MembersSection orgId={orgId} myRole={org.role} />}

      {org && org.kind === 'team' && (
        <InvitationsSection
          orgId={orgId}
          canManage={org.role === 'owner' || org.role === 'admin'}
        />
      )}

      {org && (
        <PromotionRequestsSection
          orgId={orgId}
          canManage={org.role === 'owner' || org.role === 'admin'}
        />
      )}

      {org && (
        <ResourceLibraryManager
          scope="org"
          orgId={orgId}
          canManage={org.role === 'owner' || org.role === 'admin'}
        />
      )}
    </div>
  )
}
