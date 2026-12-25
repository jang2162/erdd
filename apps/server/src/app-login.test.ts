import type { FastifyInstance } from 'fastify'
import { uuidv7 } from 'uuidv7'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createAccount } from './services/accounts.js'
import { resetDb } from './testing/db.js'
import { createTestApp, loginAs } from './testing/helpers.js'
import { procedureEntries } from './testing/procedures.js'

const url = process.env.DATABASE_URL

/**
 * 모든 프로시저를 앱 전용 로그인으로 한 번씩 **성공시킨다.** 이 로그인은 `withTenant` 밖에서 조직 데이터를 읽지 못하고,
 * 안에서 비밀번호 해시를 읽지 못한다. 그런 질의가 하나라도 있으면 권한 오류(500)로 여기서 걸린다.
 * 새 프로시저를 만들면 마지막 확인이 실패한다 — 부르는 줄을 더한다.
 */
describe.skipIf(!url)('앱 전용 DB 로그인', () => {
  let app: FastifyInstance
  const log: string[] = []
  const called = new Set<string>()
  const types = new Map(procedureEntries())

  beforeAll(async () => {
    app = await createTestApp(log)
    await resetDb(app.pgPool)
  })
  afterAll(async () => {
    await app.close()
  })

  async function call(session: string | null, path: string, input?: unknown) {
    const query = types.get(path) === 'query'
    const res = await app.inject({
      method: query ? 'GET' : 'POST',
      url: `/trpc/${path}${query && input !== undefined ? `?input=${encodeURIComponent(JSON.stringify(input))}` : ''}`,
      ...(session === null ? {} : { cookies: { erdd_session: session } }),
      ...(query
        ? {}
        : {
            headers: { 'content-type': 'application/json' },
            payload: JSON.stringify(input ?? {}),
          }),
    })
    expect(res.statusCode, `${path}: ${res.body}\n${log.join('')}`).toBe(200)
    called.add(path)
    return res.json().result.data
  }

  // 60번 넘게 부르고 비밀번호 해시도 여러 번이라, 붐비는 컴퓨터에서는 기본 5초를 넘는다.
  it('프로시저가 모두 돈다', { timeout: 30_000 }, async () => {
    await createAccount(app.db, {
      email: 'admin@t.dev',
      name: '관리자',
      password: 'password-a',
      role: 'admin',
    })
    await call(null, 'health.ping')
    await call(null, 'logicalType.parse', 'INT')
    await call(null, 'auth.login', { email: 'admin@t.dev', password: 'password-a' })
    const admin = await loginAs(app, 'admin@t.dev', 'password-a')
    await call(admin, 'auth.me')

    // 계정과 초대
    const invite = await call(admin, 'admin.users.invite', { email: 'b@t.dev' })
    await call(null, 'invitation.peek', { token: invite.token })
    await call(null, 'invitation.accept', {
      token: invite.token,
      name: '비',
      password: 'password-b',
    })
    await call(admin, 'admin.users.invite', { email: 'c@t.dev' })
    const invitations = await call(admin, 'admin.invitations.list')
    await call(admin, 'admin.invitations.revoke', {
      id: invitations.find((i: { email: string }) => i.email === 'c@t.dev').id,
    })
    const users = await call(admin, 'admin.users.list')
    const userB = users.find((u: { email: string }) => u.email === 'b@t.dev').id
    const reset = await call(admin, 'admin.users.resetLink', { userId: userB })
    await call(null, 'auth.peekReset', { token: reset.token })
    await call(null, 'auth.resetPassword', { token: reset.token, newPassword: 'password-b2' })
    await call(admin, 'admin.users.setActive', { userId: userB, isActive: true })
    const b = await loginAs(app, 'b@t.dev', 'password-b2')
    await call(b, 'auth.changePassword', {
      currentPassword: 'password-b2',
      newPassword: 'password-b3',
    })
    await call(admin, 'auth.tokens.create', { name: 'cli' })
    const tokens = await call(admin, 'auth.tokens.list')
    await call(admin, 'auth.tokens.revoke', { id: tokens[0].id })

    // 조직과 멤버
    const org = await call(admin, 'org.create', { name: '팀' })
    await call(admin, 'org.list')
    await call(admin, 'org.members.add', { orgId: org.id, email: 'b@t.dev', role: 'member' })
    const members = await call(admin, 'org.members.list', { orgId: org.id })
    const memberB = members.find((m: { email: string }) => m.email === 'b@t.dev').id
    await call(admin, 'org.members.setRole', { orgId: org.id, memberId: memberB, role: 'member' })
    const orgInvite = await call(admin, 'invitation.create', {
      orgId: org.id,
      email: 'd@t.dev',
      orgRole: 'member',
    })
    await call(admin, 'invitation.listForOrg', { orgId: org.id })
    await call(admin, 'invitation.revoke', { orgId: org.id, id: orgInvite.id })

    // 프로젝트와 모델
    const dialects = ['postgresql']
    const project = await call(admin, 'project.create', { orgId: org.id, name: 'P', dialects })
    const projectId = project.id
    await call(admin, 'project.list', { orgId: org.id })
    await call(b, 'project.list', { orgId: org.id })
    await call(admin, 'project.get', { projectId })
    await call(admin, 'project.update', { projectId, name: 'P2' })
    await call(admin, 'project.members.add', { projectId, memberId: memberB, role: 'editor' })
    const projectMembers = await call(admin, 'project.members.list', { projectId })
    const word = (logicalName: string) => {
      const id = uuidv7()
      return {
        action: 'create',
        entity: 'word',
        entityId: id,
        data: {
          id,
          logicalName,
          abbreviation: 'AB',
          englishName: null,
          description: null,
          origin: null,
        },
      }
    }
    const words = ['하나', '둘', '셋', '넷'].map(word)
    await call(admin, 'model.mutate', { projectId, ops: words.slice(0, 3) })
    await call(b, 'model.push', { projectId, expectedSeq: 1, ops: words.slice(3) })
    await call(b, 'model.get', { projectId })
    await call(b, 'revision.list', { projectId })
    const snapshot = await call(b, 'snapshot.create', { projectId, name: 's' })
    await call(b, 'snapshot.list', { projectId })
    await call(b, 'snapshot.get', { projectId, snapshotId: snapshot.id })
    await call(admin, 'snapshot.restore', { projectId, snapshotId: snapshot.id })
    await call(admin, 'snapshot.delete', { projectId, snapshotId: snapshot.id })

    // 라이브러리. 전역과 조직 둘 다 지난다.
    const payload = words[0]!.data
    const { id: _id, origin: _origin, ...wordPayload } = payload
    const libraries: Record<string, string> = {}
    for (const scope of ['global', 'org']) {
      const at = scope === 'org' ? { scope, orgId: org.id } : { scope }
      const library = await call(admin, 'resource.library.create', { ...at, name: scope })
      const libraryId = library.id
      libraries[scope] = libraryId
      await call(admin, 'resource.library.list', at)
      await call(admin, 'resource.library.update', { libraryId, name: `${scope}2` })
      const item = await call(admin, 'resource.items.create', {
        libraryId,
        kind: 'word',
        payload: { ...wordPayload, logicalName: '항목' },
      })
      expect(Object.keys(item)).not.toContain('orgId')
      await call(admin, 'resource.items.update', {
        itemId: item.id,
        payload: { ...wordPayload, logicalName: '항목2' },
      })
      await call(b, 'resource.items.list', { libraryId })
      await call(b, 'resource.items.page', { libraryId, kind: 'word', offset: 0, limit: 10 })
      const file = await call(b, 'resource.library.export', { libraryId })
      await call(admin, 'resource.library.import', { target: { libraryId }, text: file.text })
      const imported = await call(admin, 'resource.library.import', {
        target: { create: { ...at, name: '가져옴' } },
        text: file.text,
      })
      await call(admin, 'resource.items.remove', { itemId: item.id })
      await call(admin, 'resource.library.remove', { libraryId: imported.libraryId })
    }
    const listed = await call(b, 'resource.library.listForProject', { projectId })
    expect(listed.map((l: { id: string }) => l.id).sort()).toEqual(Object.values(libraries).sort())

    // 승격. 전역으로는 서비스 관리자가 바로 올리고, 조직으로는 요청을 거친다.
    const entry = (n: number) => ({
      entityId: words[n]!.entityId,
      expectedStatus: 'new',
      expectedTargetItemId: null,
      expectedTargetVersion: null,
    })
    for (const [n, libraryId] of [libraries['global'], libraries['org']].entries()) {
      const { inserted } = await call(admin, 'resource.promote', {
        projectId,
        libraryId,
        entries: [entry(n)],
      })
      expect(inserted).toBe(1)
    }
    const libraryId = libraries['org']
    const request = (n: number) =>
      call(b, 'promotion.create', { projectId, libraryId, entityIds: [words[n]!.entityId] })
    const [approve, reject, cancel] = [await request(2), await request(3), await request(3)]
    expect(await call(admin, 'promotion.pendingCount')).toMatchObject({ total: 3 })
    await call(b, 'promotion.listForProject', { projectId })
    await call(admin, 'promotion.listForOrg', { orgId: org.id })
    const detail = await call(admin, 'promotion.get', { requestId: approve.id })
    expect(Object.keys(detail.request)).not.toContain('orgId')
    await call(admin, 'promotion.resolve', { requestId: approve.id, approve: [entry(2)] })
    await call(admin, 'promotion.resolve', { requestId: reject.id, approve: [] })
    await call(b, 'promotion.cancel', { requestId: cancel.id })

    // 지우기
    const pmB = projectMembers.find((m: { email: string }) => m.email === 'b@t.dev').id
    await call(admin, 'project.members.remove', { projectId, projectMemberId: pmB })
    await call(admin, 'org.members.remove', { orgId: org.id, memberId: memberB })
    await call(admin, 'project.delete', { projectId })
    await call(admin, 'auth.logout')

    expect([...types.keys()].filter((path) => !called.has(path))).toEqual([])
    expect(log.filter((line) => line.includes('예상하지 못한 오류'))).toEqual([])
  })
})
