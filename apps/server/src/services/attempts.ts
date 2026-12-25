import { TRPCError } from '@trpc/server'
import { isPrivateAddress, type Admission } from '../auth/attempt-limit.js'
import type { Context } from '../context.js'
import { LinkDeadError } from './one-time-token.js'

/** 프로세스마다 한 번만 알린다. */
let warnedPrivate = false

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

/**
 * 비밀번호 비교를 시도 제한 안에서 한다. `check` 는 맞았는지를 돌려준다. 막혀 있으면 `check` 를 부르지 않는다 — DB 도 scrypt 도
 * 돌지 않아 막힌 동안의 답에서 비밀번호나 계정이 있는지를 읽을 수 없다.
 */
export async function limitPassword(
  ctx: Context,
  email: string,
  what: string,
  check: () => Promise<boolean>,
): Promise<boolean> {
  const { ip } = ctx.req
  if (!warnedPrivate && isPrivateAddress(ip)) {
    warnedPrivate = true
    ctx.req.log.warn(
      { address: ip },
      '로그인 요청의 주소가 사설 주소입니다. 프록시가 X-Forwarded-For 를 보내지 않으면 모두가 한 주소로 보입니다',
    )
  }
  const slot: Admission = ctx.limits.login.begin(email, ip)
  if (!slot.ok) reject(ctx, what, slot)
  let matched: boolean
  try {
    matched = await check()
  } catch (err) {
    slot.abandoned()
    throw err
  }
  if (matched) slot.succeeded()
  return matched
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
