import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Dialog, Heading, List, ListItem, Segment, SegmentedControl, Text } from '@develma/ui'
import { useTRPC } from '@/lib/trpc'
import { useEditorStore } from './store.js'
import { ResourceResyncTab } from './resource-resync-tab.js'
import { ResourcePromoteTab } from './resource-promote-tab.js'
import { formatCount } from '@/lib/format'
import { Loading, LoadError } from '@/components/load-state'

export type LibraryRow = {
  id: string
  scope: 'global' | 'org'
  orgId: string | null
  name: string
  description: string
  itemCount: number
  canWrite: boolean
}

type Tab = 'resync' | 'promote'

/**
 * 헤더의 "공용 리소스". 두 방향을 탭으로 나눈다.
 * - 가져오기: 라이브러리 → 프로젝트(최초 가져오기 = 전 항목이 신규인 재동기화)
 * - 조직으로 승격: 프로젝트 → 라이브러리(쓰기 권한이 있는 라이브러리에만)
 */
export function ResourcePanel({
  projectId,
  open,
  onOpenChange,
}: {
  projectId: string
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const trpc = useTRPC()
  const canEdit = useEditorStore((s) => s.canEdit)
  const [tab, setTab] = useState<Tab>('resync')
  const [libraryId, setLibraryId] = useState<string | null>(null)

  const libraries = useQuery(trpc.resource.library.listForProject.queryOptions({ projectId }))
  const rows = (libraries.data ?? []) as LibraryRow[]
  // 승격 탭에는 쓸 수 있는 라이브러리(직접 승격)와 이 조직의 라이브러리(요청)가 보인다.
  // 전역은 쓰기 권한이 있을 때만 — 요청 대상이 아니다.
  const visible =
    tab === 'promote' ? rows.filter((row) => row.canWrite || row.scope === 'org') : rows
  const library = visible.find((row) => row.id === libraryId) ?? null
  const canPromote = canEdit && rows.some((row) => row.canWrite || row.scope === 'org')

  // 탭을 옮길 때 그 탭에서 못 쓰는 라이브러리 선택은 버린다.
  const switchTab = (next: Tab) => {
    setTab(next)
    if (
      next === 'promote' &&
      libraryId !== null &&
      !rows.some((row) => row.id === libraryId && (row.canWrite || row.scope === 'org'))
    ) {
      setLibraryId(null)
    }
  }

  return (
    <Dialog
      title="공용 리소스"
      className="max-w-3xl"
      isOpen={open}
      onOpenChange={onOpenChange}
      isDismissable
    >
      <div className="grid gap-3">
        {canPromote && (
          <SegmentedControl
            aria-label="공용 리소스 방향"
            value={tab}
            onChange={(value) => switchTab(value as Tab)}
          >
            <Segment value="resync">가져오기</Segment>
            <Segment value="promote">조직으로 승격</Segment>
          </SegmentedControl>
        )}
        <div className="grid gap-3 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)]">
          <div className="grid content-start gap-1">
            <Heading level={3} size="title">
              라이브러리
            </Heading>
            {libraries.isError && (
              <LoadError
                message={libraries.error.message}
                onRetry={() => void libraries.refetch()}
              />
            )}
            {libraries.isPending && <Loading />}
            {!libraries.isError && !libraries.isPending && visible.length === 0 && (
              <Text as="p" color="muted">
                사용할 수 있는 라이브러리가 없습니다
              </Text>
            )}
            <List wrap>
              {visible.map((lib) => (
                <ListItem
                  key={lib.id}
                  title={lib.name}
                  isCurrent={libraryId === lib.id}
                  onClick={() => setLibraryId(lib.id)}
                >
                  {lib.scope === 'global' ? '전역' : '조직'} · 항목 {formatCount(lib.itemCount)}개
                </ListItem>
              ))}
            </List>
          </div>

          <div className="grid max-h-[60vh] content-start gap-4 overflow-y-auto">
            {library === null && (
              <Text as="p" color="muted">
                {tab === 'resync'
                  ? '라이브러리를 선택하면 가져올 항목과 갱신 내역을 보여줍니다.'
                  : '올릴 라이브러리를 선택하면 승격할 항목을 보여줍니다.'}
              </Text>
            )}
            {library !== null && tab === 'resync' && (
              <ResourceResyncTab projectId={projectId} library={library} />
            )}
            {library !== null && tab === 'promote' && (
              <ResourcePromoteTab projectId={projectId} library={library} />
            )}
          </div>
        </div>
      </div>
    </Dialog>
  )
}
