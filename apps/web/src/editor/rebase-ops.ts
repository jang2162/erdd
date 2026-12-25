import {
  applyOps,
  COLLECTION_BY_KIND,
  deepEqual,
  DIFF_KIND_LABEL,
  diffModelsForDisplay,
  type Op,
  type ProjectModel,
} from '@erdd/core'

type Entity = Record<string, unknown>
type Collection = Record<string, Entity>

export type Rebased = {
  /** 지금 모델에 그대로 적용해도 되는 것. */
  ops: Op[]
  /** `ops` 를 적용한 모델. */
  model: ProjectModel
  /** 그사이 다른 곳에서 바뀌었거나 사라져 적용하지 않은 것. */
  skipped: Op[]
}

const collectionOf = (model: ProjectModel, op: Op) =>
  model[COLLECTION_BY_KIND[op.entity]] as unknown as Collection

/**
 * 옛 모델에서 만든 편집 하나를 지금 모델에 맞춘다. 보내지 못한 편집을 다시 보낼 때와 실행 취소가 같은 규칙을 쓴다.
 *
 * - **내가 본 값(`from`·`before`)이 그대로일 때만 바꾼다.** 다르면 남이 나중에 쓴 것이라 건너뛴다.
 * - 이미 그렇게 되어 있으면(내 값과 같거나, 만든 것이 있거나, 지운 것이 없다) 할 일이 없다. 건너뛴 것으로도 세지 않는다.
 * - 속성은 하나씩 본다. 도메인은 타입을 함께 정하므로 `domainId` 가 든 수정은 통째로 본다.
 * - 지우려던 것을 남이 고쳤거나, 남은 것만으로는 모델이 맞지 않으면 편집 전체를 건너뛴다. 반쪽만 지우지 않는다.
 */
export function rebaseOps(current: ProjectModel, ops: readonly Op[]): Rebased {
  const kept: Op[] = []
  const skipped: Op[] = []
  const created = new Set(ops.filter((op) => op.action === 'create').map((op) => op.entityId))
  let whole = true

  for (const op of ops) {
    const collection = collectionOf(current, op)
    const now = Object.hasOwn(collection, op.entityId) ? collection[op.entityId] : undefined
    if (op.action === 'create') {
      if (now === undefined) kept.push(op)
      continue
    }
    if (op.action === 'delete') {
      if (now === undefined) continue
      if (deepEqual(now, op.before)) kept.push(op)
      else whole = false
      continue
    }
    if (now === undefined) {
      ;(created.has(op.entityId) ? kept : skipped).push(op)
      continue
    }
    const todo = Object.entries(op.changes).filter(([prop, c]) => !deepEqual(now[prop], c.to))
    const stale = todo.filter(([prop, c]) => !deepEqual(now[prop], c.from))
    const lost = stale.length > 0 && Object.hasOwn(op.changes, 'domainId') ? todo : stale
    const fine = todo.filter((entry) => !lost.includes(entry))
    if (fine.length > 0) kept.push({ ...op, changes: Object.fromEntries(fine) })
    if (lost.length > 0) skipped.push({ ...op, changes: Object.fromEntries(lost) })
  }

  if (whole) {
    try {
      return { ops: kept, model: kept.length > 0 ? applyOps(current, kept) : current, skipped }
    } catch {
      /* 아래에서 편집 전체를 건너뛴다 */
    }
  }
  return { ops: [], model: current, skipped: [...ops] }
}

const MAX_LINES = 5

/** 적용하지 못한 편집을 사람이 읽는 목록으로. 친 글이 그대로 들어가 다시 옮겨 쓸 수 있다. `context` 는 이름을 찾을 모델이다. */
export function describeOps(context: ProjectModel, ops: readonly Op[]): string {
  const clone = (): ProjectModel =>
    Object.fromEntries(
      Object.entries(context).map(([k, v]) => [k, { ...v }]),
    ) as unknown as ProjectModel
  const before = clone()
  const after = clone()
  for (const op of ops) {
    const b = collectionOf(before, op)
    const a = collectionOf(after, op)
    if (op.action === 'create') {
      delete b[op.entityId]
      a[op.entityId] = op.data as Entity
    } else if (op.action === 'delete') {
      b[op.entityId] = op.before as Entity
      delete a[op.entityId]
    } else {
      // 이름을 찾지 못하면(그사이 지워졌다) 바꾸려던 값만 남는다.
      const base = a[op.entityId] ?? b[op.entityId] ?? {}
      const side = (key: 'from' | 'to') =>
        Object.fromEntries(Object.entries(op.changes).map(([prop, c]) => [prop, c[key]]))
      b[op.entityId] = { ...base, ...(b[op.entityId] ?? {}), ...side('from') }
      a[op.entityId] = { ...base, ...side('to') }
    }
  }
  const lines = diffModelsForDisplay(before, after).entries.map((e) => {
    const name = `${DIFF_KIND_LABEL[e.kind]} ‘${e.label}’`
    if (e.changeKind === 'added') return `${name} 추가`
    if (e.changeKind === 'removed') return `${name} 삭제`
    return `${name} ${e.fields.map((f) => `${f.label}: ${f.after || '(비움)'}`).join(', ')}`
  })
  // 좌표는 비교 목록에 나오지 않는다.
  if (lines.length === 0) return '위치 이동'
  const rest = lines.length - MAX_LINES
  return [...lines.slice(0, MAX_LINES), ...(rest > 0 ? [`외 ${rest}건`] : [])].join('\n')
}
