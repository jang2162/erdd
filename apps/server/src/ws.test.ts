import { randomBytes } from 'node:crypto'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { eq } from 'drizzle-orm'
import { uuidv7 } from 'uuidv7'
import {
  parseServerMessage,
  WS_CLOSE_FORBIDDEN,
  WS_CLOSE_UNAUTHORIZED,
  type ServerMessage,
} from '@erdd/core'
import { sessionIdOf } from './auth/session.js'
import { projectMembers, sessions } from './db/schema.js'
import { resetDb } from './testing/db.js'
import {
  cookieHeader,
  createAccount,
  createTestApp,
  loginAs,
  postAuth,
  SESSION_COOKIE,
  socketDeps,
  socketRequest,
  totp,
  upgrade,
} from './testing/helpers.js'
import { authorizeSocket } from './ws.js'

const url = process.env.DATABASE_URL

function post(app: FastifyInstance, path: string, token: string, input: unknown) {
  return app.inject({
    method: 'POST',
    url: `/trpc/${path}`,
    cookies: { [SESSION_COOKIE]: token },
    headers: { 'content-type': 'application/json' },
    payload: JSON.stringify(input),
  })
}

function noteCreateOp() {
  const id = uuidv7()
  return {
    action: 'create',
    entity: 'note',
    entityId: id,
    data: { id, content: '메모', position: { x: 0, y: 0 }, color: '#fff' },
  }
}

/**
 * injectWS로 접속하되 리스너를 onInit에서 먼저 붙인다 — 서버가 열리자마자 보내는 ready나
 * 즉시 close를 놓치면 테스트가 통과할 수 없는 조건에서 영원히 기다리게 된다.
 * 도착한 프레임을 버퍼에 쌓아두므로 next()를 나중에 불러도 안전하다.
 */
async function connect(app: FastifyInstance, path: string, cookie?: string) {
  const frames: ServerMessage[] = []
  const waiters: { match: (m: ServerMessage) => boolean; resolve: (m: ServerMessage) => void }[] =
    []
  let closeCode: number | null = null
  const closeWaiters: ((code: number) => void)[] = []

  const socket = await app.injectWS(path, upgrade(cookie ? { cookie } : {}), {
    onInit: (ws) => {
      ws.on('message', (data: unknown) => {
        const msg = parseServerMessage(String(data))
        if (!msg) return
        frames.push(msg)
        const i = waiters.findIndex((w) => w.match(msg))
        if (i >= 0) waiters.splice(i, 1)[0]!.resolve(msg)
      })
      ws.on('close', (code: number) => {
        closeCode = code
        closeWaiters.splice(0).forEach((r) => r(code))
      })
    },
  })

  return {
    socket,
    frames,
    next: (match: (m: ServerMessage) => boolean, timeoutMs = 3000) =>
      new Promise<ServerMessage>((resolve, reject) => {
        const hit = frames.find(match)
        if (hit) {
          resolve(hit)
          return
        }
        waiters.push({ match, resolve })
        setTimeout(
          () => reject(new Error(`타임아웃 — 받은 프레임: ${JSON.stringify(frames)}`)),
          timeoutMs,
        )
      }),
    closed: () =>
      new Promise<number>((resolve) => {
        if (closeCode !== null) {
          resolve(closeCode)
          return
        }
        closeWaiters.push(resolve)
      }),
  }
}

/** 조건이 참이 될 때까지 짧은 간격으로 폴링한다(비동기 정리 타이밍을 기다릴 때 씀). */
async function waitUntil(check: () => boolean, timeoutMs = 2000): Promise<void> {
  const start = Date.now()
  while (!check()) {
    if (Date.now() - start > timeoutMs) throw new Error('타임아웃 — 조건이 충족되지 않았다')
    await new Promise((r) => setTimeout(r, 5))
  }
}

