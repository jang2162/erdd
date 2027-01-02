import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { eq } from 'drizzle-orm'
import { users } from '../db/schema.js'
import { resetDb } from '../testing/db.js'
import {
  cookieHeader,
  createAccount,
  createTestApp,
  loginAs,
  postAuth,
  SESSION_COOKIE,
} from '../testing/helpers.js'

const url = process.env.DATABASE_URL

describe.skipIf(!url)('로그인', () => {
  let app: FastifyInstance
  let userId: string
  beforeAll(async () => {
    app = await createTestApp()
  })
  afterAll(async () => {
    await app.close()
  })
  beforeEach(async () => {
    await resetDb(app.pgPool)
    userId = (
      await createAccount(app, {
        email: 'u1@test.dev',
        name: '사용자1',
        password: 'password-1',
        role: 'user',
      })
    ).id
  })

  const me = (session?: string) =>
    app.inject({
      method: 'GET',
      url: '/trpc/auth.me',
      ...(session === undefined ? {} : { cookies: { [SESSION_COOKIE]: session } }),
    })
  const trpc = (path: string, input: unknown, session?: string) =>
    app.inject({
      method: 'POST',
      url: `/trpc/${path}`,
      headers: { 'content-type': 'application/json' },
      ...(session === undefined ? {} : { cookies: { [SESSION_COOKIE]: session } }),
      payload: JSON.stringify(input),
    })

  it('쓰던 짧은 비밀번호로 로그인하고, auth.me 가 그 사람을 준다', async () => {
    const res = await me(await loginAs(app, 'u1@test.dev', 'password-1'))
    expect(res.statusCode).toBe(200)
    expect(res.json().result.data).toEqual({
      id: userId,
      email: 'u1@test.dev',
      name: '사용자1',
      role: 'user',
      mode: 'server',
    })
  })

  it('대소문자가 달라도, 사용자 이름으로도 로그인된다', async () => {
    await loginAs(app, 'U1@Test.Dev', 'password-1')
    // 쓰던 계정의 사용자 이름은 이메일의 앞부분이다(세 글자부터).
    await createAccount(app, {
      email: 'kim@test.dev',
      name: '김',
      password: 'password-k',
      role: 'user',
    })
    await loginAs(app, 'Kim', 'password-k')
  })

  it('틀린 비밀번호와 세션 없는 요청은 401이다', async () => {
    const bad = await postAuth(app, 'sign-in', { login: 'u1@test.dev', password: 'nope' })
    expect(bad.statusCode).toBe(401)
    expect((await me()).statusCode).toBe(401)
  })

  it('비활성 계정은 비밀번호가 맞아야 비활성이라고 알린다', async () => {
    await app.db.update(users).set({ isActive: false }).where(eq(users.id, userId))
    const right = await postAuth(app, 'sign-in', { login: 'u1@test.dev', password: 'password-1' })
    expect(right.statusCode).toBe(403)
    expect(right.json()).toMatchObject({
      reason: 'account_blocked',
      userMessage: '비활성화된 계정입니다. 관리자에게 문의하세요.',
    })
    const wrong = await postAuth(app, 'sign-in', { login: 'u1@test.dev', password: 'nope' })
    const nobody = await postAuth(app, 'sign-in', { login: 'nobody@test.dev', password: 'nope' })
    expect([wrong.statusCode, wrong.json().reason]).toEqual([401, 'invalid_credentials'])
    expect([nobody.statusCode, nobody.json().reason]).toEqual([401, 'invalid_credentials'])
  })

  it('로그인 기간은 14일이고, 쓰는 동안 이어진다', async () => {
    const res = await postAuth(app, 'sign-in', { login: 'u1@test.dev', password: 'password-1' })
    const cookie = res.cookies.find((c) => c.name === SESSION_COOKIE)!
    expect(cookie.maxAge).toBe(14 * 24 * 60 * 60)
    await app.pgPool.query(`UPDATE core.session SET expires_at = now() + interval '12 days'`)
    const again = await me(cookie.value)
    expect(again.cookies.map((c) => c.name)).toContain(SESSION_COOKIE)
    const { rows } = await app.pgPool.query(
      `SELECT expires_at > now() + interval '13 days 23 hours' AS extended FROM core.session`,
    )
    expect(rows).toEqual([{ extended: true }])
  })

  it('비밀번호를 바꾸면 지금 브라우저만 남고, 앞 버전이 읽는 표에도 같은 해시가 있다', async () => {
    const here = await loginAs(app, 'u1@test.dev', 'password-1')
    const there = await loginAs(app, 'u1@test.dev', 'password-1')
    const change = { currentPassword: 'password-1', newPassword: 'river-stone-42' }
    expect((await postAuth(app, 'change-password', change, here)).statusCode).toBe(204)
    expect((await me(here)).statusCode).toBe(200)
    expect((await me(there)).statusCode).toBe(401)
    await expect(loginAs(app, 'u1@test.dev', 'password-1')).rejects.toThrow()
    await loginAs(app, 'u1@test.dev', 'river-stone-42')
    const { rows } = await app.pgPool.query(
      `SELECT o.password_hash = a.password AS same, o.password_hash LIKE 'scrypt:%' AS readable
       FROM users o JOIN core.account a ON a.user_id = o.id`,
    )
    expect(rows).toEqual([{ same: true, readable: true }])
  })

  it('맥이 풀어쓴 꼴로 보낸 한글 비밀번호도 통한다 — 쓰던 것도, 새로 정한 것도', async () => {
    const nfd = (s: string) => s.normalize('NFD')
    for (const [email, stored] of [
      ['nfc@test.dev', '비밀번호하나'],
      ['nfd@test.dev', nfd('비밀번호하나')],
    ] as const) {
      await createAccount(app, { email, name: '한글', password: stored, role: 'user' })
      await loginAs(app, email, stored)
    }
    // 완성형으로 저장된 것을 맥에서 친다.
    const session = await loginAs(app, 'nfc@test.dev', nfd('비밀번호하나'))
    const change = { currentPassword: '비밀번호하나', newPassword: nfd('강가의조약돌마흔둘이야') }
    const long = { ...change, newPassword: nfd('강가의 조약돌 마흔둘') }
    expect((await postAuth(app, 'change-password', long, session)).statusCode).toBe(400)
    const ok = { ...change, newPassword: nfd('강가의 조약돌 마흔둘이야') }
    expect((await postAuth(app, 'change-password', ok, session)).statusCode).toBe(204)
    await loginAs(app, 'nfc@test.dev', '강가의 조약돌 마흔둘이야')
  })

  describe('배포하기 전에 열어 둔 화면이 부르는 옛 이름', () => {
    it('로그인과 비밀번호 변경은 새로고침하라고 알린다', async () => {
      for (const path of ['auth.login', 'auth.changePassword']) {
        const res = await trpc(path, { email: 'u1@test.dev', password: 'password-1' })
        expect(res.statusCode).toBe(412)
        expect(res.json().error.message).toBe(
          '서버가 업데이트되었습니다. 새로고침한 뒤 다시 시도하세요.',
        )
      }
    })

    it('로그아웃은 실제로 된다 — 쿠키를 비우고 서버의 세션도 지운다', async () => {
      const session = await loginAs(app, 'u1@test.dev', 'password-1')
      const res = await trpc('auth.logout', {}, session)
      expect(res.statusCode).toBe(200)
      expect(res.cookies.find((c) => c.name === SESSION_COOKIE)).toMatchObject({ value: '' })
      expect((await me(session)).statusCode).toBe(401)
    })
  })

  it('조회를 묶어 보내도 늘린 쿠키가 실린다', async () => {
    const session = await loginAs(app, 'u1@test.dev', 'password-1')
    await app.pgPool.query(`UPDATE core.session SET expires_at = now() + interval '12 days'`)
    const res = await app.inject({
      method: 'GET',
      url: `/trpc/auth.me,org.list?batch=1&input=${encodeURIComponent('{}')}`,
      headers: { cookie: cookieHeader(session) },
    })
    expect(res.json()).toHaveLength(2)
    expect(res.cookies.map((c) => c.name)).toContain(SESSION_COOKIE)
  })
})
