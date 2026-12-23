import { useEffect, useMemo, useRef, useState } from 'react'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import {
  Button,
  Cell,
  Column,
  Dialog,
  Icon,
  IconButton,
  Row,
  SearchInput,
  Segment,
  SegmentedControl,
  Table,
  TableBody,
  TableHeader,
  Text,
  useConfirm,
} from '@develma/ui'
import { toast } from '@/lib/toast'
import {
  RESOURCE_KIND_LABEL,
  resourceDisplayName,
  resourceSecondaryName,
  type ResourceKind,
} from '@erdd/core'
import { useTRPC } from '@/lib/trpc'
import { formatCount } from '@/lib/format'
import { PAGE_SIZE } from '@/lib/paginate'
import { useDebouncedValue } from '@/lib/use-debounced-value'
import { libraryDomainsQueryKey, useLibraryDomains } from '@/lib/library-domains'
import { Loading, LoadError } from '@/components/load-state'
import { ResourceItemForm } from '@/components/resource-item-form'
import { Pagination } from '@/components/pagination'

export type ItemRow = {
  id: string
  kind: ResourceKind
  payload: Record<string, unknown>
  version: number
}
export type ViewedLibrary = { id: string; name: string; countsByKind: Record<ResourceKind, number> }

/** 조회 모달의 탭 순서 — 처음 열면 단어다(RESOURCE_KINDS 의 도메인 우선 순서와 다르다). */
export const VIEW_KINDS = [
  'word',
  'term',
  'domain',
  'customField',
] as const satisfies readonly ResourceKind[]

const SEARCH_DEBOUNCE_MS = 300
/** 서버 `items.page` 의 검색어 상한(zod `max(200)`). 넘기면 zod 원문이 오류로 뜨므로 입력에서 막는다. */
const SEARCH_MAX_LENGTH = 200
type TabState = { query: string; page: number }
const INITIAL_TABS: Record<ResourceKind, TabState> = {
  word: { query: '', page: 1 },
  term: { query: '', page: 1 },
  domain: { query: '', page: 1 },
  customField: { query: '', page: 1 },
}
const TARGET_LABEL: Record<string, string> = { table: '테이블', column: '컬럼' }
const TYPE_LABEL: Record<string, string> = { text: '텍스트', boolean: '불리언', select: '선택형' }

const text = (payload: Record<string, unknown>, key: string): string => {
  const value = payload[key]
  return typeof value === 'string' ? value : ''
}

/** 종류별 표 열. 첫 칸은 논리명 칸, 둘째 칸은 단어·용어의 물리명 칸이다. */
function columnsOf(kind: ResourceKind): readonly string[] {
  switch (kind) {
    case 'word':
      return ['논리명', '물리명', '영문명']
    case 'term':
      return ['논리명', '물리명', '도메인']
    case 'domain':
      return ['이름', '분류', '논리 타입']
    case 'customField':
      return ['이름', '대상', '타입']
  }
}

function cellsOf(
  kind: ResourceKind,
  payload: Record<string, unknown>,
  domainName: (id: string | null) => string,
): string[] {
  const name = resourceDisplayName(kind, payload)
  switch (kind) {
    case 'word':
      return [name, resourceSecondaryName(kind, payload) ?? '', text(payload, 'englishName')]
    case 'term':
      return [
        name,
        resourceSecondaryName(kind, payload) ?? '',
        domainName(typeof payload.domainId === 'string' ? payload.domainId : null),
      ]
    case 'domain':
      return [name, text(payload, 'category'), text(payload, 'logicalType')]
    case 'customField':
      return [
        name,
        TARGET_LABEL[text(payload, 'target')] ?? '',
        TYPE_LABEL[text(payload, 'type')] ?? '',
      ]
  }
}

/**
 * 「라이브러리 조회 — 〈이름〉」 모달. 종류별 탭마다 검색·표·페이지이고 데이터는 `items.page` 로만 받는다
 * (`items.list` 는 이 화면에서 부르지 않는다 — 16,565건을 한 번에 받지 않기 위해서다).
 * 탭별 검색어·페이지는 여기(부모)가 들고 있어 탭을 옮겨도 남는다.
 */
