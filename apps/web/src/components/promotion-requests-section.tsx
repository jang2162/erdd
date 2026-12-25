import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Button,
  Cell,
  Column,
  Dialog,
  Row,
  Segment,
  SegmentedControl,
  Table,
  TableBody,
  TableHeader,
  Text,
  TextInput,
  useConfirm,
} from '@develma/ui'
import { toast } from '@/lib/toast'
import type { PromoteEntry, PromoteStatus } from '@erdd/core'
import { useTRPC } from '@/lib/trpc'
import { carrySelection, promoteSummary, setAllForStatus } from '@/lib/promote-selection'
import { formatCount } from '@/lib/format'
import { libraryDomainsQueryKey } from '@/lib/library-domains'
import { Loading, LoadError } from '@/components/load-state'
import { PromoteEntryList } from '@/components/promote-entry-list'
import { Section } from '@/components/section'

type RequestStatus = 'pending' | 'resolved' | 'rejected' | 'cancelled'

/**
 * 상태 필터. cancelled까지 넣는 것은 의도다 — 요청자가 스스로 닫은 것이라 승인자가 할 일은
 * 없지만, 대기 목록에서 사라진 요청의 행방을 확인할 유일한 자리다.
 */
const STATUS_OPTIONS: { value: RequestStatus; label: string; empty: string }[] = [
  { value: 'pending', label: '대기', empty: '대기 중인 요청이 없습니다' },
  { value: 'resolved', label: '승인', empty: '승인한 요청이 없습니다' },
  { value: 'rejected', label: '반려', empty: '반려한 요청이 없습니다' },
  { value: 'cancelled', label: '취소', empty: '취소한 요청이 없습니다' },
]

/**
 * 항목 칸 문구. 승인만 "실제로 올라간 수"를 셀 값이 있다 — 반려는 approvedEntityIds가 빈
 * 배열이고 취소는 null이라, 둘 다 `0/N건 승격`으로 쓰면 "0건 승격됨"으로 잘못 읽힌다.
 */
function itemCountLabel(
  status: RequestStatus,
  row: { itemCount: number; approvedEntityIds: string[] | null },
): string {
  if (status !== 'resolved') return `${formatCount(row.itemCount)}건`
  return `${formatCount((row.approvedEntityIds ?? []).length)}/${formatCount(row.itemCount)}건 승격`
}

/**
 * 요청 검토 다이얼로그.
 *
 * 계획은 서버가 **지금** 계산해 내려준 것이다(조직 화면에는 프로젝트 모델 store가 없다).
 * 성공해도 resync를 부르지 않는다 — 그 프로젝트를 열고 있는 사용자에게는 승격 op가
 * 실시간 채널로 전파된다.
 */
