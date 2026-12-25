import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { resetDb } from '../testing/db.js'
import { createTestApp } from '../testing/helpers.js'
import { createAccount } from '../services/accounts.js'
import { addressKey, isPrivateAddress, LoginLimiter } from './attempt-limit.js'

const url = process.env.DATABASE_URL
const RULE = { windowMs: 1000, perPair: 3, perAddress: 5, maxKeys: 100 }
const A = '203.0.113.7'
const B = '198.51.100.9'

describe('LoginLimiter', () => {
  function setup(rule = RULE) {
    const clock = { now: 1_000_000 }
    return { clock, limiter: new LoginLimiter(rule, () => clock.now) }
  }
  const fail = (l: LoginLimiter, email: string, ip: string, n: number) => {
    for (let i = 0; i < n; i += 1) l.begin(email, ip)
  }

  it('한 주소에서 한 계정을 한도만큼 틀리면 막히고, 창이 지나면 풀린다', () => {
    const { limiter, clock } = setup()
    fail(limiter, 'a@t', A, 3)
    expect(limiter.begin('a@t', A)).toMatchObject({ ok: false, scope: 'pair', retryAfterMs: 1000 })
    clock.now += 1001
    expect(limiter.begin('a@t', A).ok).toBe(true)
  })

  it('남이 다른 주소에서 틀려도 주인은 로그인한다', () => {
    const { limiter } = setup()
    fail(limiter, 'a@t', A, 100)
    expect(limiter.begin('a@t', B).ok).toBe(true)
  })

  it('계정을 바꿔 가며 틀리는 주소를 막되, 그 주소에서 로그인한 적이 있는 계정은 된다', () => {
    const { limiter } = setup()
    const first = limiter.begin('owner@t', A)
    if (first.ok) first.succeeded()
    for (let i = 0; i < 5; i += 1) limiter.begin(`guess${i}@t`, A)
    expect(limiter.begin('new@t', A)).toMatchObject({ ok: false, scope: 'address' })
    expect(limiter.begin('owner@t', A).ok).toBe(true)
  })

  it('모두가 사설 주소 하나로 보여도 전부 막히지 않는다', () => {
    const { limiter } = setup()
    for (let i = 0; i < 50; i += 1) limiter.begin(`guess${i}@t`, '172.18.0.2')
    expect(limiter.begin('new@t', '172.18.0.2').ok).toBe(true)
  })

  it('성공은 앞선 실패를 지우지 않고, 성공만 거듭하는 사람은 막히지 않는다', () => {
    const { limiter } = setup()
    fail(limiter, 'a@t', A, 2)
    for (let i = 0; i < 10; i += 1) {
      const t = limiter.begin('a@t', A)
      expect(t.ok).toBe(true)
      if (t.ok) t.succeeded()
    }
    limiter.begin('a@t', A)
    expect(limiter.begin('a@t', A).ok).toBe(false)
  })

  it('새 키를 쏟아부어도 막힌 기록이 씻기지 않는다', () => {
    const { limiter } = setup({ ...RULE, maxKeys: 10 })
    fail(limiter, 'a@t', A, 3)
    for (let i = 0; i < 100; i += 1) limiter.begin(`x${i}@t`, `198.51.100.${i}`)
    expect(limiter.begin('a@t', A).ok).toBe(false)
  })

  it('주소를 읽는다', () => {
    expect(addressKey('::ffff:203.0.113.7')).toBe(A)
    expect(addressKey('2001:db8:1:2::1')).toBe(addressKey('2001:0db8:1:2:ffff::9'))
    expect(addressKey('2001:db8:1:2::1')).not.toBe(addressKey('2001:db8:1:3::1'))
    expect(
      ['10.0.0.1', '::ffff:172.18.0.2', 'fd00::1', '::1', 'unknown'].map(isPrivateAddress),
    ).not.toContain(false)
    expect([A, '2001:db8::1'].map(isPrivateAddress)).not.toContain(true)
  })
})

