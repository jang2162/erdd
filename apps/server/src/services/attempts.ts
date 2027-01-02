import { TRPCError } from '@trpc/server'
import type { Context } from '../context.js'
import { LinkDeadError } from './one-time-token.js'

/** 제한에 걸린 요청에 답한다. 로그에는 이메일을 남기지 않는다 — 번호와 주소로 찾는다. */
function reject(ctx: Context, what: string, wait: { retryAfterMs: number; scope: string }): never {
  const seconds = Math.max(1, Math.ceil(wait.retryAfterMs / 1000))
  ctx.res.header('retry-after', seconds)
  ctx.req.log.warn({ requestId: ctx.req.id, address: ctx.req.ip, scope: wait.scope }, '시도 제한')
  throw new TRPCError({
    code: 'TOO_MANY_REQUESTS',
    message: `${what} 시도가 너무 많습니다. ${Math.ceil(seconds / 60)}분 뒤에 다시 시도하세요.`,
  })
}

/** 일회용 링크를 받는 프로시저를 감싼다. 죽은 링크만 센다. */
export async function limitLinks<T>(ctx: Context, work: () => Promise<T>): Promise<T> {
  const { ip } = ctx.req
  const retryAfterMs = ctx.limits.links.blockedFor(ip)
  if (retryAfterMs > 0) reject(ctx, '링크를 확인하지 못했습니다.', { retryAfterMs, scope: 'link' })
  try {
    return await work()
  } catch (err) {
    if (err instanceof LinkDeadError) ctx.limits.links.failed(ip)
    throw err
  }
}
