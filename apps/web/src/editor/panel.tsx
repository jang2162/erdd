import type { ReactNode } from 'react'
import { Heading } from '@develma/ui'
import { DeleteButton } from '@/components/icon-buttons'

/** 우측 편집 패널의 틀. 폭과 스크롤을 갖는다. */
export function Panel({ children }: { children: ReactNode }) {
  return (
    <aside className="w-80 shrink-0 overflow-y-auto border-l border-ui-border bg-ui-card p-4">
      {children}
    </aside>
  )
}

/** 패널의 제목 줄. 지우는 단추는 편집 권한이 있을 때만 준다. */
export function PanelHeader({
  title,
  badge,
  onDelete,
}: {
  title: string
  badge?: ReactNode
  onDelete?: () => void
}) {
  return (
    <div className="mb-3 flex min-h-7 items-center justify-between">
      <div className="flex items-center gap-2">
        <Heading level={3} size="title">
          {title}
        </Heading>
        {badge}
      </div>
      {onDelete && <DeleteButton label={`${title} 삭제`} onClick={onDelete} />}
    </div>
  )
}
