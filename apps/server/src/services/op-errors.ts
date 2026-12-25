import { OpApplyError, OpParseError } from '@erdd/core'
import { ReasonError } from '../errors.js'

/**
 * 모델 변경이 거절된 것을 사용자가 읽을 문장으로 옮긴다. 그 밖의 오류는 그대로 돌려준다.
 * core 의 문구(`op[0] update column …: 존재하지 않음`)는 개발자용이라 `problem.detail` 에만 싣는다.
 */
export function readableOpError(err: unknown, source: 'web' | 'cli' = 'web'): unknown {
  if (!(err instanceof OpApplyError || err instanceof OpParseError)) return err
  const why =
    err instanceof OpApplyError
      ? '다른 곳에서 먼저 변경했거나 값이 올바르지 않습니다.'
      : '보낸 내용의 형식이 올바르지 않습니다.'
  const todo =
    source === 'cli'
      ? 'erdd pull을 실행한 뒤 다시 시도하세요. 계속되면 CLI를 최신 버전으로 업데이트하세요.'
      : '새로고침한 뒤 다시 시도하세요.'
  return new ReasonError({
    code: 'BAD_REQUEST',
    message: `변경 사항을 저장하지 못했습니다. ${why} ${todo}`,
    detail: err.message,
    cause: err,
  })
}
