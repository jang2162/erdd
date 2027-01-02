import { readFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { eq } from 'drizzle-orm'
import { hashLegacySessions, sessionIdOf } from './auth/session.js'
import { DEFAULT_PORT, sessionCookieName } from './context.js'
import { sessions, users } from './db/schema.js'
import { buildServer } from './server.js'
import { resetDb } from './testing/db.js'
import { createAccount, loginAs, postAuth, SESSION_COOKIE, testConfig } from './testing/helpers.js'

const url = process.env.DATABASE_URL

describe('sessionCookieName', () => {
  it('기본 포트와 포트를 모를 때는 erdd_session 이다', () => {
    expect(sessionCookieName()).toBe('erdd_session')
    expect(sessionCookieName(DEFAULT_PORT)).toBe('erdd_session')
  })

  it('그 밖의 포트는 이름에 포트를 붙인다', () => {
    expect(sessionCookieName(3001)).toBe('erdd_session_3001')
  })
})

describe.skipIf(!url)('0.11 까지의 로그인', () => {
  let app: FastifyInstance
  let userId: string
  beforeAll(async () => {
    app = await buildServer(testConfig())
    await app.ready()
  })
  afterAll(async () => {
    await app.close()
  })
  beforeEach(async () => {
    await resetDb(app.pgPool)
    userId = (
      await createAccount(app, {
        email: 's@t.dev',
        name: '세션',
        password: 'password-s',
        role: 'user',
      })
    ).id
  })

  /** 앞 버전이 만든 세션. 쿠키 값을 돌려준다. */
  async function oldLogin(stored: (cookie: string) => string = sessionIdOf): Promise<string> {
    const cookie = randomBytes(32).toString('base64url')
    const expiresAt = new Date(Date.now() + 60_000)
    await app.db.insert(sessions).values({ id: stored(cookie), userId, expiresAt })
    return cookie
  }
  const me = (cookies: Record<string, string>) =>
    app.inject({ method: 'GET', url: '/trpc/auth.me', cookies })
  const count = async (table: string) =>
    (await app.pgPool.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n

  it('옛 쿠키를 받으면 새 쿠키를 주고, 동시에 와도 세션은 하나다', async () => {
    const cookie = await oldLogin()
    const all = await Promise.all(Array.from({ length: 5 }, () => me({ erdd_session: cookie })))
    expect(all.map((r) => r.statusCode)).toEqual([200, 200, 200, 200, 200])
    expect(await count('core.session')).toBe(1)
    const fresh = all[0]!.cookies.find((c) => c.name === SESSION_COOKIE)!
    const next = await me({ [SESSION_COOKIE]: fresh.value })
    expect([next.statusCode, next.cookies]).toEqual([200, []])
  })

  it('DB 에 있는 값이나 만료된 옛 쿠키로는 로그인되지 않는다', async () => {
    const cookie = await oldLogin()
    expect((await me({ erdd_session: sessionIdOf(cookie) })).statusCode).toBe(401)
    await app.db.update(sessions).set({ expiresAt: new Date(Date.now() - 1000) })
    expect((await me({ erdd_session: cookie })).statusCode).toBe(401)
  })

  it('로그아웃하면 옛 쿠키로 다시 살아나지 않는다', async () => {
    const cookie = await oldLogin()
    const session = (await me({ erdd_session: cookie })).cookies.find(
      (c) => c.name === SESSION_COOKIE,
    )!.value
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/sign-out',
      headers: { 'content-type': 'application/json' },
      cookies: { erdd_session: cookie, [SESSION_COOKIE]: session },
      payload: '{}',
    })
    expect(res.statusCode).toBe(204)
    expect(res.cookies.filter((c) => c.value === '').map((c) => c.name)).toEqual(
      expect.arrayContaining(['erdd_session', SESSION_COOKIE]),
    )
    expect((await me({ erdd_session: cookie })).statusCode).toBe(401)
  })

  it('비밀번호를 바꾸거나 비활성으로 바꾸면 옛 쿠키도 끊긴다', async () => {
    const cookie = await oldLogin()
    const session = await loginAs(app, 's@t.dev', 'password-s')
    await app.db.update(users).set({ isActive: false }).where(eq(users.id, userId))
    expect((await me({ erdd_session: cookie })).statusCode).toBe(401)
    await app.db.update(users).set({ isActive: true }).where(eq(users.id, userId))
    expect((await me({ erdd_session: cookie })).statusCode).toBe(200)
    const change = { currentPassword: 'password-s', newPassword: 'river-stone-42' }
    expect((await postAuth(app, 'change-password', change, session)).statusCode).toBe(204)
    expect((await me({ erdd_session: cookie })).statusCode).toBe(401)
  })

  const migration = readFileSync(
    new URL('../drizzle/0016_session_token_hash.sql', import.meta.url),
    'utf8',
  )
  it.each([
    ['마이그레이션', () => app.pgPool.query(migration)],
    ['서버가 뜰 때', () => hashLegacySessions(app.db)],
  ])('%s: 0.9.0 이 넣은 원문 세션을 바꿔도 로그인이 유지되고, 두 번 해도 같다', async (_n, run) => {
    const legacy = await oldLogin((cookie) => cookie)
    const hashed = await oldLogin()
    await run()
    await run()
    expect((await me({ erdd_session: legacy })).statusCode).toBe(200)
    expect((await me({ erdd_session: hashed })).statusCode).toBe(200)
    expect(await app.db.select().from(sessions).where(eq(sessions.id, legacy))).toEqual([])
  })

  it('기본이 아닌 포트의 서버는 쿠키 이름에 포트를 붙이고 그 이름만 읽는다 — 포트만 다른 두 서버가 서로를 끊지 않는다', async () => {
    const other = await buildServer(testConfig({ port: 3002 }))
    try {
      const res = await postAuth(other, 'sign-in', { login: 's@t.dev', password: 'password-s' })
      const name = 'erdd-3002.session_token'
      const { value } = res.cookies.find((c) => c.name === name)!
      const ask = async (cookies: Record<string, string>) =>
        (await other.inject({ method: 'GET', url: '/trpc/auth.me', cookies })).statusCode
      expect(await ask({ [name]: value })).toBe(200)
      expect(await ask({ [SESSION_COOKIE]: value })).toBe(401)
      const cookie = await oldLogin()
      expect(await ask({ erdd_session: cookie })).toBe(401)
      expect(await ask({ erdd_session_3002: cookie })).toBe(200)
    } finally {
      await other.close()
    }
  })

  it('https 주소면 쿠키에 Secure 가 붙고, http 로 온 비밀번호는 받지 않는다', async () => {
    const https = await buildServer(testConfig({ publicUrl: 'https://erdd.example.com' }))
    try {
      const body = { login: 's@t.dev', password: 'password-s' }
      expect((await postAuth(https, 'sign-in', body)).json().reason).toBe('https_required')
      const headers = { 'x-forwarded-proto': 'https' }
      const res = await postAuth(https, 'sign-in', body, undefined, headers)
      expect(res.cookies.find((c) => c.name === `__Secure-${SESSION_COOKIE}`)).toMatchObject({
        secure: true,
        httpOnly: true,
      })
    } finally {
      await https.close()
    }
  })
})
