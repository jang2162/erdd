import { useCallback, useEffect, useRef } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from '@/lib/toast'
import {
  diffModels,
  invertOps,
  MAX_OPS_PER_MUTATION,
  validateModelIntegrity,
  type Op,
  type ProjectModel,
} from '@erdd/core'
import { useTRPC } from '@/lib/trpc'
import { requestFailure } from '@/lib/request-failure'
import { serializeMutation } from './mutation-chain.js'
import { hold, isHolding, resyncOrHold, retryNow, syncUnsent } from './outbox.js'
import { describeOps, rebaseOps, type Rebased } from './rebase-ops.js'
import { useModelApi } from './use-model-api.js'
import { chunkFailureMessage, chunkOps, chunkSummary } from './mutation-chunks.js'
import { useEditorStore } from './store.js'

export { serializeMutation }

// `useModelMutation` 이 서버에 반영되지 않은 채(`error`·`held`) 끝난 횟수. 로컬 저장이 자기가 기다린 편집 중 그런 것이
// 있는지를 앞뒤 값 비교로 안다 — 체인의 각 결과는 그것을 부른 쪽만 받으므로 저장이 직접 볼 수 없다.
let failedMutations = 0
export function failedMutationCount(): number {
  return failedMutations
}

/** 볼 수 없게 된 창이 다시 볼 수 있는지 묻는 간격과 기한. 역할을 바꾸려면 뺐다가 다시 넣어야 해서 곧 돌아올 수 있다. */
const RECHECK_MS = 5_000
const RECHECK_FOR_MS = 5 * 60_000

/**
 * 모델과 프로젝트 설정을 읽어 store 에 둔다. 연 뒤에 볼 수 없게 되면 store 를 비우고 `lost` 가 참이 된다.
 */
export function useModelLoader(projectId: string) {
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  const setLoaded = useEditorStore((s) => s.setLoaded)
  const setProjectConfig = useEditorStore((s) => s.setProjectConfig)
  const setPermissions = useEditorStore((s) => s.setPermissions)
  const deniedAt = useRef<number | null>(null)
  // 명명 규칙·방언은 프로젝트 설정(버전 모델 밖)이라 project.get으로 별도 로드해 store에 둔다.
  const projectQuery = useQuery(
    trpc.project.get.queryOptions(
      { projectId },
      {
        refetchInterval: () =>
          deniedAt.current !== null && Date.now() - deniedAt.current < RECHECK_FOR_MS
            ? RECHECK_MS
            : false,
      },
    ),
  )
  // 처음부터 볼 수 없는 것은 모델 쿼리의 오류로 드러난다. 여기서는 열어 둔 창만 본다.
  const lost = projectQuery.data !== undefined && requestFailure(projectQuery.error) === 'denied'
  const query = useQuery(trpc.model.get.queryOptions({ projectId }, { enabled: !lost }))
  useEffect(() => {
    deniedAt.current = lost ? Date.now() : null
    if (!lost) return
    retryNow(projectId) // 들고 있던 편집이 있으면 무엇을 저장하지 못했는지 알리고 비운다
    if (useEditorStore.getState().loadedProjectId === projectId) useEditorStore.getState().reset()
    queryClient.removeQueries({ queryKey: trpc.model.get.queryKey({ projectId }) })
  }, [lost, projectId, queryClient, trpc])
  useEffect(() => {
    if (!lost && query.data && useEditorStore.getState().loadedProjectId !== projectId) {
      setLoaded(query.data.model, query.data.seq, projectId)
      syncUnsent(projectId)
    }
  }, [query.data, setLoaded, projectId, lost])
  const couldEdit = useRef<string | null>(null)
  useEffect(() => {
    if (lost) couldEdit.current = null
    else if (projectQuery.data) {
      setProjectConfig(
        projectQuery.data.namingRules,
        projectQuery.data.dialects,
        projectQuery.data.name,
        projectQuery.data.tableOptions,
      )
      setPermissions({
        canEdit: projectQuery.data.canEdit,
        canManage: projectQuery.data.canManage,
      })
      if (couldEdit.current === projectId && !projectQuery.data.canEdit)
        toast.info('권한이 변경되어 이제 편집할 수 없습니다')
      couldEdit.current = projectQuery.data.canEdit ? projectId : null
    }
  }, [projectQuery.data, setProjectConfig, setPermissions, lost, projectId])
  return { ...query, lost, recheck: projectQuery.refetch }
}

