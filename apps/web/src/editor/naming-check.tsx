import { useMemo } from 'react'
import { Dialog, Heading, List, ListItem, SystemIcon, Text } from '@develma/ui'
import { type Warning } from '@erdd/core'
import { useEditorStore } from './store.js'
import { useWarnings } from './use-warnings.js'
import { formatCount } from '@/lib/format'

const KIND_LABEL: Record<Warning['kind'], string> = {
  'unknown-word': '미등록 단어',
  'term-mismatch': '용어 불일치',
  'too-long': '길이 초과',
  reserved: '예약어',
  'duplicate-physical': '물리명 중복(컬럼)',
  'duplicate-physical-table': '물리명 중복(테이블)',
  'type-mismatch': '타입 불일치',
  'incomplete-mapping': '매핑 불완전',
  'custom-required': '필수 항목 미입력',
  'required-empty': '필수 값 누락',
  'missing-logical-separator': '논리명 구분자 없음',
}

/** 경고가 가리키는 엔티티의 사람용 라벨(테이블/컬럼 물리명). */
function entityLabel(
  model: ReturnType<typeof useEditorStore.getState>['model'],
  w: Warning,
): string {
  if (w.scope === 'table') return model.tables[w.entityId]?.physicalName ?? '?'
  if (w.scope === 'column') {
    const c = model.columns[w.entityId]
    const t = c ? model.tables[c.tableId] : undefined
    return `${t?.physicalName ?? '?'}.${c?.physicalName ?? '?'}`
  }
  return model.relationships[w.entityId]?.name ?? '관계'
}

/**
 * 헤더의 "모델 검사": 명명 규칙 위반·경고를 종류별로 모아 보고, 클릭 시 해당 엔티티로 이동한다.
 *
 * 열림 상태는 제어형이다 — 트리거(건수 배지 포함)는 `header-tools.tsx`가 렌더한다.
 */
export function NamingCheck({
  projectId: _projectId,
  open,
  onOpenChange,
}: {
  projectId: string
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  // model은 entityLabel(model, w)이 계속 쓰므로 구독을 남긴다.
  const model = useEditorStore((s) => s.model)
  const select = useEditorStore((s) => s.select)
  const selectRelationship = useEditorStore((s) => s.selectRelationship)

  const warnings = useWarnings()
  const groups = useMemo(() => {
    const map = new Map<Warning['kind'], Warning[]>()
    for (const w of warnings) {
      const list = map.get(w.kind)
      if (list) list.push(w)
      else map.set(w.kind, [w])
    }
    return [...map.entries()]
  }, [warnings])

  const goTo = (w: Warning) => {
    if (w.scope === 'relationship') selectRelationship(w.entityId)
    else if (w.scope === 'column') {
      if (w.tableId) select(w.tableId)
    } else select(w.entityId)
    onOpenChange(false)
  }

  return (
    <Dialog title="모델 검사" size="xl" isOpen={open} onOpenChange={onOpenChange} isDismissable>
      {warnings.length === 0 && (
        <Text as="p" color="muted">
          경고가 없습니다. 명명이 규칙에 부합합니다.
        </Text>
      )}
      <div className="grid gap-4">
        {groups.map(([kind, items]) => (
          <div key={kind}>
            <Heading level={3} size="title">
              {KIND_LABEL[kind]} ({formatCount(items.length)})
            </Heading>
            <List wrap>
              {items.map((w, i) => (
                <ListItem
                  key={`${w.entityId}-${i}`}
                  onClick={() => goTo(w)}
                  icon={
                    w.severity === 'error' ? (
                      <SystemIcon name="error" className="text-ui-danger-text" />
                    ) : (
                      <SystemIcon name="warning" className="text-ui-warn-text" />
                    )
                  }
                  title={<span className="font-mono">{entityLabel(model, w)}</span>}
                >
                  {w.message}
                </ListItem>
              ))}
            </List>
          </div>
        ))}
      </div>
    </Dialog>
  )
}
