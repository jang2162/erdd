import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Button,
  Dialog,
  Field,
  List,
  ListItem,
  Segment,
  SegmentedControl,
  Text,
  TextInput,
  useConfirm,
} from '@develma/ui'
import { toast } from '@/lib/toast'
import { useTRPC } from '@/lib/trpc'
import { formatCount, formatCreatedAt } from '@/lib/format'
import { useEditorStore } from './store.js'
import { HistoryView } from './history-view.js'
import { SnapshotDiff } from './snapshot-diff.js'
import { ChangesSection } from './changes-section.js'
import { Loading, LoadError } from '@/components/load-state'
import { useIsLocal } from '@/components/require-auth'

type Section = 'snapshot' | 'history' | 'diff' | 'changes'

/** 스냅샷 목록의 한 항목: 이름/설명/리비전/생성일 + 복원·삭제. 클릭하면 snapshot.get으로 요약을 펼쳐 보여준다(열람). */
function SnapshotRow({
  projectId,
  item,
  onRestored,
}: {
  projectId: string
  item: {
    id: string
    name: string
    description: string
    revisionSeq: number
    createdAt: string | Date
  }
  onRestored: () => void
}) {
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  const setLoaded = useEditorStore((s) => s.setLoaded)
  const canManage = useEditorStore((s) => s.canManage)
  const confirm = useConfirm()
  const [expanded, setExpanded] = useState(false)

  const invalidateList = () =>
    queryClient.invalidateQueries({ queryKey: trpc.snapshot.list.queryKey({ projectId }) })

  const detail = useQuery(
    trpc.snapshot.get.queryOptions({ projectId, snapshotId: item.id }, { enabled: expanded }),
  )

  const restore = useMutation(
    trpc.snapshot.restore.mutationOptions({
      onSuccess: async () => {
        const fresh = await queryClient.fetchQuery(trpc.model.get.queryOptions({ projectId }))
        setLoaded(fresh.model, fresh.seq, projectId)
        toast.success('스냅샷을 복원했습니다')
        onRestored()
      },
    }),
  )

  const del = useMutation(
    trpc.snapshot.delete.mutationOptions({
      onSuccess: async () => {
        toast.success('스냅샷을 삭제했습니다')
        await invalidateList()
      },
    }),
  )

  const onRestore = () =>
    void confirm({
      tone: 'danger',
      title: `"${item.name}" 스냅샷으로 복원할까요?`,
      description:
        '현재 편집 중인 내용이 스냅샷의 내용으로 대체되고, 실행 취소로 되돌릴 수 없습니다.',
      confirmLabel: '복원',
      onConfirm: () => restore.mutateAsync({ projectId, snapshotId: item.id }),
    })
  const onDelete = () =>
    void confirm({
      tone: 'danger',
      title: `"${item.name}" 스냅샷을 삭제할까요?`,
      description: '되돌릴 수 없습니다. 지금 모델은 그대로 남습니다.',
      confirmLabel: '삭제',
      onConfirm: () => del.mutateAsync({ projectId, snapshotId: item.id }),
    })

  const tables = detail.data ? Object.values(detail.data.model.tables) : []

  return (
    <ListItem
      title={item.name}
      aria-expanded={expanded}
      onClick={() => setExpanded((prev) => !prev)}
      action={
        canManage && (
          <>
            <Button size="sm" color="neutral" label="복원" onClick={onRestore} />
            <Button size="sm" color="danger" label="삭제" onClick={onDelete} />
          </>
        )
      }
      footer={
        expanded && (
          <div className="rounded-ui bg-ui-sunken p-2">
            {detail.isLoading && <Loading />}
            {detail.isError && <LoadError message={detail.error.message} />}
            {detail.data && (
              <>
                <p>테이블 {formatCount(tables.length)}개</p>
                {tables.length > 0 && (
                  <Text as="p" color="muted">
                    {tables
                      .slice(0, 5)
                      .map((t) => t.physicalName)
                      .join(', ')}
                    {tables.length > 5 ? ' 외' : ''}
                  </Text>
                )}
              </>
            )}
          </div>
        )
      }
    >
      {item.description || '설명 없음'} · rev {item.revisionSeq} · {formatCreatedAt(item.createdAt)}
    </ListItem>
  )
}

/** "버전" 다이얼로그의 스냅샷 섹션: 생성/목록/열람/복원/삭제. */
function SnapshotSection({ projectId, onRestored }: { projectId: string; onRestored: () => void }) {
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  const canEdit = useEditorStore((s) => s.canEdit)
  const [name, setName] = useState('')
  const list = useQuery(trpc.snapshot.list.queryOptions({ projectId }))

  const create = useMutation(
    trpc.snapshot.create.mutationOptions({
      onSuccess: async () => {
        toast.success('스냅샷을 만들었습니다')
        setName('')
        await queryClient.invalidateQueries({
          queryKey: trpc.snapshot.list.queryKey({ projectId }),
        })
      },
      onError: (err) => toast.error(err.message),
    }),
  )

  const onCreate = () => {
    const trimmed = name.trim()
    if (!trimmed) return
    create.mutate({ projectId, name: trimmed })
  }

  return (
    <div className="grid gap-4">
      {canEdit && (
        <form
          className="flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            onCreate()
          }}
        >
          <Field label="이름" className="flex-1">
            <TextInput
              value={name}
              placeholder="예: 배포 전 백업"
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
          <Button
            type="submit"
            label="스냅샷 만들기"
            loading={create.isPending}
            disabled={name.trim() === ''}
          />
        </form>
      )}

      {list.isError && (
        <LoadError message={list.error.message} onRetry={() => void list.refetch()} />
      )}
      {list.isPending && <Loading />}
      {list.data?.items.length === 0 && (
        <Text as="p" color="muted">
          아직 스냅샷이 없습니다
        </Text>
      )}
      <div className="max-h-96 overflow-y-auto">
        <List divider>
          {(list.data?.items ?? []).map((item) => (
            <SnapshotRow key={item.id} projectId={projectId} item={item} onRestored={onRestored} />
          ))}
        </List>
      </div>
    </div>
  )
}

/**
 * 헤더의 "버전": 스냅샷·이력·비교, 로컬 모드에서는 변경 기록까지 섹션을 토글로 오간다.
 *
 * 열림 상태는 제어형이다 — 트리거는 `header-tools.tsx`가 렌더한다.
 */
export function VersionDialog({
  projectId,
  open,
  onOpenChange,
}: {
  projectId: string
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const [section, setSection] = useState<Section>('snapshot')
  // 이력은 revision.list 를 부른다 — 로컬 서버에는 그 프로시저가 없다.
  const isLocal = useIsLocal()

  return (
    <Dialog title="버전" size="xl" isOpen={open} onOpenChange={onOpenChange} isDismissable>
      <div className="grid gap-3">
        <SegmentedControl
          aria-label="버전 구역"
          value={section}
          onChange={(value) => setSection(value as Section)}
        >
          <Segment value="snapshot">스냅샷</Segment>
          {!isLocal && <Segment value="history">이력</Segment>}
          <Segment value="diff">비교</Segment>
          {isLocal && <Segment value="changes">변경 기록</Segment>}
        </SegmentedControl>
        {section === 'snapshot' && (
          <SnapshotSection projectId={projectId} onRestored={() => onOpenChange(false)} />
        )}
        {!isLocal && section === 'history' && <HistoryView projectId={projectId} />}
        {section === 'diff' && (
          <SnapshotDiff projectId={projectId} onNavigate={() => onOpenChange(false)} />
        )}
        {isLocal && section === 'changes' && <ChangesSection />}
      </div>
    </Dialog>
  )
}