/**
 * 모델 변경의 결과.
 * - `applied`: 서버에 반영됨.
 * - `held`: 서버에 닿지 못해 들고 있음. 화면에는 반영했고 다시 이어지면 저장한다. 저장됐다고 알리면 안 된다.
 * - `noop`: 바뀔 게 없어 아무것도 보내지 않음(사용자에게 알린 것도 없다).
 * - `error`: 거절·실패. 이미 toast.error로 사유를 알린 뒤다(프로젝트 전환 가드에 걸린 경우는 제외).
 *
 * `noop`과 `error`를 구분하지 않으면 "덮어쓰기인데 내용이 같은" 요청이 아무 반응 없이 끝난다.
 */
export type ModelMutationResult = 'applied' | 'held' | 'noop' | 'error'

/** 진행 콜백. 조각이 둘 이상일 때만 불린다 — 보내기 전 (0, n), 조각이 끝날 때마다 (i, n). */
export type MutationProgress = (done: number, total: number) => void

/** 저수준 경로의 선택지. record=true면 undo 스택에 기록. */
type SubmitOptions = { summary?: string; record: boolean; onProgress?: MutationProgress }

/** 모델 변경의 저수준 단일 경로. */
function useSubmit(projectId: string) {
  const api = useModelApi(projectId)

  return useCallback(
    async (
      producer: (model: ProjectModel) => ProjectModel,
      opts: SubmitOptions,
    ): Promise<ModelMutationResult> => {
      // mutation은 직렬화로 지연 실행될 수 있다. 프로젝트가 전환된 뒤 큐에 남은 producer가
      // 새 프로젝트의 모델을 읽거나(옛 프로젝트로 전송) 새 프로젝트 상태를 오염시키는 것을 막는다.
      if (useEditorStore.getState().loadedProjectId !== projectId) return 'error'
      // 편집 권한이 없으면 서버 왕복도 낙관적 적용도 하지 않는다. 서버가 이미 'edit' 게이트로
      // 막지만, 여기서 끊어야 낙관적 적용 → FORBIDDEN → resync 롤백으로 화면이 튀지 않는다.
      // ⚠️ 이 가드는 useSubmit 전용이다. serializeMutation이나 use-realtime에 넣으면 수신 op까지
      // 막혀 Viewer의 실시간 화면이 얼어붙는다(Viewer도 수신·presence는 정상 동작해야 한다).
      if (!useEditorStore.getState().canEdit) {
        toast.error('이 프로젝트를 편집할 권한이 없습니다')
        return 'error'
      }
      const store = useEditorStore.getState()
      const current = store.model
      let next: ProjectModel
      try {
        next = producer(current)
      } catch (err) {
        toast.error(err instanceof Error ? err.message : '변경 사항을 적용하지 못했습니다')
        return 'error'
      }
      const ops = diffModels(current, next)
      if (ops.length === 0) return 'noop'

      const issues = validateModelIntegrity(next)
      if (issues.length > 0) {
        toast.error(issues[0]!.message)
        return 'error'
      }

      const seqBefore = store.seq
      store.setModel(next) // 낙관적
      // 모델에서 사라진 대상은 선택에서도 걷어낸다. **로컬 편집이 모델을 바꾸는 유일한 지점**이라
      // 여기 한 곳이면 툴바 삭제·undo(추가의 되돌리기)·DDL 임포트가 전부 같은 규칙을 탄다.
      // 남의 삭제 수신(use-realtime)·resync도 같은 keptSelection을 부르므로 규칙은 한 벌이다 —
      // 같은 삭제가 도착 경로에 따라 다른 결과를 내면 안 된다.
      // ⚠️ 위 `store`는 producer 실행 전에 뜬 스냅샷이다. pruneSelection이 읽어야 하는 것은
      // **지금 살아 있는** 선택이므로 반드시 getState()로 다시 집는다.
      useEditorStore.getState().pruneSelection(next)
      // 5,000건을 넘으면 diffModels 가 낸 순서 그대로 잘라 차례로 보낸다(guides/data-layer.md 「한 요청의 op
      // 상한은 …」). 서버는 조각 하나를 독립된 mutation 으로 적용하므로 각 조각까지의 중간 상태가 무결해야
      // 하고, diffModels 순서의 모든 접두사가 무결하다는 것이 이 자름이 기대는 불변식이다(core
      // diff-prefix.test.ts). 자르기 전에 op 를 재정렬·필터하지 마라. 낙관적 반영은 위에서 전체 다음 모델로
      // 한 번 했고, 전부 이 체인(serializeMutation) 안에서 보내므로 그 사이 내 다른 편집·실행 취소·실시간
      // 수신은 뒤에 줄을 선다.
      const chunks = chunkOps(ops, MAX_OPS_PER_MUTATION)
      const total = chunks.length
      const batches = chunks.map((chunk, i) => ({
        ops: chunk,
        summary: chunkSummary(opts.summary, i + 1, total),
        sentAfter: null as number | null,
      }))
      const record = () => {
        if (opts.record) useEditorStore.getState().recordEdit(ops)
      }
      // 앞서 보내지 못한 것이 있으면 그 뒤에 줄을 선다 — 먼저 보내면 서버가 옛 상태에 얹는다.
      if (isHolding(projectId)) {
        hold(projectId, api, batches)
        record()
        return 'held'
      }
      let lastSeq = seqBefore
      let interleaved = false
      let done = 0
      // 조각을 보내는 사이 다른 프로젝트로 옮겼는가. 한 번 떠났으면 돌아와도 되돌리지 않는다 — 그 사이
      // setLoaded 가 서버 상태로 새로 받았으므로 이 편집의 seq·실행 취소 기록을 얹으면 어긋난다.
      let left = false
      const stillHere = () => !left && useEditorStore.getState().loadedProjectId === projectId
      // 진행 표시는 화면 일이다 — 콜백이 던져도 낙관적 상태가 남거나 적용이 실패로 갈리지 않게 삼킨다.
      const report = (n: number) => {
        if (total <= 1) return
        try {
          opts.onProgress?.(n, total)
        } catch {
          /* 진행 표시 실패는 적용을 좌우하지 않는다 */
        }
      }
      // setLoaded가 아니라 **resync**다 — 같은 프로젝트를 서버 상태로 되맞추는 것이므로 끼어든 편집과 거절이 같은
      // 함수여야 한다. 셋이 갈린다:
      // ① 그룹 뷰: 편집 하나가 거절됐다고 그룹 뷰에서 튕기면 안 된다(setLoaded는 튕긴다).
      // ② 참여자: setLoaded는 peers를 비워, 다음 presence 프레임까지 남들의 하이라이트가 통째로 사라진다.
      // ③ 선택: **resync만 keptSelection을 탄다.** 남이 먼저 지운 테이블 때문에 내 op가 거절된 경우, setLoaded면
      //    모델에 없는 id가 선택에 남아 BulkPanel 헤더 개수와 목록이 어긋나고 유령 presence가 나간다.
      // 읽지 못하면 화면이 서버와 어긋난 채다. 맡겨 두면 다시 이어질 때 되맞춘다.
      const settle = () => resyncOrHold(projectId, api, stillHere)
      report(0)
      try {
        for (const batch of batches) {
          const { seq } = await api.send(batch.ops, batch.summary)
          // await 사이 프로젝트가 바뀌어도 남은 조각은 끝까지 옛 프로젝트로 보낸다 — ops 는 옛 모델에서 이미 다
          // 계산됐고, 나누지 않는 경로도 요청이 떠난 뒤라 서버가 편집 전체를 적용한다. 멈추면 반쪽만 서버에
          // 남는다. 다만 새 프로젝트의 store(모델·seq·실행 취소·선택)는 건드리지 않는다.
          if (!stillHere()) left = true
          // 내 조각이 서버 락에 대기하는 동안 다른 사용자의 revision 이 끼어들었다. 남은 조각은 계속 보낸다 —
          // 조각은 op 단위로 적용되고, 남의 편집과 겹쳐 거절되면 아래 catch 의 중간 실패로 간다.
          if (seq !== lastSeq + 1) interleaved = true
          lastSeq = seq
          done += 1
          report(done)
        }
        if (!stillHere()) return 'error'
        if (interleaved) {
          // 끼어든 op 는 use-realtime 의 seq 체인에서 "이미 지나간 것"으로 오인돼 버려지므로,
          // 낙관적 로컬 상태를 버리고 서버의 최신 모델로 통째 되맞춘다.
          await settle()
        } else {
          useEditorStore.getState().setSeq(lastSeq)
        }
        // 조각이 몇 개였든 편집 1건 = 실행 취소 1회다 — 전체 Op[] 하나를 기록한다. 실행 취소·다시 실행은 그
        // 역연산을 이 경로로 다시 보내므로 역시 조각으로 나뉘어 간다.
        record()
        return 'applied'
      } catch (err) {
        const failure = requestFailure(err)
        if (failure === 'unreachable' || failure === 'internal') {
          // 답을 받지 못했다. 서버가 저장했는지도 모른다. 되돌리지 않고 들고 있다가 이어지면 맞춰서 보낸다.
          const rest = batches.slice(done)
          rest[0]!.sentAfter = lastSeq
          hold(projectId, api, rest)
          if (stillHere()) record()
          return 'held'
        }
        if (failure === 'denied') void api.onDenied()
        // 첫 조각의 실패는 지금의 단일 실패와 같다. 중간 실패는 원자적이지 않다 — 앞 조각은 서버에 남는다.
        // 반쯤 들어간 편집을 「한 번에 되돌리기」로 기록하지 않는다(되돌릴 op 가 서버 상태와 어긋난다).
        // 아래 resync 가 실행 취소 기록을 비운다.
        toast.error(
          chunkFailureMessage(
            done,
            total,
            err instanceof Error ? err.message : '변경 사항을 저장하지 못했습니다',
          ),
          // 되맞추면 친 값이 화면에서 사라진다. 다시 옮겨 쓸 수 있게 알림에 남긴다.
          describeOps(
            next,
            batches.slice(done).flatMap((b) => b.ops),
          ),
        )
        // 떠난 뒤 남은 조각이 실패해도 이 토스트는 띄운다 — 옛 프로젝트에 반쪽이 남았다는 유일한 알림이다.
        // 여전히 이 프로젝트를 보고 있을 때만 서버 상태로 복구한다(다른 프로젝트 화면 덮어쓰기 방지).
        if (stillHere()) await settle()
        return 'error'
      }
    },
    [projectId, api],
  )
}

