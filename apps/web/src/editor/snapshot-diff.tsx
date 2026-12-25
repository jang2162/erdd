import { useMemo, useState } from 'react'
import { Download } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { Button, Field, NativeSelect, Text } from '@develma/ui'
import { toast } from '@/lib/toast'
import {
  CHANGE_KIND_LABEL,
  DIFF_KIND_LABEL,
  buildChangeSheet,
  createEmptyModel,
  diffModelsForDisplay,
  type DiffEntry,
  type ProjectModel,
} from '@erdd/core'
import { useTRPC } from '@/lib/trpc'
import { formatCount, formatCreatedAt } from '@/lib/format'
import { icon } from '@/components/icon'
import { Loading, LoadError } from '@/components/load-state'
import { useEditorStore } from './store.js'
import { downloadExcelWorkbook } from './excel-file.js'

/** 'current'는 편집 중인 모델, 그 외는 스냅샷 id. */
type Side = 'current' | string

/** 스냅샷 jsonb는 zod 파싱을 거치지 않는다 — 복원 경로와 같은 방식으로 누락 컬렉션을 보충한다. */
function normalize(model: unknown): ProjectModel {
  return { ...createEmptyModel(), ...(model as Partial<ProjectModel>) }
}

/**
 * 클릭 이동이 실제로 되는지 — 종류뿐 아니라 "현재 편집 모델"에 이 엔티티가
 * 실제로 해석되는지까지 본다. 이동은 항상 현재 모델의 캔버스로 가므로, 종류만
 * 보고 버튼을 만들면 기본 뷰(기준=스냅샷, 비교=현재)에서 removed 테이블처럼
 * 현재 모델에 없는 대상을 클릭했을 때 다이얼로그만 닫히는 dead end가 된다.
 * removed 컬럼이라도 소속 테이블이 살아 있으면 여전히 유효한 이동이다.
 */
function isNavigable(e: DiffEntry, currentModel: ProjectModel): boolean {
  if (e.kind === 'relationship') return e.entityId in currentModel.relationships
  if (e.kind === 'table' || e.kind === 'column' || e.kind === 'index') {
    return (e.parentTableId ?? e.entityId) in currentModel.tables
  }
  return false
}

