import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import Fastify, { type FastifyInstance } from 'fastify'
import fastifyCookie from '@fastify/cookie'
import fastifyStatic from '@fastify/static'
import fastifyWebsocket from '@fastify/websocket'
import { fastifyTRPCPlugin, type CreateFastifyContextOptions } from '@trpc/server/adapters/fastify'
import { appRouter } from './router.js'
import { createContext, sessionCookieName } from './context.js'
import { createDb, type Db } from './db/client.js'
import { RealtimeHub } from './services/realtime.js'
import { wsPlugin } from './ws.js'
import type pg from 'pg'

declare module 'fastify' {
  interface FastifyInstance {
    db: Db | null
    pgPool: pg.Pool | null
    hub: RealtimeHub
  }
}

const webDist = path.resolve(fileURLToPath(new URL('.', import.meta.url)), '../../web/dist')

/**
 * `port` 는 세션 쿠키 이름을 정하는 데만 쓴다(listen 은 부르는 쪽이 한다) — `sessionCookieName`.
 * 주지 않으면 기본 이름이다. 테스트가 `PORT` 환경변수와 무관하게 같은 이름을 쓰는 것도 이 때문이다.
 */
export function buildServer({
  databaseUrl,
  port,
}: { databaseUrl?: string; port?: number } = {}): FastifyInstance {
  // 기본 본문 한도 1 MiB로는 op 5000건(MAX_OPS_PER_MUTATION) 배치가 들어오지 못한다.
  // op 하나가 넉넉히 3 KB라고 봐도 16 MiB면 한도까지 꽉 채운 사전 일괄 등록이 통과한다.
  // tRPC 는 묶은 조회의 이름을 `/trpc/` 뒤에 쉼표로 잇는다. 기본 한도(100자)로는 여섯 개쯤에서 404 가 난다.
  // 5000 은 tRPC 의 Fastify 어댑터 문서가 권하는 값이다. 웹의 묶음 상한(apps/web/src/lib/trpc.ts)보다 커야 한다.
  const app = Fastify({
    logger: false,
    bodyLimit: 16 * 1024 * 1024,
    routerOptions: { maxParamLength: 5000 },
  })

  let db: Db | null = null
  let pool: pg.Pool | null = null
  if (databaseUrl) {
    const created = createDb(databaseUrl)
    db = created.db
    pool = created.pool
    app.addHook('onClose', async () => {
      await pool!.end()
    })
  }
  app.decorate('db', db)
  app.decorate('pgPool', pool)
  const hub = new RealtimeHub()
  app.decorate('hub', hub)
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
        createContext({ req, res, db, hub, sessionCookie }),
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
