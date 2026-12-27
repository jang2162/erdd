import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { sql } from 'drizzle-orm'
import { safeError } from '@sillplate/telemetry/error'
import { createServerLogger, logInternalError } from './log.js'
import { drizzle } from 'drizzle-orm/node-postgres'
import pg from 'pg'
import { resetDb } from './testing/db.js'
import { createTestApp, loginAs } from './testing/helpers.js'
import { createAccount } from './services/accounts.js'

const url = process.env.DATABASE_URL
const SECRET = 'erdd_pat_never-in-the-log'

/** 값이 문구에 든 오류(22P02)와 `detail` 에 든 오류(23514). 하나만 보면 다른 자리로 새는 것을 놓친다. */
async function databaseErrors(): Promise<Error[]> {
  // 풀은 오류가 난 연결을 버려 임시 테이블이 사라진다. 연결 하나로 한다.
  const client = new pg.Client({ connectionString: url! })
  await client.connect()
  const db = drizzle(client)
  await client.query(`CREATE TEMP TABLE leak (v text CHECK (v <> '${SECRET}'))`)
  const failed = (work: Promise<unknown>) =>
    work.then(
      () => Promise.reject(new Error('실패해야 한다')),
      (e: unknown) => e as Error,
    )
  const errors = [
    await failed(client.query(`SELECT '${SECRET}'::uuid`)),
    await failed(client.query(`INSERT INTO leak VALUES ('${SECRET}')`)),
    // Drizzle 이 감싼 것. 문구에 매개변수가 붙는다.
    await failed(db.execute(sql`SELECT ${SECRET}::uuid`)),
    await failed(db.execute(sql`INSERT INTO leak VALUES (${SECRET})`)),
  ]
  await client.end()
  return errors
}

describe.skipIf(!url)('로그에 행의 값을 남기지 않는다', () => {
  let errors: Error[]
  beforeAll(async () => {
    errors = await databaseErrors()
    // 전제: 원래 오류에는 값이 들어 있다. 없으면 아래 단언이 아무것도 확인하지 않는다.
    for (const e of errors) {
      expect(`${e.message} ${(e as { detail?: string }).detail}`).toContain(SECRET)
    }
  })

  it('서버의 로거 — 어느 이름으로 실어도, 문구 없이 넘겨도', () => {
    const lines: string[] = []
    const log = createServerLogger(
      { level: 'info', format: 'json' },
      { write: (line) => void lines.push(line) },
    )
    for (const e of errors) {
      logInternalError(log, e, { requestId: 'r', path: 'p' })
      log.warn({ error: e }, '경고')
      log.error({ nested: { cause: e } }, '안쪽')
      log.error(e)
    }
    expect(lines).toHaveLength(16)
    expect(lines.join('')).not.toContain('erdd_pat')
    const logged = lines.map((line) => JSON.parse(line)).filter((l) => l.path === 'p')
    expect(logged.map(({ error }) => error.code ?? error.cause.code)).toEqual([
      '22P02',
      '23514',
      '22P02',
      '23514',
    ])
    expect(logged[2].error.query).toBe('SELECT $1::uuid')
  })

  it('콘솔로 찍는 길', () => {
    const shown = JSON.stringify(errors.map(safeError))
    expect(shown).not.toContain('erdd_pat')
    expect(shown).toContain('23514')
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
