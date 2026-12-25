import { createEmptyModel, deepEqual, type Op, type ProjectModel } from '@erdd/core'
import { formatCount } from '@/lib/format'
import { requestFailure } from '@/lib/request-failure'
import { toast } from '@/lib/toast'
import { serializeMutation } from './mutation-chain.js'
import { describeOps, rebaseOps } from './rebase-ops.js'
import { useEditorStore } from './store.js'

/**
 * 서버에 닿지 못한 편집을 들고 있다가 다시 보낸다(guides/realtime.md 「보내지 못한 편집은 들고 있다가 맞춰서 보낸다」).
 *
 * 들고 있는 동안 화면의 모델은 「마지막으로 받은 서버 상태 + 내 편집」 이다. **그동안에는 실시간 op 를 얹지 않고 새 편집도 바로
 * 보내지 않는다** — 다시 보낼 때 서버의 모델을 새로 읽어 그 위에 차례로 맞춘다. 편집 없이 되맞추기만 남은 것도 여기서 한다.
 */

export type ModelState = { model: ProjectModel; seq: number }
/** 서버와 주고받는 것. 훅이 아니라 여기 맡기므로 화면을 떠나도 마저 보낸다. */
export type ModelApi = {
  read: () => Promise<ModelState>
  send: (ops: Op[], summary: string | undefined) => Promise<{ seq: number }>
  /** `seq` 뒤에 저장된 편집들. 서버가 이력을 주지 않으면(로컬 모드) null. */
  since: (seq: number) => Promise<Op[][] | null>
  /** 볼 수 없거나 고칠 수 없다는 답을 받았거나 연결이 그렇게 닫혔다. 권한을 다시 읽고, 아직 볼 수 있으면 true. */
  onDenied: () => Promise<boolean>
}

type Batch = {
  ops: Op[]
  summary: string | undefined
  /** 보냈는데 답을 받지 못했다. 이 `seq` 뒤의 이력에 있으면 저장된 것이다. */
  sentAfter: number | null
  /** 서버가 거절해 새 모델로 한 번 더 맞춰 봤다. */
  retried: boolean
  failures: number
}
type Box = {
  api: ModelApi
  batches: Batch[]
  /** 마지막으로 맡았을 때의 화면. 화면을 치운 뒤에도 무엇을 저장하지 못했는지 적으려고 든다. */
  context: ProjectModel
  attempt: number
  timer: ReturnType<typeof setTimeout> | undefined
}

const BACKOFF_MS = [1000, 2000, 4000, 8000]
/** 서버가 답은 하는데 처리하지 못하는(500) 편집을 포기하기까지. 약 20초다. */
const MAX_INTERNAL_FAILURES = 5
const boxes = new Map<string, Box>()

export const isHolding = (projectId: string): boolean => boxes.has(projectId)

/** 편집을 맡긴다. `batches` 가 비면 서버 상태로 되맞추기만 한다. */
export function hold(
  projectId: string,
  api: ModelApi,
  batches: { ops: Op[]; summary: string | undefined; sentAfter: number | null }[],
): void {
  let box = boxes.get(projectId)
  if (!box) {
    box = { api, batches: [], context: createEmptyModel(), attempt: 0, timer: undefined }
    boxes.set(projectId, box)
  }
  const s = useEditorStore.getState()
  if (s.loadedProjectId === projectId) box.context = s.model
  box.batches.push(...batches.map((b) => ({ ...b, retried: false, failures: 0 })))
  syncUnsent(projectId)
  schedule(projectId, box)
}

/** 서버 상태로 지금 되맞춘다. 닿지 못하면 맡겨 두고 이어질 때 되맞춘다. 읽는 사이 다른 프로젝트로 옮겼으면 화면은 건드리지 않는다. */
export async function resyncOrHold(
  projectId: string,
  api: ModelApi,
  stillHere: () => boolean = () => useEditorStore.getState().loadedProjectId === projectId,
): Promise<void> {
  try {
    const fresh = await api.read()
    if (stillHere()) useEditorStore.getState().resync(fresh.model, fresh.seq)
  } catch (err) {
    if (requestFailure(err) === 'denied') void api.onDenied()
    else hold(projectId, api, [])
  }
}

/** 다시 이어진 듯하다 — 기다리지 않고 지금 보낸다. */
export function retryNow(projectId: string): void {
  const box = boxes.get(projectId)
  if (!box) return
  clearTimeout(box.timer)
  box.timer = undefined
  box.attempt = 0
  void serializeMutation(() => flush(projectId, box))
}

function schedule(projectId: string, box: Box): void {
  if (box.timer !== undefined) return
  const delay = BACKOFF_MS[Math.min(box.attempt, BACKOFF_MS.length - 1)]!
  box.attempt += 1
  box.timer = setTimeout(() => {
    // 줄 밖에서 먼저 닿는지 본다 — 답이 없는 서버를 줄 안에서 기다리면 그동안 친 것이 화면에 나오지 않는다.
    box.api
      .read()
      .then(
        () => true,
        (err: unknown) => requestFailure(err) !== 'unreachable',
      )
      .then((reachable) => {
        box.timer = undefined
        if (boxes.get(projectId) !== box) return
        if (reachable) void serializeMutation(() => flush(projectId, box))
        else schedule(projectId, box)
      })
  }, delay)
}

/** 화면의 「보내지 못한 편집」 수를 지금 것으로. 프로젝트를 새로 열었을 때도 부른다. */
export function syncUnsent(projectId: string): void {
  const s = useEditorStore.getState()
  if (s.loadedProjectId === projectId) s.setUnsent(boxes.get(projectId)?.batches.length ?? null)
}

