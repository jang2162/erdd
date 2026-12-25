import { TRPCError } from '@trpc/server'
import { describe, expect, it } from 'vitest'
import { ReasonError, toProblem } from './errors.js'
import { assertLive, LinkDeadError } from './services/one-time-token.js'

const caught = (work: () => void): TRPCError => {
  try {
    work()
  } catch (err) {
    return err as TRPCError
  }
  throw new Error('던지지 않았다')
}

describe('toProblem', () => {
  it.each([
    ['UNAUTHORIZED', 'unauthenticated'],
    ['FORBIDDEN', 'permission_denied'],
    ['NOT_FOUND', 'not_found'],
    ['CONFLICT', 'conflict'],
    ['BAD_REQUEST', 'validation_failed'],
    ['TOO_MANY_REQUESTS', 'rate_limited'],
    ['INTERNAL_SERVER_ERROR', 'internal_error'],
    ['METHOD_NOT_SUPPORTED', 'bad_request'],
  ] as const)('%s 는 %s 다', (code, expected) => {
    expect(toProblem(new TRPCError({ code }), 'r1')).toEqual({ code: expected, requestId: 'r1' })
  })

  it('나눠야 하는 오류에는 reason 이 있다', () => {
    const past = new Date(0)
    const later = new Date(Date.now() + 60_000)
    const used = caught(() => assertLive({ expiresAt: later, usedAt: past }, 'reset'))
    const expired = caught(() => assertLive({ expiresAt: past, usedAt: null }, 'reset'))
    expect(used).toBeInstanceOf(LinkDeadError)
    expect(toProblem(used, null).reason).toBe('link_used')
    expect(toProblem(expired, null).reason).toBe('link_expired')
    const moved = new ReasonError({ code: 'CONFLICT', reason: 'revision_changed' })
    expect(toProblem(moved, null)).toMatchObject({ code: 'conflict', reason: 'revision_changed' })
  })
})
