import { describe, expect, it } from 'vitest'
import { buildServer } from './server.js'
import { testConfig } from './testing/helpers.js'

describe('server', () => {
  it('health.ping returns ok', async () => {
    const app = buildServer(testConfig())
    const res = await app.inject({ method: 'GET', url: '/trpc/health.ping' })
    expect(res.statusCode).toBe(200)
    expect(res.json().result.data).toMatchObject({ ok: true })
    await app.close()
  })

  it('logicalType.parse canonicalizes input via core', async () => {
    const app = buildServer(testConfig())
    const input = encodeURIComponent(JSON.stringify('varchar2(100)'))
    const res = await app.inject({ method: 'GET', url: `/trpc/logicalType.parse?input=${input}` })
    expect(res.statusCode).toBe(200)
    expect(res.json().result.data).toMatchObject({ ok: true, canonical: 'VARCHAR(100)' })
    await app.close()
  })

  // 웹은 같은 순간의 조회를 한 주소로 묶는다. 조직 화면만 해도 `/trpc/` 뒤가 100자를 넘는다.
  it('프로시저 이름이 100자를 넘게 묶여도 404 가 아니다', async () => {
    const app = buildServer(testConfig())
    const names = Array.from({ length: 20 }, () => 'health.ping').join(',')
    expect(names.length).toBeGreaterThan(200)
    const res = await app.inject({ method: 'GET', url: `/trpc/${names}?batch=1` })
    expect(res.statusCode).toBe(200)
    expect(res.json()).toHaveLength(20)
    await app.close()
  })
})
