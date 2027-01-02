import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import Fastify, { LogController, type FastifyInstance, type FastifyRequest } from 'fastify'
import type { TRPCError } from '@trpc/server'
import fastifyStatic from '@fastify/static'
import fastifyWebsocket from '@fastify/websocket'
import { registerAuth, toAuthRequest } from '@sillplate/auth/fastify'
import { dbReadiness } from '@sillplate/db'
import { HttpProblem, problems, toProblemBody } from '@sillplate/http'
import { fastifyRequestIdOptions, registerCore } from '@sillplate/http/fastify'
import { fastifyTRPCPlugin, type CreateFastifyContextOptions } from '@trpc/server/adapters/fastify'
import { appRouter } from './router.js'
import { createContext, type Limits } from './context.js'
import { LinkLimiter } from './auth/attempt-limit.js'
import { createLogins, type Logins } from './auth/logins.js'
import { rejectsForeignRequest } from './auth/request-origin.js'
import type { Config } from './config.js'
import { openDb, type Db } from './db/client.js'
import type { Problem } from './errors.js'
import { CORE_SOURCES, serviceMigrator } from './db/migrate.js'
import { createServerLogger, logInternalError } from './log.js'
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
    logins: Logins
  }
}

/** 붙어 있는 실시간 연결의 권한을 이 간격으로 다시 본다. 바뀐 때 바로 보는 것은 각 프로시저가 한다. */
const REALTIME_SWEEP_MS = 15_000

const webDist = path.resolve(fileURLToPath(new URL('.', import.meta.url)), '../../web/dist')

export type ServerConfig = Pick<
  Config,
  | 'database'
  | 'port'
  | 'trustProxy'
  | 'publicUrl'
  | 'authSecret'
  | 'encryptionKeys'
  | 'log'
  | 'publicValues'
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
    onError: (err) => app.log.warn({ error: err }, 'DB 연결이 끊겼습니다'),
  })
  app.addHook('onClose', close)
  const logins = createLogins({
    pool,
    config,
    onSessionsEnded: (ids) => hub.recheckSessions(ids),
    onUserChanged: (userId) => hub.recheckUser(userId),
    onWarning: (message) => app.log.warn(message),
  })
  app.decorate('logins', logins)
  // /health, /ready, /api/config 와 요청 번호. 이보다 뒤에 등록하는 라우트가 core 의 경로를 쓰면 여기서 건 검사가 막는다.
  await registerCore(app, {
    publicConfig: async () => ({ ...config.publicValues, ...(await logins.publicConfig()) }),
    readiness: dbReadiness(pool, CORE_SOURCES, { service: serviceMigrator() }),
    notFoundHandler: false,
  })
  const tenancy = createTenancy(pool)
  const socketDeps = { loginDb: db, tenancy, logins }
  app.decorate('db', db)
  app.decorate('tenancy', tenancy)
  app.decorate('pgPool', pool)
  const hub = new RealtimeHub(connectionVerifier(socketDeps), {
    onVerifyError: (err) =>
      app.log.warn({ error: err }, '실시간 연결의 권한을 확인하지 못해 전송을 미룹니다'),
  })
  hub.start(REALTIME_SWEEP_MS)
  app.addHook('onClose', async () => hub.stop())
  app.decorate('hub', hub)
  const limits: Limits = { links: new LinkLimiter() }
  // 첫 설정을 마치기 전에는 API 를 모두 막고 화면 파일만 연다. auth 는 `/api/` 밖을 화면으로 보므로 `/trpc` 와 `/ws` 를 뺀다.
  const pages = (path: string) => !/^\/(trpc|ws)(\/|$)/.test(path)
  // `/trpc` 의 401 에는 tRPC 의 모양도 함께 싣는다. 웹과 CLI 는 `error.data.code` 를 읽는다.
  app.addHook('onRequest', async (req, reply) => {
    if (!req.url.startsWith('/trpc')) return
    try {
      await logins.gate(toAuthRequest(req), pages)
    } catch (err) {
      if (!(err instanceof HttpProblem) || err.status !== 401) throw err
      const { body } = toProblemBody(err, { requestId: req.id })
      const problem = { code: 'unauthenticated', requestId: req.id } satisfies Problem
      const data = { code: 'UNAUTHORIZED', httpStatus: 401, problem }
      const error = { message: '초기 설정을 먼저 마쳐야 합니다', code: -32001, data }
      return reply
        .code(401)
        .type('application/problem+json')
        .send({ ...body, error })
    }
  })
  await registerAuth(app, logins, { pages })
  app.addHook('onRequest', async (req, reply) => {
    // `/api/auth/*` 는 같은 검사를 스스로 하고 계약의 오류로 답한다.
    if (req.url.startsWith('/api/auth/') || !rejectsForeignRequest(req, config.publicUrl)) return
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
  app.register(fastifyWebsocket)
  // 라우트는 별도 register 로 감싸야 위의 둘이 먼저 로드된 뒤에 등록된다.
  app.register(async (scope) => {
    // 4xx 는 바깥(core)이 답한다. 5xx 를 여기서 잡는 것은 로그에 어느 경로인지 남기려는 것이다.
    scope.setErrorHandler((err: Error & { statusCode?: number }, req, reply) => {
      if (err.statusCode !== undefined && err.statusCode < 500) throw err
      logInternalError(req.log, err, { requestId: req.id, path: req.routeOptions.url })
      const { status, body } = toProblemBody(err, { requestId: req.id })
      return reply.code(status).type('application/problem+json').send(body)
    })
    scope.register(wsPlugin(hub, socketDeps))
    scope.register(fastifyTRPCPlugin, {
      prefix: '/trpc',
      trpcOptions: {
        router: appRouter,
        createContext: ({ req, res }: CreateFastifyContextOptions) =>
          createContext({ req, res, loginDb: db, tenancy, hub, limits, logins, pool }),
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
