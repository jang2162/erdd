import type { FastifyInstance } from 'fastify'
import { and, eq, gt, inArray } from 'drizzle-orm'
import { parseClientMessage, WS_CLOSE_FORBIDDEN, WS_CLOSE_UNAUTHORIZED } from '@erdd/core'
import { fromIncoming, type AuthRequest } from '@sillplate/auth'
import { HttpProblem } from '@sillplate/http'
import { TRPCError } from '@trpc/server'
import type { Logins } from './auth/logins.js'
import type { Db } from './db/client.js'
import { members, projectMembers, projects, sessions, users } from './db/schema.js'
import { currentSeq } from './services/mutation.js'
import { getProjectAccess, projectRights } from './services/perm.js'
import type { RealtimeHub, VerifyConnections } from './services/realtime.js'
import { tenantsFor } from './system.js'
import type { Tenancy, Tenant } from './tenant.js'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** ping 간격. 2회 연속 pong이 없으면 소켓을 끊는다. */
const HEARTBEAT_MS = 30_000
const MAX_MISSED_PONGS = 2

/** 로그인은 `loginDb` 로, 프로젝트의 역할은 조직의 트랜잭션으로 본다. */
export type SocketDeps = { loginDb: Db; tenancy: Tenancy; logins: Logins }

export type SocketAuth =
  | { ok: true; tenant: Tenant; sessionId: string; userId: string; name: string }
  | { ok: false; code: number }

/**
 * 소켓 업그레이드 인증. 예외를 던지지 않고 close code로 결과를 알린다
 * (핸들러에서 던지면 프로세스 로그만 더럽히고 클라이언트는 이유를 모른다).
 * 판정 기준은 tRPC의 createContext + requireProjectAccess('view')와 동일하다.
 */
export async function authorizeSocket(
  { loginDb, tenancy, logins }: SocketDeps,
  request: AuthRequest,
  projectId: string | undefined,
): Promise<SocketAuth> {
  // UUID가 아닌 projectId를 그대로 넘기면 postgres가 타입 오류를 던진다 — 먼저 거른다.
  if (!projectId || !UUID_RE.test(projectId)) return { ok: false, code: WS_CLOSE_FORBIDDEN }

  let person: Awaited<ReturnType<Logins['peekSession']>>
  try {
    person = await logins.peekSession(request)
  } catch (err) {
    if (err instanceof HttpProblem) return { ok: false, code: WS_CLOSE_FORBIDDEN }
    throw err
  }
  if (!person) return { ok: false, code: WS_CLOSE_UNAUTHORIZED }
  // 번호가 없으면 옛 쿠키다. 배포하는 순간 열려 있던 탭은 HTTP 요청보다 소켓이 먼저 다시 붙어 아직 새 세션이 없다.
  const sessionId = person.session?.id ?? (await logins.oldSessionId(request))
  const row = (
    await loginDb
      .select({ userId: users.id, name: users.name })
      .from(users)
      .where(and(eq(users.id, person.user.id), eq(users.isActive, true)))
  )[0]
  if (!row || !sessionId) return { ok: false, code: WS_CLOSE_UNAUTHORIZED }

  let tenant: Tenant
  try {
    tenant = await tenantsFor(tenancy, loginDb, row.userId).forProject(projectId)
  } catch (err) {
    if (err instanceof TRPCError) return { ok: false, code: WS_CLOSE_FORBIDDEN }
    throw err
  }
  const access = await tenant.run((tx) => getProjectAccess(tx, projectId, row.userId))
  if (!access?.canView) return { ok: false, code: WS_CLOSE_FORBIDDEN }
  return { ok: true, tenant, sessionId, ...row }
}

/**
 * 붙어 있는 연결들을 다시 확인한다. `authorizeSocket` 과 같은 판정이고, 연결 수와 상관없이 질의는 둘이다(옛 쿠키로 연 것이 있으면 하나 더).
 * 질의가 실패하면 그대로 던진다 — 허브가 「모른다」로 다룬다.
 */
