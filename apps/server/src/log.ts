import { createLogger } from '@sillplate/telemetry'
import type { FastifyBaseLogger } from 'fastify'
import type { Config } from './config.js'

/**
 * 서버의 로거. `stream` 을 주면 표준 출력 대신 거기에 쓴다.
 * 로그에 실린 오류에서 값(매개변수, `detail`, 값이 섞인 문구)을 빼는 것은 core 의 로거다. **오류를 풀지 말고 그대로 넘긴다** —
 * `err.message` 로 풀어 넘기면 값이 남는다. 콘솔로 찍을 때는 `@sillplate/telemetry/error` 의 `safeError` 를 부른다.
 */
export const createServerLogger = (
  log: Config['log'],
  stream?: { write: (line: string) => void },
): FastifyBaseLogger => createLogger({ name: 'erdd', ...log }, stream)

/** 사용자에게 가는 예상 밖 오류의 문구. 번호로 서버 로그의 줄을 찾는다. */
export const internalErrorMessage = (requestId: string): string =>
  `서버 오류가 발생했습니다. 잠시 후 다시 시도하세요. (요청 번호: ${requestId})`

export function logInternalError(
  log: Pick<FastifyBaseLogger, 'error'>,
  err: unknown,
  at: { requestId: string; path?: string },
): void {
  log.error({ ...at, error: err }, '예상하지 못한 오류')
}
