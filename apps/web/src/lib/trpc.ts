import { httpBatchLink } from '@trpc/client'
import { createTRPCContext } from '@trpc/tanstack-react-query'
import { fetchOrExplain } from './request-failure'
import type { AppRouter } from '@erdd/server/src/router.js'

export const { TRPCProvider, useTRPC, useTRPCClient } = createTRPCContext<AppRouter>()

/**
 * 묶은 조회 주소의 상한. 넘으면 링크가 요청을 나눈다. 기본값은 무한이라 조회가 늘면 서버나 프록시가 거절한다.
 *
 * - 서버의 `maxParamLength`(5000)와 nginx 의 기본 요청 줄 한도(8KB)보다 짧아야 한다.
 * - 가장 긴 조회 하나(한글 200자 검색, 약 2,000자)보다 길어야 한다 — 하나가 넘으면 나누지 못하고 거절한다.
 */
export const MAX_BATCH_URL_LENGTH = 4000

export const trpcLink = () =>
  httpBatchLink<AppRouter>({
    url: '/trpc',
    maxURLLength: MAX_BATCH_URL_LENGTH,
    fetch: fetchOrExplain,
  })