function finish(projectId: string, box: Box, state: ModelState | null): void {
  clearTimeout(box.timer)
  boxes.delete(projectId)
  if (state && useEditorStore.getState().loadedProjectId === projectId)
    useEditorStore.getState().resync(state.model, state.seq)
  syncUnsent(projectId)
}

/** 순서가 달라도 같은 편집인가. 서버의 이력은 `from` 과 `before` 를 고쳐 적으므로 결과만 본다. */
function sameEffect(a: readonly Op[], b: readonly Op[]): boolean {
  const effect = (op: Op) =>
    op.action === 'create'
      ? op.data
      : op.action === 'delete'
        ? null
        : Object.fromEntries(Object.entries(op.changes).map(([prop, c]) => [prop, c.to]))
  return (
    a.length === b.length &&
    a.every((op, i) => {
      const other = b[i]!
      return (
        op.action === other.action &&
        op.entityId === other.entityId &&
        deepEqual(effect(op), effect(other))
      )
    })
  )
}

async function flush(projectId: string, box: Box): Promise<void> {
  if (boxes.get(projectId) !== box) return
  const conflicts: Op[] = []
  const refused: { ops: Op[]; message: string }[] = []
  let state: ModelState
  const report = () => reportUnsaved(box.context, conflicts.splice(0), refused.splice(0))
  const later = () => {
    report()
    syncUnsent(projectId)
    schedule(projectId, box)
  }
  /** 읽지도 못하게 됐다. 들고 있던 것을 모두 알리고 비운다. */
  const giveUp = (err: unknown) => {
    for (const b of box.batches) refused.push({ ops: b.ops, message: messageOf(err) })
    report()
    finish(projectId, box, null)
    void box.api.onDenied()
  }

  try {
    state = await box.api.read()
  } catch (err) {
    if (requestFailure(err) === 'denied') return giveUp(err)
    return later()
  }

  while (box.batches.length > 0) {
    const batch = box.batches[0]!
    if (batch.sentAfter !== null && state.seq > batch.sentAfter) {
      let saved: Op[][] | null
      try {
        saved = await box.api.since(batch.sentAfter)
      } catch {
        return later()
      }
      if (saved?.some((ops) => sameEffect(ops, batch.ops))) {
        box.batches.shift()
        continue
      }
    }
    const next = rebaseOps(state.model, batch.ops)
    if (next.ops.length === 0) {
      conflicts.push(...next.skipped)
      box.batches.shift()
      continue
    }
    try {
      const { seq } = await box.api.send(next.ops, batch.summary)
      conflicts.push(...next.skipped)
      box.batches.shift()
      if (seq === state.seq + 1) {
        state = { model: next.model, seq }
        continue
      }
    } catch (err) {
      const failure = requestFailure(err)
      batch.failures += failure === 'internal' ? 1 : 0
      if (
        failure === 'unreachable' ||
        (failure === 'internal' && batch.failures < MAX_INTERNAL_FAILURES)
      ) {
        // 보낸 그대로를 이력에서 찾아야 하므로 맞춘 것으로 바꿔 든다.
        conflicts.push(...next.skipped)
        batch.ops = next.ops
        batch.sentAfter = state.seq
        return later()
      }
      if (failure === 'denied') {
        for (const b of box.batches.splice(0)) refused.push({ ops: b.ops, message: messageOf(err) })
        void box.api.onDenied()
      } else if (batch.retried) {
        refused.push({ ops: next.ops, message: messageOf(err) })
        conflicts.push(...next.skipped)
        box.batches.shift()
      } else batch.retried = true // 읽고 보내는 사이에 바뀌었을 수 있다
    }
    // 읽은 뒤에 남의 편집이 끼어들었거나 거절됐다 — 새로 읽는다.
    try {
      state = await box.api.read()
    } catch (err) {
      if (requestFailure(err) === 'denied') return giveUp(err)
      return later()
    }
  }
  report()
  finish(projectId, box, state)
}

const messageOf = (err: unknown): string =>
  err instanceof Error && err.message !== '' ? err.message : '변경 사항을 저장하지 못했습니다'

function reportUnsaved(
  context: ProjectModel,
  conflicts: Op[],
  refused: { ops: Op[]; message: string }[],
): void {
  if (conflicts.length > 0)
    toast.error(
      '일부 변경 사항을 저장하지 못했습니다. 연결이 끊긴 사이 다른 곳에서 먼저 변경했습니다.',
      describeOps(context, conflicts),
    )
  const byMessage = new Map<string, Op[]>()
  for (const r of refused) byMessage.set(r.message, [...(byMessage.get(r.message) ?? []), ...r.ops])
  for (const [message, ops] of byMessage)
    toast.error(
      `변경 ${formatCount(ops.length)}건을 저장하지 못했습니다. ${message}`,
      describeOps(context, ops),
    )
}

/** 테스트용: 들고 있던 것을 버린다. */
export function clearOutbox(): void {
  for (const box of boxes.values()) clearTimeout(box.timer)
  boxes.clear()
}

// 탭을 닫으면 들고 있던 편집을 잃는다. 보내지 못한 것이 있을 때만 묻는다.
if (typeof window !== 'undefined')
  window.addEventListener('beforeunload', (e) => {
    if ([...boxes.values()].some((b) => b.batches.length > 0)) e.preventDefault()
  })
