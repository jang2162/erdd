import { TRPCError } from '@trpc/server'
import { ZodError } from 'zod'

/** 같은 오류 코드를 더 나누는 고정 이름. 밖에서 읽으므로 한번 내면 바꾸지 않는다. */
export type Reason =
  | 'revision_changed'
  | 'library_changed'
  | 'link_expired'
  | 'link_used'
  | 'password_rejected'

/** `reason` 이 붙는 오류. 문구 대신 이름으로 갈라야 하는 자리에만 쓴다. */
export class ReasonError extends TRPCError {
  readonly reason: Reason | undefined
  /** 개발자가 읽을 원문. 사용자에게 보일 문구는 `message` 다. */
  readonly detail: string | undefined

  constructor({
    reason,
    detail,
    ...opts
  }: ConstructorParameters<typeof TRPCError>[0] & {
    reason?: Reason | undefined
    detail?: string | undefined
  }) {
    super(opts)
    this.reason = reason
    this.detail = detail
  }
}

/** 틀린 값이 있는 자리. zod 의 문구는 영어이고 개발자용이라 사용자에게는 자리만 알린다. */
const fieldsOf = (error: ZodError): string =>
  [...new Set(error.issues.map((issue) => issue.path.join('.')).filter(Boolean))].join(', ')

export function invalidMessage(head: string, error: ZodError): string {
  const fields = fieldsOf(error)
  return fields === '' ? head : `${head} 확인할 값: ${fields}`
}

/** 입력 검증에 걸린 오류의 문구. tRPC 는 zod 의 JSON 을 그대로 `message` 로 싣는다. 그 밖의 오류면 undefined. */
export const inputMessage = (error: TRPCError): string | undefined =>
  error.code === 'BAD_REQUEST' && error.cause instanceof ZodError
    ? invalidMessage('입력한 값이 올바르지 않습니다.', error.cause)
    : undefined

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

export type Problem = {
  code: string
  reason?: Reason
  detail?: string
  requestId: string | null
}

/** 오류 답의 `error.data.problem`. 문구는 싣지 않는다 — `error.message` 에 있다. */
export function toProblem(error: TRPCError, requestId: string | null): Problem {
  const { reason, detail } =
    error instanceof ReasonError
      ? error
      : { reason: undefined, detail: error.cause instanceof ZodError ? error.message : undefined }
  return {
    code: CODES[error.code] ?? 'bad_request',
    ...(reason === undefined ? {} : { reason }),
    ...(detail === undefined ? {} : { detail }),
    requestId,
  }
}