export function connectionVerifier({ loginDb, tenancy, logins }: SocketDeps): VerifyConnections {
  return async (channel, conns) => {
    const ids = conns.map((c) => c.sessionId)
    const sessionIds = await logins.liveSessions(ids)
    // 옛 쿠키의 번호는 UUID 가 아니라 해시다. 로그인의 표에는 없다.
    const old = ids.filter((id) => !UUID_RE.test(id))
    if (old.length > 0) {
      const rows = await loginDb
        .select({ id: sessions.id })
        .from(sessions)
        .where(and(inArray(sessions.id, old), gt(sessions.expiresAt, new Date())))
      for (const { id } of rows) sessionIds.add(id)
    }
    const roles = await tenancy.org(channel.orgId).run((tx) =>
      tx
        .select({
          userId: members.userId,
          orgRole: members.role,
          projectRole: projectMembers.role,
        })
        .from(projects)
        .innerJoin(members, eq(members.orgId, projects.orgId))
        .leftJoin(
          projectMembers,
          and(eq(projectMembers.projectId, projects.id), eq(projectMembers.memberId, members.id)),
        )
        .where(
          and(
            eq(projects.id, channel.projectId),
            eq(projects.orgId, channel.orgId),
            inArray(
              members.userId,
              conns.map((c) => c.userId),
            ),
          ),
        ),
    )
    const viewers = new Set(
      roles
        .filter((r) => projectRights(r.orgRole, r.projectRole ?? undefined).canView)
        .map((r) => r.userId),
    )
    return conns.map((c) => {
      if (!sessionIds.has(c.sessionId)) return WS_CLOSE_UNAUTHORIZED
      return viewers.has(c.userId) ? 'ok' : WS_CLOSE_FORBIDDEN
    })
  }
}

/**
 * `/ws?projectId=<uuid>` 라우트. 편집 권한은 여기서 판정하지 않는다 —
 * Viewer도 수신·presence는 되고, 편집 차단은 model.mutate의 'edit' 게이트가 담당한다.
 */
export function wsPlugin(hub: RealtimeHub, deps: SocketDeps) {
  return async function register(app: FastifyInstance): Promise<void> {
    app.get('/ws', { websocket: true }, async (socket, req) => {
      const projectId = (req.query as { projectId?: string }).projectId
      // 중복 쿼리 파라미터(?projectId=a&projectId=b)는 배열이 되어 string이 아니다 — UUID
      // 검사가 toString() 강제변환으로 안전하게 거르긴 하지만, 타입을 정직하게 좁혀둔다.
      if (typeof projectId !== 'string') {
        socket.close(WS_CLOSE_FORBIDDEN)
        return
      }
      let auth: SocketAuth
      try {
        auth = await authorizeSocket(deps, fromIncoming(req.raw), projectId)
      } catch (err) {
        req.log.warn({ error: err }, '실시간 연결을 확인하지 못했습니다')
        socket.close(1011)
        return
      }
      if (!auth.ok) {
        socket.close(auth.code)
        return
      }
      // authorizeSocket이 여러 DB 왕복을 거치는 동안 클라이언트가 이미 연결을 끊었을 수 있다.
      // 이 경우 구독하면 아무도 정리하지 않는 유령 항목이 남는다.
      if (socket.readyState !== socket.OPEN) return

      const { tenant, sessionId, userId, name } = auth
      const handle = hub.subscribe(
        { orgId: tenant.orgId, projectId },
        {
          sessionId,
          userId,
          name,
          send: (text) => socket.send(text),
          close: (code) => socket.close(code),
        },
      )
      let heartbeat: NodeJS.Timeout | undefined
      // subscribe 직후, await 없이 곧바로 close 리스너를 건다 — 그 사이에 close 이벤트가
      // 끼어들 마이크로태스크 틈이 없어야 유령 항목이 남지 않는다.
      socket.on('close', () => {
        if (heartbeat) clearInterval(heartbeat)
        handle.close()
      })

      let missed = 0
      try {
        await handle.open(() => tenant.run((tx) => currentSeq(tx, projectId)))
      } catch {
        // 준비 중 DB 실패 — close 리스너는 이미 걸려 있으니 close()가 정리를 보장한다.
        socket.close(1011)
        return
      }
      if (socket.readyState !== socket.OPEN) return

      // ws의 타입이 apps/server에서 직접 해석되지 않아(전이 의존성) 핸들러 인자가 추론되지 않는다 — 명시한다.
      socket.on('message', (raw: unknown) => {
        const msg = parseClientMessage(String(raw))
        if (msg) handle.setSelections(msg.selections) // 형식 오류는 무시(소켓을 끊지 않는다)
      })

      heartbeat = setInterval(() => {
        if (missed >= MAX_MISSED_PONGS) {
          socket.terminate()
          return
        }
        missed += 1
        socket.ping()
      }, HEARTBEAT_MS)
      // 열린 소켓의 타이머가 프로세스·테스트 종료를 붙잡지 않게 한다.
      heartbeat.unref()
      socket.on('pong', () => {
        missed = 0
      })
    })
  }
}