/**
 * 모델 변경의 표준 진입점. 결과(ModelMutationResult)를 그대로 돌려주므로, 완료 토스트를 띄우는
 * 호출부는 반드시 await해서 `applied`일 때만 알려야 한다(서버 거절 뒤 "성공" 토스트 방지).
 * `noop`은 사용자에게 아무것도 알리지 않은 상태라 호출부가 직접 안내해야 한다.
 * 결과를 쓰지 않는 호출부는 지금처럼 void로 흘려보내면 된다.
 */
export function useModelMutation(projectId: string) {
  const submit = useSubmit(projectId)
  return useCallback(
    (
      producer: (model: ProjectModel) => ProjectModel,
      opts?: { summary?: string; onProgress?: MutationProgress },
    ): Promise<ModelMutationResult> =>
      serializeMutation(async () => {
        const r = await submit(producer, {
          summary: opts?.summary,
          onProgress: opts?.onProgress,
          record: true,
        })
        if (r === 'error' || r === 'held') failedMutations += 1
        return r
      }),
    [submit],
  )
}

/**
 * `useModelMutation`이 돌려주는 함수의 타입. 컴포넌트 밖의 편집 헬퍼(`applyGroupMove`·
 * `createGroupWith`)가 mutate를 인자로 받으므로 여러 모듈이 이 타입을 쓴다 — 선언은 출처인
 * 여기 하나다.
 */
