import type { FastifyReply, FastifyRequest } from 'fastify'
import { eq } from 'drizzle-orm'
import type pg from 'pg'
import { sessionOf } from '@sillplate/auth/fastify'
import type { Db } from './db/client.js'
import type { Tenancy } from './tenant.js'
import type { RealtimeHub } from './services/realtime.js'
import { accessTokens, users } from './db/schema.js'
import type { LinkLimiter } from './auth/attempt-limit.js'
import type { Logins } from './auth/logins.js'
import { hashToken } from './auth/token.js'

/** 서버가 `PORT` 없이 뜰 때 listen 하는 포트. */
export const DEFAULT_PORT = 3000

/**
 * 0.11 까지의 세션 쿠키 이름. 읽기만 한다 — 받으면 새 쿠키로 바꿔 준다(`auth/logins.ts`).
 * 기본 포트(또는 포트를 모를 때)는 `erdd_session`, 그 밖의 포트는 `erdd_session_<포트>`.
 * ⚠️ 쿠키는 포트를 구분하지 않는다 — 같은 호스트(`127.0.0.1`)에서 포트만 다른 두 서버(워크트리 트랙)가
 * 같은 이름을 쓰면 한쪽 로그인이 다른 쪽 세션을 덮어 끊는다. 새 쿠키도 같은 까닭으로 포트를 붙인다.
 */
export function sessionCookieName(port?: number): string {
  return port === undefined || port === DEFAULT_PORT ? 'erdd_session' : `erdd_session_${port}`
}

/** 초대 링크의 시도 기록. 서버마다 하나다. */
export type Limits = { links: LinkLimiter }

export type SessionUser = { id: string; email: string; name: string; role: 'admin' | 'user' }
export type AuthKind = 'session' | 'token'

export async function createContext({
  req,
  res,
  loginDb,
  tenancy,
  hub,
  limits,
  logins,
  pool,
}: {
  req: FastifyRequest
  res: FastifyReply
  /** 로그인·조직·멤버만 직접 읽고 쓴다. 조직 데이터는 `tenants` 로 닿는다. */
  loginDb: Db
  tenancy: Tenancy
  hub: RealtimeHub
  limits: Limits
  logins: Logins
  pool: pg.Pool
}) {
  let user: SessionUser | null = null
  let authKind: AuthKind | null = null

  const session = await sessionOf(logins, req, res)
  if (session) {
    const row = (await loginDb.select().from(users).where(eq(users.id, session.user.id)))[0]
    if (row?.isActive) {
      user = { id: row.id, email: row.email, name: row.name, role: row.role }
      authKind = 'session'
    }
  }

  // 쿠키로 인증되지 않았을 때만 Bearer 토큰을 본다.
  if (user === null) {
    const header = req.headers['authorization']
    const plain =
      typeof header === 'string' && header.startsWith('Bearer ')
        ? header.slice('Bearer '.length).trim()
        : null
    if (plain) {
      // 해시를 인덱스로 조회하므로 상수시간 비교가 따로 필요 없다 —
      // DB가 돌려준 행이 곧 일치를 뜻한다.
      const rows = await loginDb
        .select({
          tokenId: accessTokens.id,
          revokedAt: accessTokens.revokedAt,
          id: users.id,
          email: users.email,
          name: users.name,
          role: users.role,
          isActive: users.isActive,
        })
        .from(accessTokens)
        .innerJoin(users, eq(accessTokens.userId, users.id))
        .where(eq(accessTokens.tokenHash, hashToken(plain)))
      const row = rows[0]
      if (row && row.isActive && row.revokedAt === null) {
        user = { id: row.id, email: row.email, name: row.name, role: row.role }
        authKind = 'token'
        await loginDb
          .update(accessTokens)
          .set({ lastUsedAt: new Date() })
          .where(eq(accessTokens.id, row.tokenId))
      }
    }
  }

  return { loginDb, tenancy, user, authKind, req, res, hub, limits, logins, pool }
}
export type Context = Awaited<ReturnType<typeof createContext>>
