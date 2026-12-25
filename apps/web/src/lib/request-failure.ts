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

/** 서버까지 가지 못하고 프록시가 답했다(JSON 이 아니다). */
class ProxyAnswer extends Error {
  constructor(readonly status: number) {
    super(`서버가 요청을 처리하지 못했습니다. 잠시 후 다시 시도하세요. (HTTP ${status})`)
  }
}

/**
 * 답을 받지 못한 요청의 문구를 정하는 한 곳. 화면들은 `error.message` 를 그대로 보이는데, 브라우저가 주는 것은 영어이고
 * 저마다 다르다(`Failed to fetch`, `Load failed`).
 */
export const fetchOrExplain: typeof fetch = async (input, init) => {
  let res: Response
  try {
    res = await fetch(input, init)
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') throw err
    throw new Error('서버에 연결하지 못했습니다. 네트워크를 확인한 뒤 다시 시도하세요.', {
      cause: err,
    })
  }
  if (!res.ok && !res.headers.get('content-type')?.includes('json'))
    throw new ProxyAnswer(res.status)
  return res
}

/** 서버나 프록시가 답했으면 그 상태 코드. 답이 없으면 undefined. */
function statusOf(err: TRPCClientError<never>): number | undefined {
  const own = (err.data as { httpStatus?: unknown } | null | undefined)?.httpStatus
  if (typeof own === 'number') return own
  return err.cause instanceof ProxyAnswer ? err.cause.status : undefined
}

export function requestFailure(err: unknown): RequestFailure {
  if (!(err instanceof TRPCClientError)) return 'rejected'
  const status = statusOf(err as TRPCClientError<never>)
  if (status === undefined || RETRYABLE.has(status)) return 'unreachable'
  if (status >= 500) return 'internal'
  return status === 401 || status === 403 || status === 404 ? 'denied' : 'rejected'
}
