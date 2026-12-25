import { TRPCClientError } from '@trpc/client'

/**
 * 요청이 왜 실패했는가.
 * - `unreachable`: 답을 받지 못했다. **서버가 처리했는지 알 수 없다.** 다시 이어지면 다시 시도한다.
 * - `internal`: 서버가 받았지만 처리하지 못했다. 잠깐일 수 있어 몇 번은 다시 시도한다.
 * - `denied`: 로그인이 끝났거나 권한이 없다.
 * - `rejected`: 서버가 거절했다. 그대로 다시 보내도 같다.
 */
export type RequestFailure = 'unreachable' | 'internal' | 'denied' | 'rejected'

const RETRYABLE = new Set([408, 425, 429, 502, 503, 504])

/** 서버의 답이면 그 상태 코드. 프록시가 HTML 로 답한 것도 본다. 답이 없으면 undefined. */
function statusOf(err: TRPCClientError<never>): number | undefined {
  const own = (err.data as { httpStatus?: unknown } | null | undefined)?.httpStatus
  if (typeof own === 'number') return own
  const response = err.meta?.response
  return response instanceof Response && !response.ok ? response.status : undefined
}

export function requestFailure(err: unknown): RequestFailure {
  if (!(err instanceof TRPCClientError)) return 'rejected'
  const status = statusOf(err as TRPCClientError<never>)
  if (status === undefined || RETRYABLE.has(status)) return 'unreachable'
  if (status >= 500) return 'internal'
  return status === 401 || status === 403 || status === 404 ? 'denied' : 'rejected'
}
