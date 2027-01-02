import type { FastifyInstance } from 'fastify'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildServer } from './server.js'
import { resetDb } from './testing/db.js'
import { createTestApp, testConfig } from './testing/helpers.js'

// 첫 설정을 마쳤는지 DB 에 묻고 나서 API 를 연다.
describe.skipIf(!process.env.DATABASE_URL)('server', () => {
  beforeAll(async () => {
    const app = await createTestApp()
    await resetDb(app.pgPool)
    await app.close()
  })

  it('health.ping returns ok', async () => {
    const app = await buildServer(testConfig())
    const res = await app.inject({ method: 'GET', url: '/trpc/health.ping' })
    expect(res.statusCode).toBe(200)
    expect(res.json().result.data).toMatchObject({ ok: true })
    await app.close()
  })

  it('logicalType.parse canonicalizes input via core', async () => {
    const app = await buildServer(testConfig())
    const input = encodeURIComponent(JSON.stringify('varchar2(100)'))
    const res = await app.inject({ method: 'GET', url: `/trpc/logicalType.parse?input=${input}` })
    expect(res.statusCode).toBe(200)
    expect(res.json().result.data).toMatchObject({ ok: true, canonical: 'VARCHAR(100)' })
    await app.close()
  })

  // 웹은 같은 순간의 조회를 한 주소로 묶는다. 조직 화면만 해도 `/trpc/` 뒤가 100자를 넘는다.
  it('프로시저 이름이 100자를 넘게 묶여도 404 가 아니다', async () => {
    const app = await buildServer(testConfig())
    const names = Array.from({ length: 20 }, () => 'health.ping').join(',')
    expect(names.length).toBeGreaterThan(200)
    const res = await app.inject({ method: 'GET', url: `/trpc/${names}?batch=1` })
    expect(res.statusCode).toBe(200)
    expect(res.json()).toHaveLength(20)
    await app.close()
  })
})

it('DB 에 닿지 않아도 /health 는 200, /ready 는 503 이다', async () => {
  // testConfig 의 주소를 쓰지 않는다 — DB 에 닿지 않는 서버를 본다.
  const app = await buildServer(
    testConfig({
      database: { url: 'postgres://127.0.0.1:1/none', poolMax: 2 },
      log: { level: 'fatal', format: 'json' },
    }),
  )
  expect((await app.inject('/health')).statusCode).toBe(200)
  const ready = await app.inject('/ready')
  expect(ready.statusCode).toBe(503)
  expect(ready.json()).toMatchObject({
    code: 'unavailable',
    checks: { db: 'failed', migrations: 'failed' },
  })
  await app.close()
})

describe.skipIf(!process.env.DATABASE_URL)('운영 경로', () => {
  let app: FastifyInstance
  beforeAll(async () => {
    app = await createTestApp()
    await resetDb(app.pgPool)
  })
  afterAll(() => app.close())
  const get = (url: string) => app.inject({ method: 'GET', url })

  it('/api/config 는 공개 값과 로그인 화면이 알아야 할 것만 준다', async () => {
    expect((await get('/api/config')).json()).toEqual({
      deploymentMode: 'selfhost',
      auth: {
        setup: { required: false },
        methods: ['password'],
        secondFactors: ['totp', 'passkey'],
        singleAccount: false,
      },
    })
  })

  it('/api 와 /trpc 아래의 없는 주소에 화면을 주지 않는다', async () => {
    const api = await get('/api/v1/nope')
    expect(api.statusCode).toBe(404)
    expect(api.headers['content-type']).toContain('application/problem+json')
    expect(api.json()).toMatchObject({ code: 'not_found', status: 404 })
    const trpc = await get('/trpc')
    expect(trpc.statusCode).toBe(404)
    expect(trpc.json()).toEqual({ error: 'not found' })
  })

  it('요청 번호는 받은 것을 쓰고, 형식이 틀리면 새로 만든다', async () => {
    const ask = async (id: string) =>
      (await app.inject({ url: '/trpc/auth.me', headers: { 'x-request-id': id } })).headers[
        'x-request-id'
      ]
    expect(await ask('proxy-123')).toBe('proxy-123')
    expect(await ask('a b<script>')).not.toContain('script')
  })

  it('본문이 너무 크면 413 이고 CLI 가 읽는 모양이 아니다 — CLI 는 HTTP 번호를 보인다', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/trpc/model.push',
      headers: { 'content-type': 'application/json' },
      payload: `"${'a'.repeat(17 * 1024 * 1024)}"`,
    })
    expect(res.statusCode).toBe(413)
    expect(res.json()).toMatchObject({ code: 'bad_request', status: 413 })
    expect(res.json().error).toBeUndefined()
  })

  it('오류에 옛 필드와 problem 이 함께 있다', async () => {
    const res = await get('/trpc/auth.me')
    expect(res.statusCode).toBe(401)
    const { error } = res.json()
    expect(error).toMatchObject({
      message: '로그인이 필요합니다',
      code: -32001,
      data: {
        code: 'UNAUTHORIZED',
        httpStatus: 401,
        linkDead: false,
        linkReissuable: true,
        problem: { code: 'unauthenticated', requestId: res.headers['x-request-id'] },
      },
    })
  })
})

describe.skipIf(!process.env.DATABASE_URL)('/ready 와 DB', () => {
  it('마이그레이션이 끝난 DB 면 200 이고, 풀이 가득 차도 몇 초 안에 답한다', async () => {
    const base = testConfig()
    const app = await buildServer({ ...base, database: { ...base.database, poolMax: 1 } })
    const ready = async () => (await app.inject('/ready')).statusCode
    expect(await ready()).toBe(200)
    const held = await app.pgPool.connect()
    const started = Date.now()
    expect(await ready()).toBe(503)
    expect(Date.now() - started).toBeLessThan(4_000)
    held.release()
    expect(await ready()).toBe(200)
    await app.close()
  })
})
