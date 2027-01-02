import { createHmac } from 'node:crypto'
import type { IncomingMessage } from 'node:http'
import type { Socket } from 'node:net'
import { uuidv7 } from 'uuidv7'
import type { FastifyInstance } from 'fastify'
import type { ProjectModel, ServerMessage } from '@erdd/core'
import type { AuthRequest } from '@sillplate/auth'
import type pg from 'pg'
import { adoptUsers } from '../accounts/adopt.js'
import { insertUser } from '../accounts/create.js'
import { hashPassword } from '../auth/password.js'
import { buildServer, type ServerConfig } from '../server.js'
import { inLoginTransaction, openDb } from '../db/client.js'
import { normalizeEmail } from '../services/accounts.js'
import { appDatabaseUrl } from './db.js'
import { authorizeSocket } from '../ws.js'

/** 시험 서버의 로그인 쿠키 이름. 기본 포트와 `http` 주소일 때의 것이다. */
export const SESSION_COOKIE = 'erdd.session_token'
/** 세션 값을 `Cookie` 헤더로. `inject` 의 `cookies` 는 스스로 인코딩하므로 거기에는 쓰지 않는다. */
export const cookieHeader = (session: string) => `${SESSION_COOKIE}=${encodeURIComponent(session)}`
/** `ws.ts` 의 함수에 주는 연결 요청. */
export const socketRequest = (cookie?: string): AuthRequest => ({
  method: 'GET',
  path: '/ws',
  headers: cookie === undefined ? {} : { cookie },
})
/** `injectWS` 의 요청. 그것이 만드는 요청에는 소켓이 없어 상대의 주소를 적어 준다. */
export const upgrade = (headers: Record<string, string>): Partial<IncomingMessage> => ({
  headers,
  socket: { remoteAddress: '127.0.0.1' } as Socket,
})
/** 비밀이 아닌 시험 값. */
export const TEST_AUTH = {
  AUTH_SECRET: 'test-only-test-only-test-only-test-only',
  SECRET_ENCRYPTION_KEYS: `k1:${Buffer.alloc(32, 'a').toString('base64')}`,
}

/** 시험 서버의 설정. `DATABASE_URL` 이 없으면 닿지 않는 주소다 — DB 를 쓰지 않는 시험만 돈다. */
export function testConfig(over: Partial<ServerConfig> = {}): ServerConfig {
  return {
    database: { url: process.env.DATABASE_URL ?? 'postgres://127.0.0.1:1/none', poolMax: 10 },
    port: 3000,
    trustProxy: 'loopback,linklocal,uniquelocal',
    publicUrl: 'http://localhost:3000',
    authSecret: TEST_AUTH.AUTH_SECRET,
    encryptionKeys: TEST_AUTH.SECRET_ENCRYPTION_KEYS,
    log: { level: 'warn', format: 'json' },
    publicValues: { deploymentMode: 'selfhost' },
    ...over,
  }
}

/** 서버 로그는 기본으로 버린다. 로그를 보는 시험은 `log` 에 배열을 준다. */
export async function createTestApp(log: string[] = []): Promise<FastifyInstance> {
  const ownerUrl = process.env.DATABASE_URL
  const config = testConfig()
  if (ownerUrl) config.database = { ...config.database, url: await appDatabaseUrl(ownerUrl) }
  const app = await buildServer(config, { write: (line) => void log.push(line) })
  if (ownerUrl) {
    // 라우터는 이 둘을 쓰지 않는다(앱의 풀을 따로 쥔다). 시험이 자료를 넣고 들여다보는 자리다.
    const owner = openDb({ url: ownerUrl, poolMax: 5 })
    app.db = owner.db
    app.pgPool = owner.pool
    app.addHook('onClose', owner.close)
  }
  await app.ready()
  return app
}

/**
 * 계정과 개인 조직을 만든다. **0.11 부터 쓰던 계정의 모양이다** — 옛 표에 넣고 `migrate` 처럼 옮긴다. 그래서 새 비밀번호의
 * 규칙(12자)을 거치지 않고, 시험들이 짧은 비밀번호로 로그인하는 것이 곧 쓰던 비밀번호가 통하는지의 확인이다.
 */
export async function createAccount(
  app: { pgPool: pg.Pool },
  input: { email: string; name: string; password: string; role: 'admin' | 'user' },
): Promise<{ id: string }> {
  const id = uuidv7()
  const hash = await hashPassword(input.password)
  const user = { ...input, id, hash, email: normalizeEmail(input.email) }
  await inLoginTransaction(app.pgPool, (_tx, client) => insertUser(client, user))
  await adoptUsers(app.pgPool, (line) => {
    throw new Error(line)
  })
  return { id }
}

/** `/api/auth/*` 에 보낸다. */
export const postAuth = (
  app: FastifyInstance,
  path: string,
  body: unknown,
  session?: string,
  headers: Record<string, string> = {},
) =>
  app.inject({
    method: 'POST',
    url: `/api/auth/${path}`,
    headers: { 'content-type': 'application/json', ...headers },
    ...(session === undefined ? {} : { cookies: { [SESSION_COOKIE]: session } }),
    payload: JSON.stringify(body),
  })

