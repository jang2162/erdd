import { useMemo, useRef, useState } from 'react'
import { Plus } from 'lucide-react'
import { Button, Dialog, Heading, List, ListItem, SearchInput, Text } from '@develma/ui'
import { type Domain } from '@erdd/core'
import { useEditorStore } from './store.js'
import { useDeleteWithUndo } from './use-delete-with-undo.js'
import { removeDomain, usageOf } from './domain-edits.js'
import { DomainEditDialog } from './domain-edit-dialog.js'
import { formatCount } from '@/lib/format'
import { useListPage } from '@/lib/use-list-page'
import { icon } from '@/components/icon'
import { DeleteButton, EditButton } from '@/components/icon-buttons'
import { Pagination } from '@/components/pagination'

const UNCATEGORIZED = '미분류'
/** 검색 칸 — 서버 `items.page` 의 도메인 검색과 같다(이름). */
const DOMAIN_FIELDS = (d: Domain) => [d.name]

function groupByCategory(domains: readonly Domain[]): [string, Domain[]][] {
  const map = new Map<string, Domain[]>()
  for (const d of domains) {
    const key = d.category ?? UNCATEGORIZED
    const list = map.get(key)
    if (list) list.push(d)
    else map.set(key, [d])
  }
  return [...map.entries()].sort(([a], [b]) => a.localeCompare(b))
}

/**
 * 헤더의 "도메인": 공통 컬럼 도메인(타입·기본값·허용값 재사용 단위)의 목록·추가·편집·삭제.
 *
 * 열림 상태는 제어형이다 — 트리거는 `header-tools.tsx`가 렌더한다.
 * 목록은 분류 → 이름 순으로 편 뒤 거르고 50건씩 자른다. 묶음 제목은 그 쪽에 나온 분류만 그린다.
 */
export function DomainPanel({
  projectId,
  open,
  onOpenChange,
}: {
  projectId: string
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const model = useEditorStore((s) => s.model)
  const canEdit = useEditorStore((s) => s.canEdit)
  const remove = useDeleteWithUndo(projectId)
  const [editing, setEditing] = useState<Domain | null>(null)
  const [editorOpen, setEditorOpen] = useState(false)

  const ordered = useMemo(
    () =>
      groupByCategory(
        Object.values(model.domains).sort((a, b) => a.name.localeCompare(b.name)),
      ).flatMap(([, items]) => items),
    [model.domains],
  )
  const list = useListPage(ordered, DOMAIN_FIELDS)
  const listRef = useRef<HTMLDivElement>(null)
  const groups = groupByCategory(list.view.rows)

  const onAdd = () => {
    setEditing(null)
    setEditorOpen(true)
  }
  const onEdit = (d: Domain) => {
    setEditing(d)
    setEditorOpen(true)
  }
  const onRemove = (d: Domain) => {
    void remove((m) => removeDomain(m, d.id), {
      summary: '도메인 삭제',
      title: `도메인 「${d.name}」을(를) 삭제했습니다`,
    })
  }

  return (
    <>
      <Dialog title="도메인" size="xl" isOpen={open} onOpenChange={onOpenChange} isDismissable>
        <div className="grid gap-3">
          <div className="flex items-center justify-between gap-2">
            <Text as="p" color="muted">
              공통 컬럼 타입·기본값·허용값을 재사용 단위로 관리합니다
            </Text>
            {canEdit && <Button label="도메인 추가" startIcon={icon(Plus)} onClick={onAdd} />}
          </div>
          {ordered.length > 0 && (
            <SearchInput
              aria-label="도메인 검색"
              placeholder="이름 검색"
              value={list.query}
              onChange={(e) => list.setQuery(e.target.value)}
              onClear={() => list.setQuery('')}
            />
          )}
          <div ref={listRef} className="grid max-h-96 gap-4 overflow-y-auto">
            {ordered.length === 0 && (
              <Text as="p" color="muted">
                아직 도메인이 없습니다
              </Text>
            )}
            {ordered.length > 0 && list.view.total === 0 && (
              <Text as="p" color="muted">
                검색 결과가 없습니다
              </Text>
            )}
            {groups.map(([category, items]) => (
              <div key={category}>
                <Heading level={3} size="title">
                  {category}
                </Heading>
                <List divider>
                  {items.map((d) => {
                    const usage = usageOf(model, d.id).length
                    return (
                      <ListItem
                        key={d.id}
                        title={d.name}
                        action={
                          <>
                            {usage > 0 && (
                              <Text size="xs" color="muted">
                                사용처 {formatCount(usage)}개
                              </Text>
                            )}
                            {canEdit && (
                              <span className="flex">
                                <EditButton label={`${d.name} 편집`} onClick={() => onEdit(d)} />
                                <DeleteButton
                                  label={`${d.name} 삭제`}
                                  isDisabled={usage > 0}
                                  onClick={() => onRemove(d)}
                                />
                              </span>
                            )}
                          </>
                        }
                      >
                        <span className="font-mono">{d.logicalType}</span>
                      </ListItem>
                    )
                  })}
                </List>
              </div>
            ))}
          </div>
          <Pagination
            label="도메인"
            page={list.view.page}
            pageCount={list.view.pageCount}
            total={list.view.total}
            onPageChange={list.setPage}
            listRef={listRef}
          />
        </div>
      </Dialog>
      {editorOpen && (
        <DomainEditDialog
          key={editing?.id ?? 'new'}
          projectId={projectId}
          domain={editing}
          open={editorOpen}
          onOpenChange={setEditorOpen}
        />
      )}
    </>
  )
}