export function LibraryViewDialog({
  library,
  canManage,
  onClose,
  onChanged,
}: {
  library: ViewedLibrary
  canManage: boolean
  onClose: () => void
  /** 항목을 추가·수정·삭제한 뒤 — 호출부가 library.list(개수)를 무효화한다. */
  onChanged: () => Promise<unknown>
}) {
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  const confirm = useConfirm()
  const [kind, setKind] = useState<ResourceKind>('word')
  const [tabs, setTabs] = useState(INITIAL_TABS)
  const [editing, setEditing] = useState<{ kind: ResourceKind; item: ItemRow | null } | null>(null)
  const domains = useLibraryDomains(library.id, kind === 'term' || editing?.kind === 'term')
  const domainNames = useMemo(
    () => new Map((domains.data ?? []).map((d) => [d.id, d.name])),
    [domains.data],
  )
  const domainName = (id: string | null) => (id === null ? '' : (domainNames.get(id) ?? ''))

  const patchTab = (k: ResourceKind, patch: Partial<TabState>) =>
    setTabs((prev) => ({ ...prev, [k]: { ...prev[k], ...patch } }))

  // 추가·편집·삭제 뒤에는 항목 페이지·도메인 목록·라이브러리 목록(개수)을 함께 무효화한다 — 규칙은 하나다.
  const invalidate = () =>
    Promise.all([
      queryClient.invalidateQueries({
        queryKey: trpc.resource.items.page.queryKey({ libraryId: library.id }),
      }),
      queryClient.invalidateQueries({ queryKey: libraryDomainsQueryKey(library.id) }),
      onChanged(),
    ])
  const onError = (err: { message: string }) => toast.error(err.message)
  const createItem = useMutation(
    trpc.resource.items.create.mutationOptions({
      onSuccess: async () => {
        setEditing(null)
        await invalidate()
      },
      onError,
    }),
  )
  const updateItem = useMutation(
    trpc.resource.items.update.mutationOptions({
      onSuccess: async () => {
        setEditing(null)
        await invalidate()
      },
      onError,
    }),
  )
  const removeItem = useMutation(
    trpc.resource.items.remove.mutationOptions({
      onSuccess: async () => {
        await invalidate()
      },
    }),
  )

  const onRemove = (item: ItemRow) => {
    const name = resourceDisplayName(item.kind, item.payload)
    void confirm({
      tone: 'danger',
      title: `"${name}"을(를) 삭제할까요?`,
      description: '되돌릴 수 없습니다. 이미 가져간 프로젝트의 사본은 그대로 남습니다.',
      confirmLabel: '삭제',
      onConfirm: () => removeItem.mutateAsync({ itemId: item.id }),
    })
  }

  return (
    <Dialog
      title={`라이브러리 조회 — ${library.name}`}
      className="max-w-3xl"
      isOpen
      isDismissable
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <div className="grid gap-3">
        <SegmentedControl
          aria-label="항목 종류"
          value={kind}
          onChange={(value) => setKind(value as ResourceKind)}
        >
          {VIEW_KINDS.map((k) => (
            <Segment
              key={k}
              value={k}
              label={`${RESOURCE_KIND_LABEL[k]} (${formatCount(library.countsByKind[k])})`}
            />
          ))}
        </SegmentedControl>
        <KindTab
          key={kind}
          libraryId={library.id}
          kind={kind}
          state={tabs[kind]}
          canManage={canManage}
          domainName={domainName}
          onQueryChange={(query) => patchTab(kind, { query, page: 1 })}
          onPageChange={(page) => patchTab(kind, { page })}
          onAdd={() => setEditing({ kind, item: null })}
          onEdit={(item) => setEditing({ kind, item })}
          onRemove={onRemove}
        />
      </div>

      {editing && (
        <ResourceItemForm
          key={editing.item?.id ?? `new-${editing.kind}`}
          kind={editing.kind}
          payload={editing.item?.payload ?? null}
          domainOptions={domains.data ?? []}
          isPending={createItem.isPending || updateItem.isPending}
          onCancel={() => setEditing(null)}
          onSubmit={(payload) => {
            if (editing.item) updateItem.mutate({ itemId: editing.item.id, payload })
            else createItem.mutate({ libraryId: library.id, kind: editing.kind, payload })
          }}
        />
      )}
    </Dialog>
  )
}

