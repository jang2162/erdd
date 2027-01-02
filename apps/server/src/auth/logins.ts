import {
  createAuth,
  readCookie,
  type Auth,
  type AuthEvent,
  type AuthRequest,
} from '@sillplate/auth'
import type pg from 'pg'
import { saveAccount } from '../accounts/create.js'
import { keepingLock } from '../accounts/rollback.js'
import type { Config } from '../config.js'
import { DEFAULT_PORT, sessionCookieName } from '../context.js'
import { hashPassword, verifyPassword } from './password.js'
import { sessionIdOf } from './session.js'

/** 옛 로그인에서 이어 준 쿠키와 새 쿠키의 기간. 쓰는 동안에는 하루에 한 번 늘어난다. */
const SESSION_DAYS = 14

/** 이 서버의 로그인. 규칙과 주소는 `@sillplate/auth` 가 갖고, 여기서는 이 앱의 표에 잇는다. */
export type Logins = Auth & {
  /** 아직 새 세션으로 바꾸지 않은 옛 쿠키의 세션 번호. 실시간 연결이 이것으로 확인한다. */
  oldSessionId(request: AuthRequest): Promise<string | null>
  /** 이 서버가 모두에게 2단계 인증을 요구하는가. */
  requiresSecondFactor(): Promise<boolean>
  /** 로그인 이름. 복구 링크는 이것으로 만든다. */
  usernameOf(userId: string): Promise<string>
  /** 이름이나 이메일로 로그인할 수 있는 활성 계정의 번호. 없으면 null. */
  findActive(login: string): Promise<string | null>
  /** 이 가운데 2단계 인증을 켠 사람. */
  withSecondFactor(userIds: readonly string[]): Promise<Set<string>>
}

export function createLogins(deps: {
  pool: pg.Pool
  config: Pick<Config, 'publicUrl' | 'authSecret' | 'encryptionKeys' | 'trustProxy' | 'port'>
  /** 끊은 세션의 번호. 이 프로세스가 끊은 것만 온다. 이것과 다음 것이 끝나야 요청에 답한다. */
  onSessionsEnded?: (ids: string[]) => Promise<void>
  /** 이 사람의 세션이 바뀌었을 수 있다. 옛 쿠키로 연 연결은 번호로 알리지 않아 이것이 따로 필요하다. */
  onUserChanged?: (userId: string) => Promise<void>
  onEvent?: (event: AuthEvent) => void
  onWarning: (message: string) => void
}): Logins {
  const { pool, config } = deps
  const oldCookie = sessionCookieName(config.port)

  const oldSession = async (request: AuthRequest) => {
    const value = readCookie(request, oldCookie)
    if (!value) return null
    const { rows } = await pool.query<{ id: string; userId: string }>(
      `SELECT id, user_id AS "userId" FROM public.sessions WHERE id = $1 AND expires_at > now()`,
      [sessionIdOf(value)],
    )
    return rows[0] ?? null
  }

  const logins: Auth = createAuth({
    pool,
    config: {
      PUBLIC_URL: config.publicUrl,
      DEPLOYMENT_MODE: 'selfhost',
      AUTH_SECRET: config.authSecret,
      TRUST_PROXY: config.trustProxy,
    },
    service: {
      // 쿠키의 이름이 여기서 나온다. 포트를 붙이는 까닭은 `sessionCookieName` 과 같다.
      name: config.port === DEFAULT_PORT ? 'ERDD' : `ERDD ${config.port}`,
      command: 'docker compose exec app erdd-server',
    },
    session: { days: SESSION_DAYS },
    secondFactor: { encryptionKeys: config.encryptionKeys },
    previous: {
      // macOS 는 한글을 풀어쓴 꼴로 보내기도 한다. 새로 정하는 것은 완성형(NFC)으로 저장한다. 쓰던 것은 친 그대로 저장돼 있어
      // 둘 다 견준다.
      password: {
        hash: (password) => hashPassword(password.normalize('NFC')),
        verify: async (hash, password) => {
          const nfc = password.normalize('NFC')
          return (
            (await verifyPassword(password, hash)) ||
            (nfc !== password && (await verifyPassword(nfc, hash)))
          )
        },
      },
      savePassword: (client, { userId, hash }) =>
        client.query(
          `UPDATE public.users SET password_hash = ${keepingLock('$2::text')} WHERE id = $1`,
          [userId, hash],
        ),
      sessions: {
        find: async (request) => (await oldSession(request))?.userId ?? null,
        revoke: async (request) => {
          const session = await oldSession(request)
          if (session) {
            await pool.query('DELETE FROM public.sessions WHERE id = $1', [session.id])
            await deps.onUserChanged?.(session.userId)
          }
          return [`${oldCookie}=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax`]
        },
        revokeAll: (client, userId) =>
          client.query('DELETE FROM public.sessions WHERE user_id = $1', [userId]),
      },
    },
    blockSignIn: async ({ id }) => {
      const { rows } = await pool.query<{ active: boolean }>(
        'SELECT is_active AS active FROM public.users WHERE id = $1',
        [id],
      )
      return rows[0]?.active
        ? null
        : { userMessage: '비활성화된 계정입니다. 관리자에게 문의하세요.' }
    },
    saveAccount,
    ...(deps.onSessionsEnded ? { onSessionsEnded: deps.onSessionsEnded } : {}),
    onEvent: async (event) => {
      deps.onEvent?.(event)
      if (!event.user || event.outcome !== 'success') return
      // 스스로 비밀번호를 바꾼 사람에게는 관리자가 내 둔 재설정 링크가 더 필요하지 않다.
      if (event.action === 'auth.password_changed') await logins.revokeRecoveryLink(event.user.id)
      await deps.onUserChanged?.(event.user.id)
    },
    onWarning: deps.onWarning,
  })

  return {
    ...logins,
    oldSessionId: async (request) => (await oldSession(request))?.id ?? null,
    async requiresSecondFactor() {
      const { rows } = await pool.query<{ required: boolean }>(
        `SELECT sign_in_policy <> 'password' AS required FROM core.instance`,
      )
      return rows[0]!.required
    },
    async usernameOf(userId) {
      const { rows } = await pool.query<{ username: string }>(
        'SELECT username FROM core."user" WHERE id = $1',
        [userId],
      )
      return rows[0]!.username
    },
    async findActive(login) {
      const { rows } = await pool.query<{ id: string }>(
        `SELECT u.id FROM public.users u JOIN core."user" c ON c.id = u.id
         WHERE u.is_active AND (u.email = $1 OR c.username = $1)
         ORDER BY u.email = $1 DESC LIMIT 1`,
        [login],
      )
      return rows[0]?.id ?? null
    },
    async withSecondFactor(userIds) {
      const { rows } = await pool.query<{ id: string }>(
        'SELECT id FROM core."user" WHERE id = ANY($1) AND second_factor',
        [userIds],
      )
      return new Set(rows.map((r) => r.id))
    },
  }
}
