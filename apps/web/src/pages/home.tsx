import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Building2, ChevronRight } from 'lucide-react'
import {
  Badge,
  Button,
  Card,
  CardHeader,
  Field,
  Icon,
  TextInput,
  PageHeader,
  Text,
} from '@develma/ui'
import { toast } from '@/lib/toast'
import { useTRPC } from '@/lib/trpc'
import { formatCount } from '@/lib/format'
import { useMe } from '@/components/require-auth'
import { FormDialog } from '@/components/form-dialog'
import { Loading, LoadError } from '@/components/load-state'

function CreateOrgDialog() {
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const create = useMutation(
    trpc.org.create.mutationOptions({
      onSuccess: async () => {
        toast.success('조직을 만들었습니다')
        await queryClient.invalidateQueries({ queryKey: trpc.org.list.queryKey() })
        setOpen(false)
        setName('')
      },
      onError: (err) => toast.error(err.message),
    }),
  )
  return (
    <>
      <Button color="neutral" label="팀 조직 만들기" onClick={() => setOpen(true)} />
      <FormDialog
        title="팀 조직 만들기"
        isOpen={open}
        onOpenChange={setOpen}
        submitLabel="만들기"
        isPending={create.isPending}
        onSubmit={() => create.mutate({ name })}
      >
        <Field label="조직 이름">
          <TextInput autoFocus required value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
      </FormDialog>
    </>
  )
}

export function HomePage() {
  const trpc = useTRPC()
  const me = useMe()
  const orgs = useQuery(trpc.org.list.queryOptions())
  // refetchInterval을 여기 걸지 않는 것은 의도다 — 헤더의 PendingPromotionsBadge가 같은
  // queryKey로 60초 폴링을 돌리고 홈은 AppShell 안이라 그 갱신을 함께 받는다. 배지를 셸에서
  // 떼면 이 카드의 건수도 함께 굳는다(app-shell.test.tsx가 그 배선을 지킨다).
  const pending = useQuery(trpc.promotion.pendingCount.queryOptions())
  const pendingByOrg = new Map((pending.data?.byOrg ?? []).map((row) => [row.orgId, row.count]))
  const sorted = [...(orgs.data ?? [])].sort((a, b) =>
    a.kind === b.kind ? 0 : a.kind === 'personal' ? -1 : 1,
  )

  return (
    <div className="grid gap-6">
      <PageHeader size="md" title={`${me.name}님의 작업 공간`} end={<CreateOrgDialog />}>
        <Text as="p" color="muted">
          조직을 선택해 프로젝트로 이동하세요.
        </Text>
      </PageHeader>
      {orgs.isPending && <Loading />}
      {orgs.isError && (
        <LoadError message={orgs.error.message} onRetry={() => void orgs.refetch()} />
      )}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {sorted.map((org) => {
          const pendingCount = pendingByOrg.get(org.id) ?? 0
          return (
            <Card key={org.id} href={`/org/${org.id}`}>
              <CardHeader>
                <Icon className="text-ui-muted">
                  <Building2 />
                </Icon>
                <span className="min-w-0 flex-1 wrap-anywhere">{org.name}</span>
                {org.kind === 'personal' && <Badge>개인 공간</Badge>}
                {pendingCount > 0 && (
                  <Badge color="info">승격 요청 {formatCount(pendingCount)}건</Badge>
                )}
                <Icon className="text-ui-muted">
                  <ChevronRight />
                </Icon>
              </CardHeader>
            </Card>
          )
        })}
      </div>
    </div>
  )
}
