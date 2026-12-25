import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import Fastify, { type FastifyInstance, type FastifyRequest } from 'fastify'
import type { TRPCError } from '@trpc/server'
import fastifyCookie from '@fastify/cookie'
import fastifyStatic from '@fastify/static'
import fastifyWebsocket from '@fastify/websocket'
import { fastifyTRPCPlugin, type CreateFastifyContextOptions } from '@trpc/server/adapters/fastify'
import { appRouter } from './router.js'
import { createContext, sessionCookieName, type Limits } from './context.js'
import { LinkLimiter, LoginLimiter } from './auth/attempt-limit.js'
import { rejectsForeignRequest } from './auth/request-origin.js'
import { createDb, type Db } from './db/client.js'
import { internalErrorMessage, logInternalError, safeError } from './log.js'
import { RealtimeHub } from './services/realtime.js'
import { connectionVerifier, wsPlugin } from './ws.js'
import type pg from 'pg'

declare module 'fastify' {
  interface FastifyInstance {
    db: Db | null
    pgPool: pg.Pool | null
    hub: RealtimeHub
  }
}

/** 붙어 있는 실시간 연결의 권한을 이 간격으로 다시 본다. 바뀐 때 바로 보는 것은 각 프로시저가 한다. */
const REALTIME_SWEEP_MS = 15_000

const webDist = path.resolve(fileURLToPath(new URL('.', import.meta.url)), '../../web/dist')

/**
 * `port` 는 세션 쿠키 이름을 정하는 데만 쓴다(listen 은 부르는 쪽이 한다) — `sessionCookieName`.
 * 주지 않으면 기본 이름이다. 테스트가 `PORT` 환경변수와 무관하게 같은 이름을 쓰는 것도 이 때문이다.
 */
export function buildServer({
  databaseUrl,
  port,
  logStream,
}: {
  databaseUrl?: string
  port?: number
  /** 로그를 표준 출력 대신 받을 곳(시험용). */
  logStream?: { write: (line: string) => void }
} = {}): FastifyInstance {
  // 기본 본문 한도 1 MiB로는 op 5000건(MAX_OPS_PER_MUTATION) 배치가 들어오지 못한다.
  // op 하나가 넉넉히 3 KB라고 봐도 16 MiB면 한도까지 꽉 채운 사전 일괄 등록이 통과한다.
  // tRPC 는 묶은 조회의 이름을 `/trpc/` 뒤에 쉼표로 잇는다. 기본 한도(100자)로는 여섯 개쯤에서 404 가 난다.
  // 5000 은 tRPC 의 Fastify 어댑터 문서가 권하는 값이다. 웹의 묶음 상한(apps/web/src/lib/trpc.ts)보다 커야 한다.
  const app = Fastify({
    // 접근 로그(info)는 남기지 않는다. 예상하지 못한 오류와 거절만 표준 출력에 JSON 한 줄로 나온다.
    logger: { level: 'warn', ...(logStream === undefined ? {} : { stream: logStream }) },
    genReqId: () => randomUUID(),
    // 사설 주소에서 온 연결만 프록시로 보고 X-Forwarded-For 를 읽는다. 인터넷에서 바로 온 연결이 적은 값은 믿지 않는다.
    // 읽는 곳은 시도 제한(auth/attempt-limit.ts)과 그 로그뿐이다.
    trustProxy: ['loopback', 'linklocal', 'uniquelocal'],
    bodyLimit: 16 * 1024 * 1024,
    routerOptions: { maxParamLength: 5000 },
  })

  app.addHook('onRequest', async (req, reply) => {
    reply.header('x-request-id', req.id)
    if (!rejectsForeignRequest(req)) return
    // tRPC 의 오류 모양이다 — 화면이 잘못 막혔을 때 이 문구가 그대로 보인다.
    const message = '다른 주소의 화면에서 보낸 요청이라 거절했습니다'
    return reply
      .code(403)
      .send({ error: { message, code: -32003, data: { code: 'FORBIDDEN', httpStatus: 403 } } })
  })
  // tRPC 밖의 오류. 4xx 는 프레임워크가 정한 문구라 그대로 두고, 5xx 는 tRPC 와 같은 규칙으로 가린다.
  app.setErrorHandler((err: Error & { statusCode?: number }, req, reply) => {
    if (err.statusCode !== undefined && err.statusCode < 500) return reply.send(err)
    logInternalError(req.log, err, { requestId: req.id, path: req.routeOptions.url })
    return reply.code(500).send({ statusCode: 500, message: internalErrorMessage(req.id) })
  })

  let db: Db | null = null
  let pool: pg.Pool | null = null
  if (databaseUrl) {
    const created = createDb(databaseUrl)
    db = created.db
    pool = created.pool
    // 쉬던 연결이 끊긴 것(DB 재시작)이다. 듣는 이가 없으면 프로세스가 죽는다 — 다음 질의는 풀이 새로 연결한다.
    pool.on('error', (err) => app.log.warn({ error: safeError(err) }, 'DB 연결이 끊겼습니다'))
    app.addHook('onClose', async () => {
      await pool!.end()
    })
  }
  app.decorate('db', db)
  app.decorate('pgPool', pool)
  const hub = new RealtimeHub(db ? connectionVerifier(db) : async () => [], {
    onVerifyError: (err) =>
      app.log.warn({ error: safeError(err) }, '실시간 연결의 권한을 확인하지 못해 전송을 미룹니다'),
  })
  hub.start(REALTIME_SWEEP_MS)
  app.addHook('onClose', async () => hub.stop())
  app.decorate('hub', hub)
  const limits: Limits = { login: new LoginLimiter(), links: new LinkLimiter() }
  const sessionCookie = sessionCookieName(port)

  app.register(fastifyCookie)
  app.register(fastifyWebsocket)
  // 별도 register로 감싸야 fastifyWebsocket이 먼저 로드된 뒤 websocket 라우트가 등록된다.
  app.register(wsPlugin(hub, db, sessionCookie))
  app.register(fastifyTRPCPlugin, {
    prefix: '/trpc',
    trpcOptions: {
      router: appRouter,
      createContext: ({ req, res }: CreateFastifyContextOptions) =>
        createContext({ req, res, db, hub, limits, sessionCookie }),
      onError: ({ error, path, req }: { error: TRPCError; path?: string; req: FastifyRequest }) => {
        if (error.code !== 'INTERNAL_SERVER_ERROR') return
        logInternalError(req.log, error, { requestId: req.id, path })
      },
    },
  })

  if (fs.existsSync(webDist)) {
    app.register(fastifyStatic, { root: webDist })
    app.setNotFoundHandler((req, reply) => {
      if (req.url === '/trpc' || req.url.startsWith('/trpc/')) {
        return reply.code(404).send({ error: 'not found' })
      }
      return reply.sendFile('index.html')
    })
  }
  return app
}
