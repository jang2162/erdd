import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import Fastify, { LogController, type FastifyInstance, type FastifyRequest } from 'fastify'
import type { TRPCError } from '@trpc/server'
import fastifyCookie from '@fastify/cookie'
import fastifyStatic from '@fastify/static'
import fastifyWebsocket from '@fastify/websocket'
import { dbReadiness, getMigrationStatus } from '@sillplate/db'
import { problems, toProblemBody } from '@sillplate/http'
import { fastifyRequestIdOptions, registerCore } from '@sillplate/http/fastify'
import { fastifyTRPCPlugin, type CreateFastifyContextOptions } from '@trpc/server/adapters/fastify'
import { appRouter } from './router.js'
import { createContext, sessionCookieName, type Limits } from './context.js'
import { LinkLimiter, LoginLimiter } from './auth/attempt-limit.js'
import { rejectsForeignRequest } from './auth/request-origin.js'
import type { Config } from './config.js'
import { openDb, type Db } from './db/client.js'
import type { Problem } from './errors.js'
import { CORE_SOURCES, serviceMigrator } from './db/migrate.js'
import { createServerLogger, logInternalError, safeError } from './log.js'
import { RealtimeHub } from './services/realtime.js'
import { createTenancy, type Tenancy } from './tenant.js'
import { connectionVerifier, wsPlugin } from './ws.js'
import type pg from 'pg'

declare module 'fastify' {
  interface FastifyInstance {
    db: Db
    tenancy: Tenancy
    pgPool: pg.Pool
    hub: RealtimeHub
  }
}

/** 붙어 있는 실시간 연결의 권한을 이 간격으로 다시 본다. 바뀐 때 바로 보는 것은 각 프로시저가 한다. */
const REALTIME_SWEEP_MS = 15_000

const webDist = path.resolve(fileURLToPath(new URL('.', import.meta.url)), '../../web/dist')

export type ServerConfig = Pick<
  Config,
  'database' | 'port' | 'trustProxy' | 'secureCookies' | 'log' | 'publicValues'
>

