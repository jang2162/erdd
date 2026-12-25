import { applyOps, type Op, type ProjectModel } from '@erdd/core'
import { mockTrpcFetch } from './trpc-mock.js'

/**
 * 테스트용: 모델 하나를 들고 있는 서버. 끊김과 「저장됐는데 답만 잃음」 을 만들 수 있다.
 * 실제 서버처럼 op 를 순서대로 적용하고 `seq` 를 올리며 이력을 남긴다.
 */
export function fakeModelServer(initial: ProjectModel, seq = 5) {
  const s = {
    model: initial,
    seq,
    down: false,
    /** 다음 변경을 저장한 뒤 답을 잃는다. */
    loseNextReply: false,
    /** 다음 변경에 이 오류로 답한다. */
    rejectNext: null as { code: number; message: string } | null,
    revisions: [] as { seq: number; ops: Op[] }[],
    sent: [] as Op[][],
    canEdit: true,
    visible: true,
    /** 다른 사람이 저장한다. */
    other(ops: Op[]) {
      s.model = applyOps(s.model, ops)
      s.seq += 1
      s.revisions.unshift({ seq: s.seq, ops })
    },
  }
  const gone = { error: { code: -32004, message: '프로젝트를 찾을 수 없습니다' } }
  mockTrpcFetch({
    'model.get': () => {
      if (s.down) return { offline: true }
      return s.visible ? { data: { model: s.model, seq: s.seq } } : gone
    },
    'project.get': () => {
      if (s.down) return { offline: true }
      return s.visible ? { data: { canEdit: s.canEdit, canManage: false, dialects: [] } } : gone
    },
    'revision.list': () => (s.down ? { offline: true } : { data: { items: s.revisions } }),
    'model.mutate': (input) => {
      if (s.down) return { offline: true }
      if (!s.visible) return gone
      if (s.rejectNext) {
        const error = s.rejectNext
        s.rejectNext = null
        return { error }
      }
      const { ops } = input as { ops: Op[] }
      s.sent.push(ops)
      try {
        s.other(ops)
      } catch (err) {
        return { error: { code: -32600, message: (err as Error).message } }
      }
      if (s.loseNextReply) {
        s.loseNextReply = false
        return { offline: true }
      }
      return { data: { seq: s.seq } }
    },
  })
  return s
}