function ReviewDialog({
  requestId,
  projectName,
  orgId,
  onClose,
}: {
  requestId: string
  projectName: string
  orgId: string
  onClose: () => void
}) {
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  const confirm = useConfirm()
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [note, setNote] = useState('')

  const detail = useQuery(trpc.promotion.get.queryOptions({ requestId }))
  const entries: PromoteEntry[] = detail.data?.entries ?? []
  const unavailable = detail.data?.unavailable ?? []

  const prevEntriesRef = useRef<readonly PromoteEntry[]>([])
  useEffect(() => {
    // 기본 선택 규칙은 승격 탭과 같다 — name-match만 사람이 확인하도록 꺼 둔다. 계획을 다시 받으면
    // 승인자가 정한 선택은 잇고 새로 생겼거나 상태가 바뀐 항목만 기본값을 받는다(carrySelection).
    // 의존성이 entries가 아니라 detail.data인 것은 의도다. entries는 `?? []`라 매 렌더 새
    // 배열이고, [entries]로 두면 setSelected가 다시 렌더를 부르는 무한 루프가 된다.
    const prevEntries = prevEntriesRef.current
    prevEntriesRef.current = entries
    setSelected((prev) => carrySelection(prevEntries, prev, entries))
  }, [detail.data])

  const resolve = useMutation(
    trpc.promotion.resolve.mutationOptions({
      onSuccess: async (result) => {
        // status를 빼고 지운다 — 처리 후에는 대기 목록과 처리됨 목록이 **둘 다** 낡는다.
        await queryClient.invalidateQueries({
          queryKey: trpc.promotion.listForOrg.queryKey(),
        })
        await queryClient.invalidateQueries({ queryKey: trpc.promotion.pendingCount.queryKey() })
        // 승격은 같은 화면의 라이브러리 관리 목록(개수)과 조회 모달(항목 페이지·도메인 목록)을 낡게 만든다 —
        // QueryClient가 refetchOnWindowFocus:false라 자동 회복 트리거가 없어 여기서 직접 지운다.
        const resolvedLibraryId = detail.data?.request.libraryId
        if (resolvedLibraryId !== undefined) {
          await queryClient.invalidateQueries({
            queryKey: trpc.resource.items.page.queryKey({ libraryId: resolvedLibraryId }),
          })
          await queryClient.invalidateQueries({
            queryKey: libraryDomainsQueryKey(resolvedLibraryId),
          })
        }
        await queryClient.invalidateQueries({
          queryKey: trpc.resource.library.list.queryKey({ scope: 'org', orgId }),
        })
        toast.success(result.status === 'rejected' ? '요청을 반려했습니다' : promoteSummary(result))
        onClose()
      },
      onError: (err) => toast.error(err.message),
    }),
  )

  const onApprove = () =>
    resolve.mutate({
      requestId,
      approve: entries
        .filter((entry) => selected.has(entry.entityId))
        .map((entry) => ({
          entityId: entry.entityId,
          expectedStatus: entry.status,
          expectedTargetItemId: entry.targetItemId,
          expectedTargetVersion: entry.targetVersion,
        })),
      note,
    })

  const onReject = async () => {
    const ok = await confirm({
      tone: 'danger',
      title: '승격 요청을 반려할까요?',
      description: '요청한 항목을 모두 승격하지 않으며 되돌릴 수 없습니다.',
      confirmLabel: '반려',
    })
    if (ok) resolve.mutate({ requestId, approve: [], note })
  }

  return (
    <Dialog
      // 프로젝트명은 목록 행이 이미 갖고 있다 — 계획 조회 전에도 어느 요청인지 보인다.
      title={`승격 요청 검토: ${projectName}`}
      size="xl"
      isOpen
      isDismissable
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
      footer={
        <>
          <TextInput
            className="min-w-48 flex-1"
            aria-label="처리 메모"
            placeholder="처리 메모 (선택)"
            value={note}
            maxLength={500}
            onChange={(e) => setNote(e.target.value)}
          />
          {/*
            반려는 버튼을 따로 두고 묻는다. 빈 approve 는 서버가 요청을 rejected 로 닫는 약속이라
            되돌릴 수 없다 — 선택이 0개가 됐다고 승격 버튼이 그 일을 하게 두지 않는다.
            계획을 못 본 동안에는 둘 다 누를 수 없다. 내용을 보지 않고 닫는 셈이 된다.
          */}
          <Button
            color="danger"
            label="반려"
            disabled={detail.isPending || detail.isError || resolve.isPending}
            onClick={() => void onReject()}
          />
          <Button
            label={selected.size === 0 ? '승격' : `${formatCount(selected.size)}건 승격`}
            loading={resolve.isPending}
            disabled={detail.isPending || detail.isError || selected.size === 0}
            onClick={onApprove}
          />
        </>
      }
    >
      <div className="grid gap-4">
        {detail.isError && (
          <LoadError message={detail.error.message} onRetry={() => void detail.refetch()} />
        )}
        {(detail.data?.request.note ?? '') !== '' && (
          <Text as="p" color="muted">
            요청 메모: {detail.data!.request.note}
          </Text>
        )}
        {unavailable.length > 0 && (
          <Text as="p" color="muted">
            {formatCount(unavailable.length)}건은 이미 반영했거나 삭제한 항목이라 제외했습니다.
          </Text>
        )}
        {detail.isPending && <Loading>불러오는 중…</Loading>}
        {/* 목록의 빈 상태와 같은 규율 — 로딩·오류 중에는 "없다"고 말하지 않는다. */}
        {entries.length === 0 && !detail.isPending && !detail.isError && (
          <Text as="p" color="muted">
            처리할 항목이 없습니다
          </Text>
        )}
        {/* 계획을 받기 전에는 구역의 「(0)」 도 보이지 않는다 — 결과처럼 읽힌다. */}
        {detail.data && (
          <PromoteEntryList
            audience="approve"
            entries={entries}
            selected={selected}
            onToggle={(entityId, on) =>
              setSelected((prev) => {
                const next = new Set(prev)
                if (on) next.add(entityId)
                else next.delete(entityId)
                return next
              })
            }
            onSetAll={(status: PromoteStatus, on) =>
              setSelected((prev) => setAllForStatus(prev, entries, status, on))
            }
          />
        )}
      </div>
    </Dialog>
  )
}

