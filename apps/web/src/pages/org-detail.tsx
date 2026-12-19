import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Database, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { DIALECTS, type Dialect } from '@erdd/core'
import { useTRPC } from '@/lib/trpc'
import { DIALECT_LABEL } from '@/lib/labels'
import {
  INVITATION_STATUS_LABEL,
  canRevokeInvitation,
  invitationStatus,
} from '@/lib/invitation-status'
import { OneTimeLink } from '@/components/one-time-link'
import { PromotionRequestsSection } from '@/components/promotion-requests-section'
import { ResourceLibraryManager } from '@/components/resource-library-manager'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'

function CreateProjectDialog({ orgId }: { orgId: string }) {
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [dialects, setDialects] = useState<Dialect[]>(['postgresql'])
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
  const toggleDialect = (d: Dialect) =>
    setDialects((prev) => (prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d]))

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>
          <Plus /> 프로젝트 만들기
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>프로젝트 만들기</DialogTitle>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            if (dialects.length === 0) {
              toast.error('대상 DB를 하나 이상 선택하세요')
              return
            }
            create.mutate({ orgId, name, description, dialects })
          }}
        >
          <div className="grid gap-2">
            <Label htmlFor="prj-name">이름</Label>
            <Input id="prj-name" required value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="prj-desc">설명 (선택)</Label>
            <Input
              id="prj-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
          <div className="grid gap-2">
            <Label>대상 DB 방언</Label>
            <div className="flex flex-wrap gap-2">
              {DIALECTS.map((d) => (
                <Button
                  key={d}
                  type="button"
                  size="sm"
                  variant={dialects.includes(d) ? 'default' : 'outline'}
                  onClick={() => toggleDialect(d)}
                >
                  {DIALECT_LABEL[d]}
                </Button>
              ))}
            </div>
          </div>
          <DialogFooter>
            <Button type="submit" disabled={create.isPending}>
              만들기
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function MembersSection({ orgId, myRole }: { orgId: string; myRole: string }) {
  const trpc = useTRPC()
  const queryClient = useQueryClient()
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
  const remove = useMutation(
    trpc.org.members.remove.mutationOptions({
      onSuccess: invalidate,
      onError: (err) => toast.error(err.message),
    }),
  )

  return (
    <section className="grid gap-3">
      <h2 className="text-lg font-semibold">멤버</h2>
      {canManage && (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            add.mutate({ orgId, email, role })
          }}
        >
          <div className="grid gap-1">
            <Label htmlFor="member-email" className="text-xs">
              이메일로 추가
            </Label>
            <Input
              id="member-email"
              type="email"
              required
              placeholder="user@example.com"
              className="w-64 font-mono"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <Select value={role} onValueChange={(v) => setRole(v as 'admin' | 'member')}>
            <SelectTrigger className="w-28">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="member">Member</SelectItem>
              <SelectItem value="admin">Admin</SelectItem>
            </SelectContent>
          </Select>
          <Button type="submit" disabled={add.isPending}>
            추가
          </Button>
        </form>
      )}
      <div className="rounded-lg border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>이름</TableHead>
              <TableHead>이메일</TableHead>
              <TableHead>역할</TableHead>
              {canManage && <TableHead className="text-right">동작</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {members.data?.map((m) => (
              <TableRow key={m.id}>
                <TableCell>{m.name}</TableCell>
                <TableCell className="font-mono">{m.email}</TableCell>
                <TableCell>
                  {canManage ? (
                    <Select
                      value={m.role}
                      onValueChange={(v) =>
                        setMemberRole.mutate({
                          orgId,
                          memberId: m.id,
                          role: v as 'owner' | 'admin' | 'member',
                        })
                      }
                    >
                      <SelectTrigger className="w-28">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="owner">Owner</SelectItem>
                        <SelectItem value="admin">Admin</SelectItem>
                        <SelectItem value="member">Member</SelectItem>
                      </SelectContent>
                    </Select>
                  ) : (
                    <Badge variant="secondary">{m.role}</Badge>
                  )}
                </TableCell>
                {canManage && (
                  <TableCell className="text-right">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={remove.isPending}
                      onClick={() => remove.mutate({ orgId, memberId: m.id })}
                    >
                      제거
                    </Button>
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </section>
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
    <section className="grid gap-3">
      <h2 className="text-lg font-semibold">초대</h2>
      <p className="text-sm text-muted-foreground">
        아직 계정이 없는 사람을 부릅니다. 이미 가입한 사람은 위 멤버 추가를 쓰세요.
      </p>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          create.mutate({ orgId, email, orgRole })
        }}
      >
        <div className="grid gap-1">
          <Label htmlFor="invite-email" className="text-xs">
            초대할 이메일
          </Label>
          <Input
            id="invite-email"
            type="email"
            required
            placeholder="user@example.com"
            className="w-64 font-mono"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        <Select value={orgRole} onValueChange={(v) => setOrgRole(v as 'admin' | 'member')}>
          <SelectTrigger className="w-28" aria-label="초대 역할">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="member">Member</SelectItem>
            <SelectItem value="admin">Admin</SelectItem>
          </SelectContent>
        </Select>
        <Button type="submit" disabled={create.isPending}>
          초대 링크 만들기
        </Button>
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
        <p role="alert" className="text-destructive">
          {list.error.message}
        </p>
      )}
      <div className="rounded-lg border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>이메일</TableHead>
              <TableHead>역할</TableHead>
              <TableHead>상태</TableHead>
              <TableHead>만료</TableHead>
              <TableHead className="text-right">동작</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {(list.data ?? []).map((inv) => {
              const status = invitationStatus(inv)
              return (
                <TableRow key={inv.id}>
                  <TableCell className="font-mono">{inv.email}</TableCell>
                  <TableCell>
                    <Badge variant="secondary">{inv.orgRole}</Badge>
                  </TableCell>
                  <TableCell>
                    {status === 'pending' ? (
                      <Badge variant="outline">{INVITATION_STATUS_LABEL[status]}</Badge>
                    ) : (
                      <Badge variant="secondary">{INVITATION_STATUS_LABEL[status]}</Badge>
                    )}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {new Date(inv.expiresAt).toLocaleString('ko-KR')}
                  </TableCell>
                  <TableCell className="text-right">
                    {/*
                      만료로 보여도 취소를 남긴다 — 만료 판정은 클라이언트 시계 기준이고, 시계가
                      앞서 있으면 살아 있는 초대에서 취소 버튼이 사라져 죽일 방법이 없어진다.
                      이미 사용된 것에만 내지 않는다. 서버도 조건부 UPDATE로 나머지를 거절한다.
                    */}
                    {canRevokeInvitation(inv) && (
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={revoke.isPending}
                        onClick={() => revoke.mutate({ orgId, id: inv.id })}
                      >
                        취소
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
        {!list.isPending && !list.isError && (list.data ?? []).length === 0 && (
          <p className="p-8 text-center text-muted-foreground">보낸 초대가 없습니다.</p>
        )}
      </div>
    </section>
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
      <div className="bg-dotgrid grid place-items-center rounded-lg border py-16 text-center">
        <div className="grid gap-3">
          <p className="font-medium">조직을 찾을 수 없습니다</p>
          <Button asChild variant="outline">
            <Link to="/">홈으로</Link>
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="grid gap-8">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold">{org?.name ?? '조직'}</h1>
          <p className="text-sm text-muted-foreground">
            {org?.kind === 'personal' ? '개인 공간' : '팀 조직'}
          </p>
        </div>
        <CreateProjectDialog orgId={orgId} />
      </div>

      {projects.isError ? (
        <p role="alert" className="text-destructive">
          {projects.error.message}
        </p>
      ) : projects.data?.length === 0 ? (
        <div className="bg-dotgrid grid place-items-center rounded-lg border py-16 text-center">
          <div className="grid gap-3">
            <Database className="mx-auto size-8 text-muted-foreground" />
            <p className="font-medium">첫 프로젝트를 만들어 보세요</p>
            <p className="text-sm text-muted-foreground">프로젝트 하나가 DB 스키마 하나입니다.</p>
          </div>
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {projects.data?.map((p) => (
            <Link key={p.id} to={`/p/${p.id}`}>
              <Card className="h-full transition-colors hover:border-primary-ink">
                <CardHeader>
                  <CardTitle className="text-base">{p.name}</CardTitle>
                  <CardDescription>{p.description || '설명 없음'}</CardDescription>
                  <div className="flex flex-wrap gap-1 pt-1">
                    {p.dialects.map((d) => (
                      <Badge key={d} variant="outline" className="font-mono text-xs">
                        {d}
                      </Badge>
                    ))}
                  </div>
                </CardHeader>
              </Card>
            </Link>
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
