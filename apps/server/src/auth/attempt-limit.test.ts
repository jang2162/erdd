import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { resetDb } from '../testing/db.js'
import { createAccount, createTestApp } from '../testing/helpers.js'
import { addressKey, isPrivateAddress } from './attempt-limit.js'

const url = process.env.DATABASE_URL
const A = '203.0.113.7'
const B = '198.51.100.9'

describe('링크 시도 제한', () => {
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

describe.skipIf(!url)('시도 제한 — HTTP', () => {
  let app: FastifyInstance
  const log: string[] = []
  beforeEach(async () => {
    log.length = 0
    app = await createTestApp(log)
    await resetDb(app.pgPool)
    await createAccount(app, {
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
  const post = (url: string, input: unknown, at: { from?: string; forwarded?: string }) =>
    app.inject({
      method: 'POST',
      url,
      remoteAddress: at.from ?? PROXY,
      headers: {
        'content-type': 'application/json',
        ...(at.forwarded ? { 'x-forwarded-for': at.forwarded } : {}),
      },
      payload: JSON.stringify(input),
    })
  const signIn = (password: string, at: { from?: string; forwarded?: string }) =>
    post('/api/auth/sign-in', { login: 'o@t.dev', password }, at)

  it('로그인: 프록시 뒤의 사람을 주소로 가른다 — 남이 막혀도 다른 사람은 로그인한다', async () => {
    for (let i = 0; i < 10; i += 1)
      expect((await signIn('nope', { forwarded: A })).statusCode).toBe(401)
    const blocked = await signIn('password-o', { forwarded: A })
    expect(blocked.statusCode).toBe(429)
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0)
    expect((await signIn('password-o', { forwarded: B })).statusCode).toBe(200)
  })

  it('로그인: 인터넷에서 바로 온 요청의 X-Forwarded-For 는 믿지 않는다', async () => {
    for (let i = 0; i < 10; i += 1) await signIn('nope', { from: A, forwarded: `198.51.100.${i}` })
    expect((await signIn('nope', { from: A, forwarded: '198.51.100.99' })).statusCode).toBe(429)
  })

  it.each([
    ['invitation.peek', { token: 'erdd_inv_x' }],
    ['invitation.accept', { token: 'erdd_inv_x', name: 'x', password: 'password-x' }],
  ])(
    '%s: 죽은 링크를 30번 내면 막히고, 막힌 것을 죽은 링크로 표시하지 않는다',
    async (path, input) => {
      const url = `/trpc/${path}`
      for (let i = 0; i < 30; i += 1)
        expect((await post(url, input, { forwarded: A })).statusCode).toBe(400)
      const res = await post(url, input, { forwarded: A })
      expect(res.statusCode).toBe(429)
      expect(Number(res.headers['retry-after'])).toBeGreaterThan(800)
      expect(res.json().error.data.linkDead).toBe(false)
      expect((await post(url, input, { forwarded: B })).statusCode).toBe(400)
      const line = log.find((l) => l.includes('시도 제한'))
      expect(line).toContain(A)
      expect(line).not.toContain('erdd_inv_x')
    },
  )
})
