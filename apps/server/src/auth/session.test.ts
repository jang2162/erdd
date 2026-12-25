import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { eq } from 'drizzle-orm'
import { randomBytes } from 'node:crypto'
import { sessions } from '../db/schema.js'
import { resetDb } from '../testing/db.js'
import { createTestApp, loginAs } from '../testing/helpers.js'
import { createAccount } from '../services/accounts.js'
import { hashLegacySessions } from './session.js'

const url = process.env.DATABASE_URL

describe.skipIf(!url)('세션 토큰의 저장', () => {
  let app: FastifyInstance
  let userId: string
  beforeAll(async () => {
    app = await createTestApp()
  })
  afterAll(async () => {
    await app.close()
  })
  beforeEach(async () => {
    await resetDb(app.pgPool!)
    userId = (
      await createAccount(app.db!, {
        email: 's@t.dev',
        name: '세션',
        password: 'password-s',
        role: 'user',
      })
    ).id
  })

  const status = async (cookie: string) =>
    (
      await app.inject({
        method: 'GET',
        url: '/trpc/auth.me',
        cookies: { erdd_session: cookie },
      })
    ).statusCode

  it('DB 에 있는 값으로는 로그인되지 않는다', async () => {
    const cookie = await loginAs(app, 's@t.dev', 'password-s')
    const [row] = await app.db!.select().from(sessions)
    expect(row!.id).not.toBe(cookie)
    expect(await status(cookie)).toBe(200)
    expect(await status(row!.id)).toBe(401)
  })

  const migration = readFileSync(
    new URL('../../drizzle/0016_session_token_hash.sql', import.meta.url),
    'utf8',
  )
  it.each([
    ['마이그레이션', () => app.pgPool!.query(migration)],
    ['서버가 뜰 때', () => hashLegacySessions(app.db!)],
  ])('%s: 0.9.0 이 넣은 원문 세션을 바꿔도 로그인이 유지되고, 두 번 해도 같다', async (_n, run) => {
    const legacy = randomBytes(32).toString('base64url')
    await app
      .db!.insert(sessions)
      .values({ id: legacy, userId, expiresAt: new Date(Date.now() + 60_000) })
    const fresh = await loginAs(app, 's@t.dev', 'password-s')

    await run()
    await run()

    expect(await status(legacy)).toBe(200)
    expect(await status(fresh)).toBe(200)
    expect(await app.db!.select().from(sessions).where(eq(sessions.id, legacy))).toEqual([])
  })
})
