import { TRPCError } from '@trpc/server'
import { OpApplyError, OpParseError } from '@erdd/core'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { inputMessage, ReasonError, toProblem } from './errors.js'
import { assertLive, LinkDeadError } from './services/one-time-token.js'
import { readableOpError } from './services/op-errors.js'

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

describe('사용자가 읽을 문장', () => {
  it('모델 변경이 거절되면 할 일을 말하고, 원문은 detail 에만 있다', () => {
    const raw = 'op[0] update column 1: 존재하지 않음'
    const web = readableOpError(new OpApplyError(raw)) as TRPCError
    expect(web.message).toContain('새로고침')
    expect(web.message).not.toContain('op[')
    expect(toProblem(web, 'r')).toEqual({ code: 'validation_failed', detail: raw, requestId: 'r' })
    const cli = readableOpError(new OpParseError('op[0]: 객체가 아닙니다'), 'cli') as TRPCError
    expect(cli.message).toContain('erdd pull')
    const other = new Error('그대로')
    expect(readableOpError(other)).toBe(other)
  })

  it('입력 검증에 걸리면 zod 의 JSON 대신 틀린 자리를 말한다', () => {
    const parsed = z
      .object({ email: z.string().email(), at: z.object({ x: z.number() }) })
      .safeParse({ email: 'x', at: {} })
    const error = new TRPCError({ code: 'BAD_REQUEST', cause: parsed.error })
    expect(inputMessage(error)).toBe('입력한 값이 올바르지 않습니다. 확인할 값: email, at.x')
    expect(inputMessage(new TRPCError({ code: 'BAD_REQUEST', message: '다른 것' }))).toBeUndefined()
  })
})
