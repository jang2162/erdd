import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Badge, Button, List, ListItem, Text } from '@develma/ui'
import { useTRPC } from '@/lib/trpc'
import { formatCreatedAt } from '@/lib/format'
import { Loading, LoadError } from '@/components/load-state'

type RevisionSource = 'web' | 'cli' | 'system'

type RevisionItem = {
  seq: number
  summary: string
  source: RevisionSource
  ops: unknown
  createdAt: string | Date
  actorName: string
}

/** source 배지: system(복원 등 시스템 작업)은 사람이 한 편집과 색으로 구분한다. */
function SourceBadge({ source }: { source: RevisionSource }) {
  if (source === 'system') return <Badge color="info">system</Badge>
  if (source === 'cli') return <Badge variant="outline">cli</Badge>
  return <Badge>web</Badge>
}

/**
 * "버전" 다이얼로그의 이력 섹션: Revision을 시간순(최신 우선)으로 나열한다.
 * `nextCursor`가 있으면 "더 보기" 버튼으로 다음 페이지를 이어붙인다(op 상세는 범위 밖 — 요약만).
 */
export function HistoryView({ projectId }: { projectId: string }) {
  const trpc = useTRPC()
  const [cursor, setCursor] = useState<number | undefined>(undefined)
  const [items, setItems] = useState<RevisionItem[]>([])
  const [nextCursor, setNextCursor] = useState<number | null>(null)

  const list = useQuery(trpc.revision.list.queryOptions({ projectId, cursor }))

  useEffect(() => {
    if (!list.data) return
    setItems((prev) => (cursor === undefined ? list.data.items : [...prev, ...list.data.items]))
    setNextCursor(list.data.nextCursor)
  }, [list.data, cursor])

  const onMore = () => {
    if (nextCursor !== null) setCursor(nextCursor)
  }

  return (
    <div className="grid max-h-96 gap-2 overflow-y-auto">
      {list.isError && (
        <LoadError message={list.error.message} onRetry={() => void list.refetch()} />
      )}
      {list.isLoading && items.length === 0 && <Loading />}
      {!list.isLoading && items.length === 0 && !list.isError && (
        <Text as="p" color="muted">
          아직 이력이 없습니다
        </Text>
      )}
      <List divider wrap>
        {items.map((item) => (
          <ListItem
            key={item.seq}
            title={`#${item.seq} ${item.summary}`}
            action={<SourceBadge source={item.source} />}
          >
            {item.actorName} · {formatCreatedAt(item.createdAt)}
          </ListItem>
        ))}
      </List>
      {nextCursor !== null && (
        <Button
          size="sm"
          color="neutral"
          label="더 보기"
          className="justify-self-center"
          loading={list.isFetching}
          disabledMode="aria"
          onClick={onMore}
        />
      )}
    </div>
  )
}
