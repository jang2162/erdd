import { TRPCError } from '@trpc/server'

/** 같은 오류 코드를 더 나누는 고정 이름. 밖에서 읽으므로 한번 내면 바꾸지 않는다. */
export type Reason = 'revision_changed' | 'library_changed' | 'link_expired' | 'link_used'

/** `reason` 이 붙는 오류. 문구 대신 이름으로 갈라야 하는 자리에만 쓴다. */
export class ReasonError extends TRPCError {
  readonly reason: Reason | undefined

  constructor({
    reason,
    ...opts
  }: ConstructorParameters<typeof TRPCError>[0] & { reason?: Reason | undefined }) {
    super(opts)
    this.reason = reason
  }
}

/** tRPC 의 코드를 sillplate 서비스가 함께 쓰는 이름(ADR-0006 「상태 코드와 공통 `code`」)으로 옮긴다. */
const CODES: Partial<Record<TRPCError['code'], string>> = {
  UNAUTHORIZED: 'unauthenticated',
  FORBIDDEN: 'permission_denied',
  NOT_FOUND: 'not_found',
  CONFLICT: 'conflict',
  BAD_REQUEST: 'validation_failed',
  TOO_MANY_REQUESTS: 'rate_limited',
  INTERNAL_SERVER_ERROR: 'internal_error',
}

export type Problem = { code: string; reason?: Reason; requestId: string | null }

/** 오류 답의 `error.data.problem`. 문구는 싣지 않는다 — `error.message` 에 있다. */
export function toProblem(error: TRPCError, requestId: string | null): Problem {
  const reason = error instanceof ReasonError ? error.reason : undefined
  return {
    code: CODES[error.code] ?? 'bad_request',
    ...(reason === undefined ? {} : { reason }),
    requestId,
  }
}