describe.skipIf(!url)('ws', () => {
  let app: FastifyInstance
  let token: string
  let projectId: string
  let userId: string
  let orgId: string

  beforeAll(async () => {
    app = await createTestApp()
  })
  afterAll(async () => {
    await app.close()
  })
  beforeEach(async () => {
    await resetDb(app.pgPool)
    const account = await createAccount(app, {
      email: 'o@t.dev',
      name: '오너',
      password: 'password-o',
      role: 'user',
    })
    userId = account.id
    token = await loginAs(app, 'o@t.dev', 'password-o')
    orgId = (await post(app, 'org.create', token, { name: '팀' })).json().result.data.id
    projectId = (
      await post(app, 'project.create', token, {
        orgId,
        name: 'P',
        dialects: ['postgresql'],
      })
    ).json().result.data.id
  })

  describe('authorizeSocket', () => {
    const ask = (session: string, id = projectId) =>
      authorizeSocket(socketDeps(app), socketRequest(cookieHeader(session)), id)

    it('세션 쿠키가 없으면 4401', async () => {
      expect(await authorizeSocket(socketDeps(app), socketRequest(), projectId)).toEqual({
        ok: false,
        code: WS_CLOSE_UNAUTHORIZED,
      })
    })

    it('없는 세션 토큰이면 4401', async () => {
      expect(await ask(uuidv7())).toEqual({
        ok: false,
        code: WS_CLOSE_UNAUTHORIZED,
      })
    })

    it('projectId가 UUID가 아니면 DB에 닿기 전에 4403', async () => {
      expect(await ask(token, 'not-a-uuid')).toEqual({
        ok: false,
        code: WS_CLOSE_FORBIDDEN,
      })
    })

    it('멤버가 아닌 프로젝트면 4403', async () => {
      await createAccount(app, {
        email: 'x@t.dev',
        name: '외부',
        password: 'password-x',
        role: 'user',
      })
      const outsider = await loginAs(app, 'x@t.dev', 'password-x')
      expect(await ask(outsider)).toEqual({
        ok: false,
        code: WS_CLOSE_FORBIDDEN,
      })
    })

    it('접근 권한이 있으면 사용자 정보를 반환한다', async () => {
      expect(await ask(token)).toMatchObject({
        ok: true,
        tenant: { orgId },
        userId,
        name: '오너',
      })
    })

    it('악수는 세션을 늘리지 않는다 — 응답에 쿠키를 실을 수 없어 브라우저와 어긋난다', async () => {
      await app.pgPool.query(`UPDATE core.session SET expires_at = now() + interval '12 days'`)
      expect(await ask(token)).toMatchObject({ ok: true })
      const { rows } = await app.pgPool.query(
        `SELECT max(expires_at) < now() + interval '13 days' AS same FROM core.session`,
      )
      expect(rows).toEqual([{ same: true }])
    })
  })

  describe('/ws', () => {
    it('접속하면 ready를 받고, 이후 mutation의 op를 브로드캐스트받는다', async () => {
      const c = await connect(app, `/ws?projectId=${projectId}`, cookieHeader(token))
      const ready = await c.next((m) => m.type === 'ready')
      expect(ready).toEqual({
        type: 'ready',
        seq: 0,
        peers: [{ userId, name: '오너', selections: [] }],
      })

      const op = noteCreateOp()
      expect((await post(app, 'model.mutate', token, { projectId, ops: [op] })).statusCode).toBe(
        200,
      )

      expect(await c.next((m) => m.type === 'ops')).toEqual({
        type: 'ops',
        seq: 1,
        ops: [op],
        actorUserId: userId,
        actorName: '오너',
      })
      c.socket.terminate()
    })

    it('형식이 틀린 selection 프레임은 무시할 뿐 소켓을 끊지 않는다', async () => {
      // selections가 배열이 된 뒤로 형식 오류의 가짓수가 넓어졌다(JSON 깨짐 / 필드 누락 /
      // 배열 아님 / 원소 오류). 어느 것도 소켓을 끊으면 안 된다 — 끊으면 옛 탭이 접속조차 못 한다.
      const c = await connect(app, `/ws?projectId=${projectId}`, cookieHeader(token))
      await c.next((m) => m.type === 'ready')
      for (const bad of [
        '{{{',
        JSON.stringify({ type: 'selection' }),
        JSON.stringify({ type: 'selection', selections: 't1' }),
        JSON.stringify({ type: 'selection', selections: [{ kind: 'column', id: 'c1' }] }),
      ])
        c.socket.send(bad)

      // 소켓이 살아 있어야 그 다음 정상 프레임이 presence로 되돌아온다.
      c.socket.send(
        JSON.stringify({ type: 'selection', selections: [{ kind: 'table', id: 't1' }] }),
      )
      expect(
        await c.next((m) => m.type === 'presence' && m.peers.some((p) => p.selections.length > 0)),
      ).toEqual({
        type: 'presence',
        peers: [{ userId, name: '오너', selections: [{ kind: 'table', id: 't1' }] }],
      })
      expect(app.hub.connectionCount({ orgId, projectId })).toBe(1)
      c.socket.terminate()
    })

    it('인증 없이 접속하면 4401로 닫힌다', async () => {
      const c = await connect(app, `/ws?projectId=${projectId}`)
      expect(await c.closed()).toBe(WS_CLOSE_UNAUTHORIZED)
    })

    it('ready 준비 중 DB 조회가 실패하면 1011(정보성 코드)로 닫는다', async () => {
      const mutation = await import('./services/mutation.js')
      const spy = vi.spyOn(mutation, 'currentSeq').mockRejectedValueOnce(new Error('DB down'))
      const c = await connect(app, `/ws?projectId=${projectId}`, cookieHeader(token))
      expect(await c.closed()).toBe(1011)
      spy.mockRestore()
    })

    it('구독 이후 대기 중인 비동기 작업(currentSeq) 도중 클라이언트가 끊겨도 허브에 유령 항목이 남지 않는다', async () => {
      // authorizeSocket 이후 hub.subscribe·close 리스너 등록까지는 끝났지만 currentSeq는
      // 아직 끝나지 않은 상태를 인위적으로 만든다 — 정리 순서(subscribe 직후 close 리스너를
      // 건다)가 지켜지는지 확인하는 것이 이 테스트의 핵심이다. 리스너가 currentSeq 완료 이후에야
      // 걸리는 회귀 버전이면 아래 두 번째 waitUntil이 타임아웃으로 실패한다.
      const mutation = await import('./services/mutation.js')
      let releasePending: (() => void) | undefined
      const spy = vi.spyOn(mutation, 'currentSeq').mockImplementationOnce(
        () =>
          new Promise<number>((resolve) => {
            releasePending = () => resolve(0)
          }),
      )
      const c = await connect(app, `/ws?projectId=${projectId}`, cookieHeader(token))
      await waitUntil(() => app.hub.connectionCount({ orgId, projectId }) === 1)
      c.socket.terminate() // currentSeq가 여전히 대기 중인 상태에서 클라이언트가 끊긴다
      await waitUntil(() => app.hub.connectionCount({ orgId, projectId }) === 0)
      expect(app.hub.connectionCount({ orgId, projectId })).toBe(0)
      releasePending?.()
      spy.mockRestore()
    })
  })

  /**
   * 권한이 사라지는 길마다 붙어 있던 연결이 닫히고, 그 뒤의 변경을 받지 못하는지 본다. 오너가 바꾸고 편집자가 지켜본다.
   * 닫힌 것만 보면 부족하다 — 닫히기 전에 내용이 먼저 나갈 수 있다. 그래서 마지막에 받은 op 가 없는 것까지 본다.
   */
  describe('붙어 있는 연결의 권한', () => {
    let editor: { id: string; session: string; memberId: string; projectMemberId: string }
    let admin: string

    beforeEach(async () => {
      const { id } = await createAccount(app, {
        email: 'e@t.dev',
        name: '편집자',
        password: 'password-e',
        role: 'user',
      })
      await createAccount(app, {
        email: 'a@t.dev',
        name: '관리자',
        password: 'password-a',
        role: 'admin',
      })
      admin = await loginAs(app, 'a@t.dev', 'password-a')
      const memberId = (
        await post(app, 'org.members.add', token, { orgId, email: 'e@t.dev', role: 'member' })
      ).json().result.data.id as string
      await post(app, 'project.members.add', token, { projectId, memberId, role: 'editor' })
      const [pm] = await app.db
        .select({ id: projectMembers.id })
        .from(projectMembers)
        .where(eq(projectMembers.memberId, memberId))
      editor = {
        id,
        memberId,
        projectMemberId: pm!.id,
        session: await loginAs(app, 'e@t.dev', 'password-e'),
      }
    })

    const ok = async (res: Promise<{ statusCode: number; body: string }>, expected = 200) => {
      const { statusCode, body } = await res
      expect(statusCode, body).toBe(expected)
    }
    const other = () => loginAs(app, 'e@t.dev', 'password-e')

    const ways: [string, number, () => Promise<unknown>][] = [
      ['로그아웃', WS_CLOSE_UNAUTHORIZED, () => ok(post(app, 'auth.logout', editor.session, {}))],
      [
        '다른 기기에서 비밀번호 변경',
        WS_CLOSE_UNAUTHORIZED,
        async () =>
          ok(
            postAuth(
              app,
              'change-password',
              { currentPassword: 'password-e', newPassword: 'river-stone-42' },
              await other(),
            ),
            204,
          ),
      ],
      [
        '다른 기기에서 2단계 인증 등록',
        WS_CLOSE_UNAUTHORIZED,
        async () => {
          const session = await other()
          const start = (await postAuth(app, 'totp/setup', {}, session)).json()
          const body = { state: start.state, code: totp(start.secret) }
          await ok(postAuth(app, 'totp', body, session))
        },
      ],
      [
        '비밀번호 재설정',
        WS_CLOSE_UNAUTHORIZED,
        async () => {
          const link = await post(app, 'admin.users.resetLink', admin, { userId: editor.id })
          const key = link.json().result.data.url.split('#')[1]
          await ok(postAuth(app, 'recover', { key, password: 'river-stone-42' }), 204)
        },
      ],
      [
        '계정 비활성화',
        WS_CLOSE_UNAUTHORIZED,
        () => ok(post(app, 'admin.users.setActive', admin, { userId: editor.id, isActive: false })),
      ],
      [
        '조직에서 내보내기',
        WS_CLOSE_FORBIDDEN,
        () => ok(post(app, 'org.members.remove', token, { orgId, memberId: editor.memberId })),
      ],
      [
        '프로젝트에서 내보내기',
        WS_CLOSE_FORBIDDEN,
        () =>
          ok(
            post(app, 'project.members.remove', token, {
              projectId,
              projectMemberId: editor.projectMemberId,
            }),
          ),
      ],
    ]
    it.each(ways)('%s 뒤에는 바로 닫히고 변경을 받지 못한다', async (_name, code, revoke) => {
      const c = await connect(app, `/ws?projectId=${projectId}`, cookieHeader(editor.session))
      const owner = await connect(app, `/ws?projectId=${projectId}`, cookieHeader(token))
      await c.next((m) => m.type === 'ready')
      await owner.next((m) => m.type === 'ready')

      await revoke()
      // 응답이 온 시점에 이미 목록에 없다 — 주기적인 확인을 기다리지 않는다.
      expect(app.hub.connectionCount({ orgId, projectId })).toBe(1)
      await ok(post(app, 'model.mutate', token, { projectId, ops: [noteCreateOp()] }))

      expect(await c.closed()).toBe(code)
      await owner.next((m) => m.type === 'ops') // 남은 사람은 그대로 받는다
      expect(c.frames.filter((m) => m.type === 'ops')).toEqual([])
      owner.socket.terminate()
    })

    it('조직 역할이 내려가 볼 수 없게 되면 닫힌다', async () => {
      // 조직 관리자는 프로젝트 역할이 없어도 본다. 멤버로 내려가면 볼 수 없다.
      await post(app, 'project.members.remove', token, {
        projectId,
        projectMemberId: editor.projectMemberId,
      })
      const setRole = (role: string) =>
        ok(post(app, 'org.members.setRole', token, { orgId, memberId: editor.memberId, role }))
      await setRole('admin')
      const c = await connect(app, `/ws?projectId=${projectId}`, cookieHeader(editor.session))
      await c.next((m) => m.type === 'ready')
      await setRole('member')
      expect(await c.closed()).toBe(WS_CLOSE_FORBIDDEN)
    })

    it('프로젝트를 지우면 모두 닫힌다', async () => {
      const c = await connect(app, `/ws?projectId=${projectId}`, cookieHeader(editor.session))
      await c.next((m) => m.type === 'ready')
      await ok(post(app, 'project.delete', token, { projectId }))
      expect(await c.closed()).toBe(WS_CLOSE_FORBIDDEN)
    })

    it('앱을 거치지 않고 DB 에서 바뀌어도 다음 변경을 받지 못한다', async () => {
      const c = await connect(app, `/ws?projectId=${projectId}`, cookieHeader(editor.session))
      await c.next((m) => m.type === 'ready')
      await app.pgPool.query(
        `UPDATE core.session SET expires_at = now() - interval '1 second' WHERE user_id = $1`,
        [editor.id],
      )
      await ok(post(app, 'model.mutate', token, { projectId, ops: [noteCreateOp()] }))
      expect(await c.closed()).toBe(WS_CLOSE_UNAUTHORIZED)
      expect(c.frames.filter((m) => m.type === 'ops')).toEqual([])
    })

    /**
     * 배포하는 순간 열려 있던 편집기다. 서버가 바뀌면 HTTP 요청보다 소켓이 먼저 옛 쿠키로 다시 붙는다. 막으면 모든 사람이
     * 새로고침해야 한다.
     */
    describe('옛 쿠키로 연 연결', () => {
      let old: string
      beforeEach(async () => {
        const cookie = randomBytes(32).toString('base64url')
        const expiresAt = new Date(Date.now() + 60_000)
        await app.db
          .insert(sessions)
          .values({ id: sessionIdOf(cookie), userId: editor.id, expiresAt })
        old = `erdd_session=${cookie}`
      })

      it('붙어서 남의 편집을 받고, 새 세션을 만들지 않는다', async () => {
        const before = await app.pgPool.query('SELECT count(*)::int AS n FROM core.session')
        const c = await connect(app, `/ws?projectId=${projectId}`, old)
        await c.next((m) => m.type === 'ready')
        await ok(post(app, 'model.mutate', token, { projectId, ops: [noteCreateOp()] }))
        await c.next((m) => m.type === 'ops')
        const after = await app.pgPool.query('SELECT count(*)::int AS n FROM core.session')
        expect(after.rows).toEqual(before.rows)
        c.socket.terminate()
      })

      it.each(ways.filter(([, code]) => code === WS_CLOSE_UNAUTHORIZED).slice(1))(
        '%s 뒤에는 바로 닫힌다',
        async (_name, code, revoke) => {
          const c = await connect(app, `/ws?projectId=${projectId}`, old)
          await c.next((m) => m.type === 'ready')
          await revoke()
          expect(await c.closed()).toBe(code)
        },
      )
    })

    it('질의가 실패하는 동안 끊지 않고 보내지 않으며, 돌아오면 이어진다', async () => {
      const c = await connect(app, `/ws?projectId=${projectId}`, cookieHeader(editor.session))
      await c.next((m) => m.type === 'ready')
      await app.pgPool.query('ALTER TABLE project_members RENAME TO project_members_away')
      try {
        app.hub.publishOps(
          { orgId, projectId },
          { seq: 5, ops: [], actorUserId: userId, actorName: '오너' },
        )
        await new Promise((r) => setTimeout(r, 100))
        expect(c.frames.filter((m) => m.type === 'ops')).toEqual([])
        expect(c.socket.readyState).toBe(c.socket.OPEN)
      } finally {
        await app.pgPool.query('ALTER TABLE project_members_away RENAME TO project_members')
      }
      await c.next((m) => m.type === 'ready' && m.seq === 5, 4000)
      c.socket.terminate()
    })
  })
})