/** 로그인해 세션 쿠키 값을 반환한다. */
export async function loginAs(
  app: FastifyInstance,
  email: string,
  password: string,
): Promise<string> {
  const res = await postAuth(app, 'sign-in', { login: email, password })
  if (res.statusCode !== 200) throw new Error(`login failed: ${res.statusCode} ${res.body}`)
  const cookie = res.cookies.find((c) => c.name === SESSION_COOKIE)
  if (!cookie) throw new Error(`세션 쿠키 없음: ${res.body}`)
  return cookie.value
}

/** 인증 앱이 보일 여섯 자리. */
export function totp(secret: string, at = Date.now()): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  const bits = [...secret.replace(/[\s=]/g, '')]
    .map((c) => alphabet.indexOf(c).toString(2).padStart(5, '0'))
    .join('')
  const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => Number.parseInt(b, 2)))
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)))
  const mac = createHmac('sha1', key).update(counter).digest()
  const code = mac.readUInt32BE(mac.at(-1)! & 15) & 0x7fffffff
  return String(code % 1_000_000).padStart(6, '0')
}

/** `ws.ts` 의 함수를 직접 부를 때 준다. */
export const socketDeps = (app: FastifyInstance) => ({
  loginDb: app.db,
  tenancy: app.tenancy,
  logins: app.logins,
})

/** 소켓 없이 그 세션으로 프로젝트의 실시간 채널에 붙는다. 권한 확인은 진짜다. `ops` 는 op 프레임을 기다린다. */
export async function watchProject(app: FastifyInstance, session: string, projectId: string) {
  const auth = await authorizeSocket(
    socketDeps(app),
    socketRequest(cookieHeader(session)),
    projectId,
  )
  if (!auth.ok) throw new Error(`채널에 붙지 못했다: ${auth.code}`)
  const received: ServerMessage[] = []
  const closed: number[] = []
  const handle = app.hub.subscribe(
    { orgId: auth.tenant.orgId, projectId },
    {
      ...auth,
      send: (text) => received.push(JSON.parse(text) as ServerMessage),
      close: (code) => closed.push(code),
    },
  )
  await handle.open(async () => 0)
  return {
    received,
    closed,
    close: () => handle.close(),
    ops: async () => {
      const deadline = Date.now() + 2_000
      for (;;) {
        const hit = received.find((m) => m.type === 'ops')
        if (hit || Date.now() > deadline) return hit
        await new Promise((r) => setTimeout(r, 5))
      }
    },
  }
}

/**
 * core 픽스처의 짧은 id를 UUID로 재매핑한다(DB uuid 컬럼용). 참조 필드도 함께 치환.
 * origin은 건드리지 않는다 — origin.libraryId/sourceId는 라이브러리 id 공간이라
 * 모델 id 재매핑 대상이 아니다. origin을 쓰는 테스트는 실제 UUID를 직접 지정한다.
 */
export function withUuidIds(model: ProjectModel): ProjectModel {
  const map = new Map<string, string>()
  const nid = (old: string): string => {
    if (!map.has(old)) map.set(old, uuidv7())
    return map.get(old)!
  }
  const remapRecord = <T extends { id: string }>(
    rec: Record<string, T>,
    fix: (e: T) => T,
  ): Record<string, T> =>
    Object.fromEntries(
      Object.values(rec).map((e) => {
        const next = fix({ ...e, id: nid(e.id) })
        return [next.id, next]
      }),
    )
  const remapCustom = (custom: Record<string, string>): Record<string, string> =>
    Object.fromEntries(Object.entries(custom).map(([fieldId, v]) => [nid(fieldId), v]))

  return {
    tableGroups: remapRecord(model.tableGroups, (g) => g),
    tables: remapRecord(model.tables, (t) => ({
      ...t,
      groupId: t.groupId === null ? null : nid(t.groupId),
      custom: remapCustom(t.custom),
    })),
    columns: remapRecord(model.columns, (c) => ({
      ...c,
      tableId: nid(c.tableId),
      domainId: c.domainId === null ? null : nid(c.domainId),
      custom: remapCustom(c.custom),
    })),
    relationships: remapRecord(model.relationships, (r) => ({
      ...r,
      parentTableId: nid(r.parentTableId),
      childTableId: nid(r.childTableId),
      columnMappings: r.columnMappings.map((m) => ({
        childColumnId: nid(m.childColumnId),
        parentColumnId: nid(m.parentColumnId),
      })),
    })),
    indexes: remapRecord(model.indexes, (ix) => ({
      ...ix,
      tableId: nid(ix.tableId),
      columns: ix.columns.map((c) => ({ ...c, columnId: nid(c.columnId) })),
    })),
    notes: remapRecord(model.notes, (n) => n),
    domains: remapRecord(model.domains, (d) => d),
    words: remapRecord(model.words, (w) => w),
    terms: remapRecord(model.terms, (t) => ({
      ...t,
      domainId: t.domainId === null ? null : nid(t.domainId),
    })),
    customFields: remapRecord(model.customFields, (f) => f),
  }
}
