import { createLogger } from '@sillplate/telemetry'
import type { FastifyBaseLogger } from 'fastify'
import type { Config } from './config.js'

/** 서버의 로거. `stream` 을 주면 표준 출력 대신 거기에 쓴다. */
export const createServerLogger = (
  log: Config['log'],
  stream?: { write: (line: string) => void },
): FastifyBaseLogger => createLogger({ name: 'erdd', ...log }, stream)

/** 로그 한 줄에 싣는 오류. 값이 들어갈 수 있는 자리(매개변수, detail)는 처음부터 옮기지 않는다. */
export type SafeError = {
  name: string
  message?: string
  code?: string
  constraint?: string
  table?: string
  column?: string
  query?: string
  stack?: string[]
  cause?: SafeError
}

const text = (v: unknown): string | undefined => (typeof v === 'string' && v !== '' ? v : undefined)

/**
 * 오류를 로그에 남길 모양으로 바꾼다. **비밀번호·토큰·질의 매개변수의 값을 싣지 않는다.**
 *
 * 값이 섞여 드는 자리는 셋이다.
 * - drizzle 의 `DrizzleQueryError.message` 는 `Failed query: <SQL>\nparams: <값들>` 이다. SQL(`query`)만 싣는다 —
 *   값은 `$1` 로 남는다.
 * - PostgreSQL 의 `detail` 은 `Key (email)=(…)` 처럼 행의 값을 담는다. 22·23 부류(값이 틀림·제약 위반)는 `message` 도
 *   값을 담는다. 이 둘은 옮기지 않고 SQLSTATE 와 제약·테이블·컬럼 이름으로 가린다.
 * - `JSON.parse` 의 `SyntaxError.message` 는 본문 조각을 담는다.
 *
 * 스택은 이 앱의 `at …` 줄만 쓴다. 첫 줄은 message 의 사본이고, 라이브러리 안의 줄은 길기만 하다.
 */
export function safeError(err: unknown, depth = 0): SafeError {
  if (!(err instanceof Error)) return { name: typeof err }
  const e = err as Error & Record<string, unknown>
  const code = text(e['code'])
  const query = text(e['query'])
  const carriesValues =
    query !== undefined ||
    err instanceof SyntaxError ||
    (code !== undefined && /^2[23][0-9A-Z]{3}$/.test(code))
  const out: SafeError = {
    name: err.constructor.name,
    ...(carriesValues ? {} : { message: err.message }),
    ...(code === undefined ? {} : { code }),
    ...(query === undefined ? {} : { query }),
  }
  for (const key of ['constraint', 'table', 'column'] as const) {
    const v = text(e[key])
    if (v !== undefined) out[key] = v
  }
  const frames = (err.stack ?? '')
    .split('\n')
    .filter((line) => /^\s+at /.test(line) && !/node_modules|node:internal/.test(line))
  if (frames.length > 0) out.stack = frames.slice(0, 10).map((line) => line.trim())
  if (err.cause !== undefined && depth < 4) out.cause = safeError(err.cause, depth + 1)
  // 감싼 오류의 message 는 흔히 원인의 message 를 그대로 옮긴 것이다 — 원인이 값을 담으면 감싼 쪽도 뺀다.
  if (out.cause !== undefined && out.cause.message === undefined) delete out.message
  return out
}

/** 사용자에게 가는 예상 밖 오류의 문구. 번호로 서버 로그의 줄을 찾는다. */
export const internalErrorMessage = (requestId: string): string =>
  `서버 오류가 발생했습니다. 잠시 후 다시 시도하세요. (요청 번호: ${requestId})`

export function logInternalError(
  log: Pick<FastifyBaseLogger, 'error'>,
  err: unknown,
  at: { requestId: string; path?: string },
): void {
  log.error({ ...at, error: safeError(err) }, '예상하지 못한 오류')
}