describe.skipIf(!url)('로그인 시도 제한 — HTTP', () => {
  let app: FastifyInstance
  const log: string[] = []
  beforeEach(async () => {
    log.length = 0
    app = await createTestApp(log)
    await resetDb(app.pgPool)
    await createAccount(app.db, {
      email: 'o@t.dev',
      name: '오너',
      password: 'password-o',
      role: 'user',
    })
  })
  afterEach(async () => {
    await app.close()
  })
  const PROXY = '172.18.0.2'
  const post = (
    path: string,
    input: unknown,
    at: { from?: string; forwarded?: string; cookie?: string } = {},
  ) =>
    app.inject({
      method: 'POST',
      url: `/trpc/${path}`,
      remoteAddress: at.from ?? PROXY,
      headers: {
        'content-type': 'application/json',
        ...(at.forwarded ? { 'x-forwarded-for': at.forwarded } : {}),
      },
      cookies: at.cookie ? { erdd_session: at.cookie } : {},
      payload: JSON.stringify(input),
    })
  const wrong = { email: 'O@t.dev ', password: 'nope' }
  const right = { email: 'o@t.dev', password: 'password-o' }

  it('10번 틀리면 429 와 Retry-After 를 주고, 프록시 뒤의 다른 사람은 로그인한다', async () => {
    const codes = await Promise.all(
      Array.from({ length: 12 }, () => post('auth.login', wrong, { forwarded: A })),
    )
    // 동시에 보내도 한도까지만 비교한다.
    expect(codes.map((r) => r.statusCode).sort()).toEqual([...Array(10).fill(401), 429, 429])
    const blocked = await post('auth.login', right, { forwarded: A })
    expect(blocked.statusCode).toBe(429)
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(800)
    expect(blocked.json().error.message).toBe(
      '로그인하지 못했습니다. 시도가 너무 많습니다. 15분 뒤에 다시 시도하세요.',
    )
    expect((await post('auth.login', right, { forwarded: B })).statusCode).toBe(200)

    const lines = log.filter((l) => l.includes('시도 제한'))
    expect(lines.length).toBeGreaterThan(0)
    expect(lines[0]).toContain(A)
    expect(lines.join()).not.toMatch(/o@t\.dev|nope|password-o/i)
  })

  it('인터넷에서 바로 온 요청의 X-Forwarded-For 는 믿지 않는다', async () => {
    for (let i = 0; i < 10; i += 1)
      await post('auth.login', wrong, { from: A, forwarded: `198.51.100.${i}` })
    const res = await post('auth.login', wrong, { from: A, forwarded: '198.51.100.99' })
    expect(res.statusCode).toBe(429)
  })

  it('훔친 세션으로 비밀번호를 맞혀 보는 것도 같은 기록에 센다', async () => {
    const cookie = (await post('auth.login', right, { forwarded: A })).cookies[0]!.value
    const guess = { currentPassword: 'nope', newPassword: 'password-new' }
    for (let i = 0; i < 10; i += 1)
      expect((await post('auth.changePassword', guess, { forwarded: A, cookie })).statusCode).toBe(
        401,
      )
    const res = await post(
      'auth.changePassword',
      { ...guess, currentPassword: 'password-o' },
      { forwarded: A, cookie },
    )
    expect(res.statusCode).toBe(429)
  })

  it.each([
    ['invitation.peek', { token: 'erdd_inv_x' }],
    ['invitation.accept', { token: 'erdd_inv_x', name: 'x', password: 'password-x' }],
    ['auth.peekReset', { token: 'erdd_rst_x' }],
    ['auth.resetPassword', { token: 'erdd_rst_x', newPassword: 'password-x' }],
  ])(
    '%s: 죽은 링크를 30번 내면 막히고, 막힌 것을 죽은 링크로 표시하지 않는다',
    async (path, input) => {
      for (let i = 0; i < 30; i += 1)
        expect((await post(path, input, { forwarded: A })).statusCode).toBe(400)
      const res = await post(path, input, { forwarded: A })
      expect(res.statusCode).toBe(429)
      expect(res.json().error.data.linkDead).toBe(false)
      expect((await post(path, input, { forwarded: B })).statusCode).toBe(400)
    },
  )
})
