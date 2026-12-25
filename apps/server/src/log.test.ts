import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { sql } from 'drizzle-orm'
import { safeError } from './log.js'
import { openDb } from './db/client.js'
import { resetDb } from './testing/db.js'
import { createTestApp, loginAs } from './testing/helpers.js'
import { createAccount } from './services/accounts.js'

const url = process.env.DATABASE_URL
const SECRET = 'erdd_pat_never-in-the-log'

describe.skipIf(!url)('safeError', () => {
  it('질의 오류에서 SQL 과 SQLSTATE 는 남기고 매개변수의 값은 남기지 않는다', async () => {
    const { db, pool } = openDb({ url: url!, poolMax: 2 })
    const err = await db.execute(sql`SELECT ${SECRET}::uuid`).catch((e: unknown) => e)
    await pool.end()
    // 전제: 원래 오류에는 값이 들어 있다. 없으면 아래 단언이 아무것도 확인하지 않는다.
    expect(String(err)).toContain(SECRET)

    const safe = safeError(err)
    expect(JSON.stringify(safe)).not.toContain(SECRET)
    expect(safe.query).toBe('SELECT $1::uuid')
    expect(safe.cause).toMatchObject({ code: '22P02' })
  })

  it('본문 조각을 담는 JSON 오류의 문구도 남기지 않고, 그것을 옮겨 적은 바깥 오류도 같다', () => {
    let inner: unknown
    try {
      JSON.parse(`${SECRET}`)
    } catch (e) {
      inner = e
    }
    const wrapped = new Error((inner as Error).message, { cause: inner })
    expect(JSON.stringify(safeError(wrapped))).not.toContain('erdd_pat')
  })

  it('값을 담지 않는 오류의 문구는 남긴다', () => {
    expect(safeError(new TypeError('x is not a function'))).toMatchObject({
      name: 'TypeError',
      message: 'x is not a function',
    })
  })
})

describe.skipIf(!url)('예상하지 못한 서버 오류', () => {
  let app: FastifyInstance
  let token: string
  const log: string[] = []
  beforeAll(async () => {
    app = await createTestApp(log)
    await resetDb(app.pgPool)
    await createAccount(app.db, {
      email: 'e@t.dev',
      name: '오류',
      password: 'password-e',
      role: 'admin',
    })
    token = await loginAs(app, 'e@t.dev', 'password-e')
  })
  afterAll(async () => {
    await app.close()
  })

  it('답에는 고정된 문구와 요청 번호만 있고, 내용은 로그에 값 없이 남는다', async () => {
    log.length = 0
    // 조직 이름에 NUL 을 넣으면 zod 는 통과하고 PostgreSQL 이 거절한다 — 앱이 예상하지 못한 진짜 질의 오류다.
    const res = await app.inject({
      method: 'POST',
      url: '/trpc/org.create',
      cookies: { erdd_session: token },
      headers: { 'content-type': 'application/json' },
      payload: JSON.stringify({ name: `${SECRET}\u0000` }),
    })
    expect(res.statusCode).toBe(500)
    expect(res.body).not.toMatch(/insert|Failed query|organizations|params|erdd_pat|stack/i)

    const { message, data } = res.json().error as { message: string; data: Record<string, unknown> }
    const id = /요청 번호: ([0-9a-f-]{36})/.exec(message)?.[1]
    expect(id).toBeDefined()
    expect(data['code']).toBe('INTERNAL_SERVER_ERROR')
    expect(data['requestId']).toBe(id)
    expect(res.headers['x-request-id']).toBe(id)

    expect(log).toHaveLength(1)
    const line = log[0]!
    expect(line).toContain(id)
    expect(line).toContain('org.create')
    expect(line).toContain('insert into')
    expect(line).not.toContain('erdd_pat')
  })

  it('예상한 오류의 문구는 그대로다 — CLI 가 보고 갈라지는 문구를 포함한다', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/trpc/auth.tokens.create',
      cookies: { erdd_session: token },
      headers: { 'content-type': 'application/json' },
      payload: JSON.stringify({ name: 't' }),
    })
    const authorization = `Bearer ${created.json().result.data.token}`
    const denied = await app.inject({
      method: 'GET',
      url: '/trpc/auth.tokens.list',
      headers: { authorization },
    })
    expect(denied.json().error.message).toContain('액세스 토큰으로 할 수 없습니다')
    const missing = await app.inject({
      method: 'GET',
      url: '/trpc/nope.nope',
      headers: { authorization },
    })
    expect(missing.json().error.message).toBe('No procedure found on path "nope.nope"')
  })
})