/** 조직 화면의 승격 요청 승인 목록. Org Owner/Admin에게만 보인다. */
export function PromotionRequestsSection({
  orgId,
  canManage,
}: {
  orgId: string
  canManage: boolean
}) {
  const trpc = useTRPC()
  // 프로젝트명까지 들고 간다 — 검토 다이얼로그가 계획 조회를 기다리는 동안에도 제목이 비지 않는다.
  const [reviewing, setReviewing] = useState<{ id: string; projectName: string } | null>(null)
  // 기본은 대기 목록이고 상태를 골라 이력을 본다. 이 화면이 아니면 승인자가 남긴
  // 처리 메모(resolutionNote)를 읽을 자리가 없다 — 저장만 되고 아무도 못 보는 값이 된다.
  // 반려에도 같은 칸에 사유가 저장되므로 'resolved'만 열면 정작 사유가 필요한 쪽이 가려진다.
  const [status, setStatus] = useState<RequestStatus>('pending')
  const isPendingView = status === 'pending'
  const list = useQuery({
    ...trpc.promotion.listForOrg.queryOptions({ orgId, status }),
    enabled: canManage,
  })

  if (!canManage) return null

  return (
    <Section
      title="승격 요청"
      action={
        <SegmentedControl
          size="sm"
          aria-label="상태 필터"
          value={status}
          onChange={(value) => setStatus(value as RequestStatus)}
        >
          {STATUS_OPTIONS.map(({ value, label }) => (
            <Segment key={value} value={value}>
              {label}
            </Segment>
          ))}
        </SegmentedControl>
      }
    >
      {list.isError && (
        <LoadError message={list.error.message} onRetry={() => void list.refetch()} />
      )}
      {list.isPending && <Loading />}
      {!list.isError && !list.isPending && (list.data ?? []).length === 0 && (
        <Text as="p" color="muted">
          {STATUS_OPTIONS.find((o) => o.value === status)!.empty}
        </Text>
      )}
      {(list.data ?? []).length > 0 && (
        <Table aria-label="승격 요청" narrow="stack">
          <TableHeader>
            <Column isRowHeader>프로젝트</Column>
            <Column>라이브러리</Column>
            <Column>요청자</Column>
            <Column>항목</Column>
            <Column>{isPendingView ? '메모' : '처리 메모'}</Column>
            <Column align="end">동작</Column>
          </TableHeader>
          <TableBody>
            {(list.data ?? []).map((row) => (
              <Row key={row.id} id={row.id}>
                <Cell>{row.projectName}</Cell>
                <Cell>{row.libraryName}</Cell>
                <Cell nowrap>{row.requesterName}</Cell>
                <Cell nowrap>{itemCountLabel(status, row)}</Cell>
                <Cell wide className="text-ui-muted">
                  {isPendingView ? row.note : row.resolutionNote}
                </Cell>
                <Cell
                  align="end"
                  label=""
                  // 표가 줄마다 접히면 빈 칸이 빈 줄로 남는다.
                  className={isPendingView ? undefined : '@max-[640px]/table:hidden'}
                >
                  {/* 검토는 아직 열려 있는 요청에만 — 처리된 행은 읽기 전용 이력이다. */}
                  {isPendingView && (
                    <Button
                      color="neutral"
                      size="sm"
                      label="검토"
                      onClick={() => setReviewing({ id: row.id, projectName: row.projectName })}
                    />
                  )}
                </Cell>
              </Row>
            ))}
          </TableBody>
        </Table>
      )}
      {reviewing !== null && (
        <ReviewDialog
          requestId={reviewing.id}
          projectName={reviewing.projectName}
          orgId={orgId}
          onClose={() => setReviewing(null)}
        />
      )}
    </Section>
  )
}