export type Mutate = ReturnType<typeof useModelMutation>

export function useUndoRedo(projectId: string) {
  const submit = useSubmit(projectId)
  const undoStack = useEditorStore((s) => s.undoStack)
  const redoStack = useEditorStore((s) => s.redoStack)

  /**
   * 되돌리기와 다시 실행의 한 벌. `ops` 는 지금 하려는 변경이고 `move` 는 끝난 뒤 스택을 옮긴다.
   * **내가 고친 뒤 남이 다시 고친 칸은 건드리지 않는다**(`rebaseOps`). 건너뛴 것이 있으면 알린다.
   */
  const replay = useCallback(
    async (ops: Op[], summary: string, move: (applied: Op[]) => void) => {
      let rebased: Rebased | undefined
      const r = await submit(
        (m) => {
          rebased = rebaseOps(m, ops)
          return rebased.model
        },
        { summary, record: false },
      )
      if (r === 'error' || rebased === undefined) return
      move(rebased.ops)
      if (rebased.ops.length === 0)
        toast.info(`${summary}하지 못했습니다. 그 뒤에 다른 곳에서 변경했습니다.`)
      else if (rebased.skipped.length > 0)
        toast.info(`그 뒤에 다른 곳에서 변경한 값은 그대로 두고 ${summary}했습니다`)
    },
    [submit],
  )

  const undo = useCallback(
    () =>
      serializeMutation(async () => {
        const ops = useEditorStore.getState().undoStack.at(-1)
        if (!ops) return
        await replay(invertOps(ops), '실행 취소', (applied) =>
          useEditorStore.getState().moveUndoToRedo(invertOps(applied)),
        )
      }),
    [replay],
  )

  const redo = useCallback(
    () =>
      serializeMutation(async () => {
        const ops = useEditorStore.getState().redoStack.at(-1)
        if (!ops) return
        await replay(ops, '다시 실행', (applied) =>
          useEditorStore.getState().moveRedoToUndo(applied),
        )
      }),
    [replay],
  )

  return { undo, redo, canUndo: undoStack.length > 0, canRedo: redoStack.length > 0 }
}
