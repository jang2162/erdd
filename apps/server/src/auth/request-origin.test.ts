import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { resetDb } from '../testing/db.js'
import {
  cookieHeader,
  createAccount,
  createTestApp,
  loginAs,
  SESSION_COOKIE,
  upgrade,
} from '../testing/helpers.js'
import { fromAnotherOrigin } from './request-origin.js'

const url = process.env.DATABASE_URL

describe('fromAnotherOrigin', () => {
  const cases: [string, Record<string, string>, boolean][] = [
    ['브라우저가 아닌 요청(CLI)', { host: 'erdd.example.com' }, false],
    [
      '같은 주소',
      {
        host: 'erdd.example.com',
        origin: 'https://erdd.example.com',
        'sec-fetch-site': 'same-origin',
      },
      false,
    ],
    ['다른 서브도메인', { host: 'erdd.example.com', 'sec-fetch-site': 'same-site' }, true],
    ['다른 사이트', { host: 'erdd.example.com', 'sec-fetch-site': 'cross-site' }, true],
    [
      '프록시가 Host 를 바꿔도 브라우저의 판정이 이긴다',
      { host: 'app:3000', origin: 'https://erdd.example.com', 'sec-fetch-site': 'same-origin' },
      false,
    ],
    [
      'Sec-Fetch-Site 가 없으면(WebSocket) Origin 으로 본다',
      { host: 'erdd.example.com', origin: 'https://blog.example.com' },
      true,
    ],
    [
      '프록시가 Host 를 바꾸면 X-Forwarded-Host 로 본다',
      {
        host: 'app:3000',
        'x-forwarded-host': 'erdd.example.com',
        origin: 'https://erdd.example.com',
      },
      false,
    ],
    [
      '포트와 프로토콜이 달라도 호스트 이름이 같으면 이 화면이다',
      { host: 'erdd.example.com:80', origin: 'https://ERDD.example.com' },
      false,
    ],
    ['주소를 숨긴 화면(Origin: null)', { host: 'erdd.example.com', origin: 'null' }, true],
  ]
  it.each(cases)('%s', (_name, headers, foreign) => {
    expect(fromAnotherOrigin(headers, 'http://localhost:3000')).toBe(foreign)
  })

  it('프록시가 Host 를 바꾸고 X-Forwarded-Host 도 없으면 공개 주소로 본다', () => {
    const headers = { host: 'app:3000', origin: 'https://erdd.example.com' }
    expect(fromAnotherOrigin(headers, 'https://erdd.example.com')).toBe(false)
    expect(fromAnotherOrigin(headers, 'https://blog.example.com')).toBe(true)
  })
})

describe.skipIf(!url)('다른 주소의 화면이 시킨 요청', () => {
  let app: FastifyInstance
  let token: string
  const log: string[] = []
  const SIBLING = { origin: 'https://blog.example.com', host: 'erdd.example.com' }
  beforeAll(async () => {
    app = await createTestApp(log)
    await resetDb(app.pgPool)
    await createAccount(app, {
      email: 'o@t.dev',
      name: '오너',
      password: 'password-o',
      role: 'user',
    })
    token = await loginAs(app, 'o@t.dev', 'password-o')
  })
  afterAll(async () => {
    await app.close()
  })

  const logout = (headers: Record<string, string>) =>
    app.inject({
      method: 'POST',
      url: '/trpc/auth.logout',
      cookies: { [SESSION_COOKIE]: token },
      headers,
      payload: headers['content-type']!.startsWith('multipart')
        ? '--x\r\nContent-Disposition: form-data; name="a"\r\n\r\n1\r\n--x--\r\n'
        : '{}',
    })
  const me = () =>
    app.inject({ method: 'GET', url: '/trpc/auth.me', cookies: { [SESSION_COOKIE]: token } })

  it('사전 요청이 필요 없는 형식의 변경도 거절하고 로그에 남긴다', async () => {
    log.length = 0
    // multipart 는 CORS 사전 요청 없이 나간다. tRPC 가 이 형식을 받는지에 기대지 않고 앞에서 막는다.
    const res = await logout({ ...SIBLING, 'content-type': 'multipart/form-data; boundary=x' })
    expect(res.statusCode).toBe(403)
    expect(res.json().error.data.code).toBe('FORBIDDEN')
    expect((await me()).statusCode).toBe(200) // 세션이 살아 있다
    expect(log).toHaveLength(1)
    expect(log[0]).toContain('blog.example.com')
    expect(log[0]).not.toContain(token)
  })

  it('WebSocket 연결도 거절한다', async () => {
    await expect(
      app.injectWS('/ws?projectId=x', upgrade({ ...SIBLING, cookie: cookieHeader(token) })),
    ).rejects.toThrow('403')
  })

  it('이 화면과 CLI 는 그대로 된다', async () => {
    const own = { host: 'erdd.example.com', origin: 'https://erdd.example.com' }
    expect((await logout({ ...own, 'content-type': 'application/json' })).statusCode).toBe(200)
    token = await loginAs(app, 'o@t.dev', 'password-o')
    // 브라우저 헤더가 없는 요청(CLI). loginAs 자신도 그렇다.
    expect((await logout({ 'content-type': 'application/json' })).statusCode).toBe(200)
  })
})