/** 헤더 "버전"의 비교 섹션: 두 시점을 골라 변경 목록을 보고 변경분 정의서를 내보낸다. */
export function SnapshotDiff({
  projectId,
  onNavigate,
}: {
  projectId: string
  onNavigate: () => void
}) {
  const trpc = useTRPC()
  const currentModel = useEditorStore((s) => s.model)
  const select = useEditorStore((s) => s.select)
  const selectRelationship = useEditorStore((s) => s.selectRelationship)

  const list = useQuery(trpc.snapshot.list.queryOptions({ projectId }))
  const items = list.data?.items ?? []

  const [base, setBase] = useState<Side | null>(null)
  const [target, setTarget] = useState<Side>('current')
  // 기본값: 기준=최근 스냅샷. 목록이 늦게 오므로 첫 렌더 이후에 정해진다.
  const effectiveBase: Side | null = base ?? items[0]?.id ?? null

  const baseSnap = useQuery(
    trpc.snapshot.get.queryOptions(
      { projectId, snapshotId: effectiveBase ?? '' },
      { enabled: effectiveBase !== null && effectiveBase !== 'current' },
    ),
  )
  const targetSnap = useQuery(
    trpc.snapshot.get.queryOptions(
      { projectId, snapshotId: target },
      { enabled: target !== 'current' },
    ),
  )

  const labelOfSide = (side: Side | null): string =>
    side === null
      ? ''
      : side === 'current'
        ? '현재'
        : (items.find((i) => i.id === side)?.name ?? '?')

  const baseModel =
    effectiveBase === 'current'
      ? currentModel
      : baseSnap.data
        ? normalize(baseSnap.data.model)
        : null
  const targetModel =
    target === 'current' ? currentModel : targetSnap.data ? normalize(targetSnap.data.model) : null

  const diff = useMemo(
    () => (baseModel && targetModel ? diffModelsForDisplay(baseModel, targetModel) : null),
    [baseModel, targetModel],
  )

  const onClickEntry = (e: DiffEntry) => {
    if (!isNavigable(e, currentModel)) return
    if (e.kind === 'relationship') selectRelationship(e.entityId)
    else select(e.parentTableId ?? e.entityId)
    onNavigate()
  }

  const onDownload = () => {
    if (!diff) return
    const sheet = buildChangeSheet(diff, {
      baseLabel: labelOfSide(effectiveBase),
      targetLabel: labelOfSide(target),
    })
    void downloadExcelWorkbook([sheet], 'erdd_변경분정의서.xlsx').catch(() =>
      toast.error('변경분 정의서를 다운로드하지 못했습니다'),
    )
  }

  if (list.isPending) return <Loading />
  if (list.isError) {
    return (
      <LoadError message="스냅샷 목록을 불러오지 못했습니다" onRetry={() => void list.refetch()} />
    )
  }
  if (items.length === 0) {
    return (
      <Text as="p" color="muted">
        비교할 스냅샷이 없습니다
      </Text>
    )
  }

  const options: { value: Side; label: string }[] = [
    { value: 'current', label: '현재' },
    ...items.map((i) => ({ value: i.id, label: `${i.name} (${formatCreatedAt(i.createdAt)})` })),
  ]
  const loadFailed = baseSnap.isError || targetSnap.isError
  const loading =
    (baseSnap.isPending && effectiveBase !== 'current') ||
    (targetSnap.isPending && target !== 'current')

  return (
    <div className="grid gap-3">
      <div className="grid gap-2 sm:grid-cols-2">
        <Field label="기준">
          <NativeSelect
            value={effectiveBase ?? 'current'}
            onChange={(e) => setBase(e.target.value)}
          >
            {options.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="비교">
          <NativeSelect value={target} onChange={(e) => setTarget(e.target.value)}>
            {options.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </NativeSelect>
        </Field>
      </div>

      {effectiveBase === target && (
        <Text as="p" color="muted">
          서로 다른 시점을 선택하세요
        </Text>
      )}
      {loadFailed && (
        <LoadError
          message="스냅샷을 불러오지 못했습니다"
          onRetry={() => {
            if (baseSnap.isError) void baseSnap.refetch()
            if (targetSnap.isError) void targetSnap.refetch()
          }}
        />
      )}
      {loading && !loadFailed && <Loading />}

      {diff && !loadFailed && (
        <>
          <div className="flex items-center justify-between gap-2">
            <p>
              {(
                [
                  ['추가', diff.counts.added],
                  ['삭제', diff.counts.removed],
                  ['변경', diff.counts.changed],
                ] as const
              )
                .filter(([, n]) => n > 0)
                .map(([label, n]) => `${label} ${formatCount(n)}`)
                .join(' · ')}
            </p>
            <Button
              size="sm"
              color="neutral"
              label="변경분 정의서"
              startIcon={icon(Download)}
              disabled={diff.entries.length === 0}
              onClick={onDownload}
            />
          </div>
          {diff.entries.length === 0 ? (
            <Text as="p" color="muted">
              변경된 항목이 없습니다
            </Text>
          ) : (
            <ul className="grid max-h-96 gap-1 overflow-y-auto text-[length:var(--ui-text-sub)]">
              {diff.entries.map((e) => (
                <li
                  key={`${e.kind}-${e.entityId}`}
                  className="rounded-ui border border-ui-border p-2"
                >
                  <div className="flex items-center gap-1.5">
                    <span className="text-ui-muted">{DIFF_KIND_LABEL[e.kind]}</span>
                    {isNavigable(e, currentModel) ? (
                      <Button
                        size="sm"
                        color="primary"
                        buttonStyle="plain"
                        sizing="compact"
                        className="font-mono"
                        label={e.label}
                        onClick={() => onClickEntry(e)}
                      />
                    ) : (
                      <span className="font-mono font-medium">{e.label}</span>
                    )}
                    <span className="ml-auto">{CHANGE_KIND_LABEL[e.changeKind]}</span>
                  </div>
                  {e.fields.length > 0 && (
                    <ul className="mt-1 grid gap-0.5 text-ui-muted">
                      {e.fields.map((f) => (
                        <li key={f.field}>
                          {f.label}: {f.before || '(없음)'} → {f.after || '(없음)'}
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  )
}