/** 탭 하나 — 검색창(300ms 디바운스)·표·페이지. 탭을 바꾸면 다시 마운트되지만 상태는 부모가 들고 있다. */
function KindTab({
  libraryId,
  kind,
  state,
  canManage,
  domainName,
  onQueryChange,
  onPageChange,
  onAdd,
  onEdit,
  onRemove,
}: {
  libraryId: string
  kind: ResourceKind
  state: TabState
  canManage: boolean
  domainName: (id: string | null) => string
  onQueryChange: (query: string) => void
  onPageChange: (page: number) => void
  onAdd: () => void
  onEdit: (item: ItemRow) => void
  onRemove: (item: ItemRow) => void
}) {
  const trpc = useTRPC()
  const query = useDebouncedValue(state.query, SEARCH_DEBOUNCE_MS).trim()
  const result = useQuery({
    ...trpc.resource.items.page.queryOptions({
      libraryId,
      kind,
      ...(query === '' ? {} : { query }),
      offset: (state.page - 1) * PAGE_SIZE,
      limit: PAGE_SIZE,
    }),
    placeholderData: keepPreviousData,
  })
  const total = result.data?.total ?? 0
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE))

  // 마지막 쪽의 마지막 항목을 지우면 그 쪽이 빈다 — 남은 마지막 쪽으로 물러난다(빈 쪽에 갇히지 않게).
  useEffect(() => {
    if (
      result.data &&
      result.data.items.length === 0 &&
      result.data.total > 0 &&
      state.page > pageCount
    ) {
      onPageChange(pageCount)
    }
  }, [result.data, state.page, pageCount, onPageChange])

  const columns = columnsOf(kind)
  const label = RESOURCE_KIND_LABEL[kind]
  // 스크롤하는 것은 `Table` 이 제 둘레에 만드는 상자다. `Table` 이 그 `ref` 를 주지 않아 감싼 곳에서 찾는다.
  const tableRef = useRef<HTMLDivElement>(null)
  const listRef = useMemo(
    () => ({
      get current() {
        return (tableRef.current?.firstElementChild ?? null) as HTMLElement | null
      },
    }),
    [],
  )
  return (
    <div className="grid gap-2">
      <div className="flex items-center gap-2">
        <SearchInput
          className="flex-1"
          aria-label={`${label} 검색`}
          placeholder="논리명·물리명 검색"
          value={state.query}
          maxLength={SEARCH_MAX_LENGTH}
          onChange={(e) => onQueryChange(e.target.value)}
          onClear={() => onQueryChange('')}
        />
        {canManage && (
          <Button
            color="neutral"
            label="추가"
            startIcon={
              <Icon>
                <Plus />
              </Icon>
            }
            onClick={onAdd}
          />
        )}
      </div>
      {result.isError && (
        <LoadError message={result.error.message} onRetry={() => void result.refetch()} />
      )}
      {result.isPending && <Loading />}
      {result.data && result.data.total === 0 && (
        <Text as="p" color="muted">
          {query !== '' ? '검색 결과가 없습니다' : '항목이 없습니다'}
        </Text>
      )}
      {result.data && result.data.items.length > 0 && (
        <div ref={tableRef}>
          <Table aria-label={`${label} 목록`} className="max-h-[50vh]">
            <TableHeader>
              {columns.map((c, i) => (
                <Column key={c} id={c} isRowHeader={i === 0}>
                  {c}
                </Column>
              ))}
              <Column id="version">버전</Column>
              {canManage && (
                <Column id="actions">
                  <span className="sr-only">작업</span>
                </Column>
              )}
            </TableHeader>
            <TableBody>
              {result.data.items.map((raw) => {
                const item = raw as ItemRow
                const cells = cellsOf(kind, item.payload, domainName)
                const name = cells[0]!
                return (
                  <Row key={item.id} id={item.id}>
                    {cells.map((cell, i) => (
                      <Cell
                        key={columns[i]}
                        className={
                          i === 1 && (kind === 'word' || kind === 'term') ? 'font-mono' : undefined
                        }
                      >
                        {cell}
                      </Cell>
                    ))}
                    <Cell nowrap className="text-ui-muted">
                      v{item.version}
                    </Cell>
                    {canManage && (
                      <Cell align="end" nowrap>
                        <IconButton
                          size="sm"
                          label={`${name} 편집`}
                          icon={
                            <Icon>
                              <Pencil />
                            </Icon>
                          }
                          onClick={() => onEdit(item)}
                        />
                        <IconButton
                          size="sm"
                          color="danger"
                          buttonStyle="plain"
                          label={`${name} 삭제`}
                          icon={
                            <Icon>
                              <Trash2 />
                            </Icon>
                          }
                          onClick={() => onRemove(item)}
                        />
                      </Cell>
                    )}
                  </Row>
                )
              })}
            </TableBody>
          </Table>
        </div>
      )}
      <Pagination
        label={label}
        page={Math.min(state.page, pageCount)}
        pageCount={pageCount}
        total={total}
        onPageChange={onPageChange}
        listRef={listRef}
      />
    </div>
  )
}
