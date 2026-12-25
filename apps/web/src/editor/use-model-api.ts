import { useMemo } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { Op } from '@erdd/core'
import { useTRPC, useTRPCClient } from '@/lib/trpc'
import { requestFailure } from '@/lib/request-failure'
import type { ModelApi } from './outbox.js'

/** 답이 없는 연결을 기다리는 상한. 넘으면 저장됐는지 모르는 것으로 다룬다. 큰 가져오기 한 묶음(5,000건)보다 길다. */
const SEND_TIMEOUT_MS = 60_000
const READ_TIMEOUT_MS = 20_000
const HISTORY_PAGE = 100

/**
 * 모델을 읽고 보내는 길. 쿼리 훅을 거치지 않는다 — 다시 읽기가 실패하면 쿼리가 오류 상태가 되어 편집기가 걷히고,
 * 오프라인이면 react-query 가 요청을 세워 두어 그 뒤의 편집이 모두 줄에서 멈춘다.
 */
export function useModelApi(projectId: string): ModelApi {
  const client = useTRPCClient()
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  return useMemo(
    () => ({
      read: async () => {
        const fresh = await client.model.get.query(
          { projectId },
          { signal: AbortSignal.timeout(READ_TIMEOUT_MS) },
        )
        queryClient.setQueryData(trpc.model.get.queryKey({ projectId }), fresh)
        return fresh
      },
      send: (ops, summary) =>
        client.model.mutate.mutate(
          { projectId, ops, summary },
          { signal: AbortSignal.timeout(SEND_TIMEOUT_MS) },
        ),
      since: async (seq) => {
        const out: Op[][] = []
        let cursor: number | undefined
        try {
          for (;;) {
            const page = await client.revision.list.query({
              projectId,
              cursor,
              limit: HISTORY_PAGE,
            })
            const newer = page.items.filter((r) => r.seq > seq)
            out.push(...newer.map((r) => r.ops as Op[]))
            if (newer.length < page.items.length || page.nextCursor == null) return out
            cursor = page.nextCursor
          }
        } catch (err) {
          if (requestFailure(err) === 'unreachable') throw err
          return null
        }
      },
      onDenied: async () => {
        void queryClient.invalidateQueries({ queryKey: trpc.auth.me.queryKey() })
        try {
          await queryClient.fetchQuery(
            trpc.project.get.queryOptions({ projectId }, { retry: false, staleTime: 0 }),
          )
          return true
        } catch (err) {
          return requestFailure(err) !== 'denied'
        }
      },
    }),
    [client, trpc, queryClient, projectId],
  )
}