export async function buildServer(
  config: ServerConfig,
  /** 로그를 표준 출력 대신 받을 곳(시험용). */
  logStream?: { write: (line: string) => void },
): Promise<FastifyInstance> {
  // 기본 본문 한도 1 MiB로는 op 5000건(MAX_OPS_PER_MUTATION) 배치가 들어오지 못한다.
  // op 하나가 넉넉히 3 KB라고 봐도 16 MiB면 한도까지 꽉 채운 사전 일괄 등록이 통과한다.
  // tRPC 는 묶은 조회의 이름을 `/trpc/` 뒤에 쉼표로 잇는다. 기본 한도(100자)로는 여섯 개쯤에서 404 가 난다.
  // 5000 은 tRPC 의 Fastify 어댑터 문서가 권하는 값이다. 웹의 묶음 상한(apps/web/src/lib/trpc.ts)보다 커야 한다.
  const app = Fastify({
    loggerInstance: createServerLogger(config.log, logStream),
    // 접근 로그는 남기지 않는다. 예상하지 못한 오류와 거절만 나온다.
    logController: new LogController({ disableRequestLogging: true }),
    ...fastifyRequestIdOptions,
    // 읽는 곳은 시도 제한(auth/attempt-limit.ts)과 그 로그뿐이다.
    trustProxy: config.trustProxy,
    bodyLimit: 16 * 1024 * 1024,
    routerOptions: { maxParamLength: 5000 },
  })

  const { db, pool, close } = openDb(config.database, {
    // 연결이 끊긴 것(DB 재시작)이다. 다음 질의는 풀이 새로 연결한다.
    onError: (err) => app.log.warn({ error: safeError(err) }, 'DB 연결이 끊겼습니다'),
  })
  app.addHook('onClose', close)
  // /health, /ready, /api/config 와 요청 번호. 이보다 뒤에 등록하는 라우트가 core 의 경로를 쓰면 여기서 건 검사가 막는다.
  await registerCore(app, {
    publicConfig: () => config.publicValues,
    readiness: readiness(pool),
    notFoundHandler: false,
  })
  app.addHook('onRequest', async (req, reply) => {
    if (!rejectsForeignRequest(req)) return
    // tRPC 의 오류 모양이다 — 화면이 잘못 막혔을 때 이 문구가 그대로 보인다.
    const message = '다른 주소의 화면에서 보낸 요청이라 거절했습니다'
    return reply.code(403).send({
      error: {
        message,
        code: -32003,
        data: {
          code: 'FORBIDDEN',
          httpStatus: 403,
          problem: { code: 'permission_denied', requestId: req.id } satisfies Problem,
        },
      },
    })
  })
  const tenancy = createTenancy(pool)
  const socketDeps = { loginDb: db, tenancy }
  app.decorate('db', db)
  app.decorate('tenancy', tenancy)
  app.decorate('pgPool', pool)
  const hub = new RealtimeHub(connectionVerifier(socketDeps), {
    onVerifyError: (err) =>
      app.log.warn({ error: safeError(err) }, '실시간 연결의 권한을 확인하지 못해 전송을 미룹니다'),
  })
  hub.start(REALTIME_SWEEP_MS)
  app.addHook('onClose', async () => hub.stop())
  app.decorate('hub', hub)
  const limits: Limits = { login: new LoginLimiter(), links: new LinkLimiter() }
  const sessionCookie = sessionCookieName(config.port)

  app.register(fastifyCookie)
  app.register(fastifyWebsocket)
  // 라우트는 별도 register 로 감싸야 위의 둘이 먼저 로드된 뒤에 등록된다.
  app.register(async (scope) => {
    // 4xx 는 바깥(core)이 답한다. 5xx 를 여기서 잡는 것은 core 가 오류를 통째로 로그에 남기기 때문이다 — 값이 섞여 든다(log.ts).
    scope.setErrorHandler((err: Error & { statusCode?: number }, req, reply) => {
      if (err.statusCode !== undefined && err.statusCode < 500) throw err
      logInternalError(req.log, err, { requestId: req.id, path: req.routeOptions.url })
      const { status, body } = toProblemBody(err, { requestId: req.id })
      return reply.code(status).type('application/problem+json').send(body)
    })
    scope.register(wsPlugin(hub, socketDeps, sessionCookie))
    scope.register(fastifyTRPCPlugin, {
      prefix: '/trpc',
      trpcOptions: {
        router: appRouter,
        createContext: ({ req, res }: CreateFastifyContextOptions) =>
          createContext({
            req,
            res,
            loginDb: db,
            tenancy,
            hub,
            limits,
            sessionCookie,
            secureCookies: config.secureCookies,
          }),
        onError: ({
          error,
          path,
          req,
        }: {
          error: TRPCError
          path?: string
          req: FastifyRequest
        }) => {
          if (error.code !== 'INTERNAL_SERVER_ERROR') return
          logInternalError(req.log, error, { requestId: req.id, path })
        },
      },
    })
  })

  const hasWeb = fs.existsSync(webDist)
  if (hasWeb) app.register(fastifyStatic, { root: webDist })
  app.setNotFoundHandler((req, reply) => {
    const under = (prefix: string) => req.url === prefix || req.url.startsWith(`${prefix}/`)
    if (under('/trpc')) return reply.code(404).send({ error: 'not found' })
    if (!hasWeb || under('/api')) throw problems.notFound()
    return reply.sendFile('index.html')
  })
  return app
}

/** `/ready` 가 보는 것. DB 에 닿는지, 이 코드가 아는 마이그레이션이 모두 적용됐는지. */
const readiness = (pool: pg.Pool) => [
  ...dbReadiness(pool, CORE_SOURCES).filter((check) => check.name === 'db'),
  {
    name: 'migrations',
    check: async () => {
      const status = await getMigrationStatus({
        pool,
        sources: CORE_SOURCES,
        service: serviceMigrator(),
      })
      if (status.pending.length + (status.servicePending ?? 0) > 0) throw new Error('pending')
    },
  },
]
