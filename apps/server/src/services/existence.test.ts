import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { eq } from 'drizzle-orm'
import { uuidv7 } from 'uuidv7'
import {
  members,
  projectMembers,
  projects,
  promotionRequests,
  resourceItems,
  resourceLibraries,
  snapshots,
} from '../db/schema.js'
import { resetDb } from '../testing/db.js'
import { createTestApp, loginAs } from '../testing/helpers.js'
import { procedureEntries } from '../testing/procedures.js'
import { createAccount } from './accounts.js'

const url = process.env.DATABASE_URL

/**
 * 볼 수 없는 것과 없는 것의 답이 글자까지 같은지 본다. 조직 데이터의 프로시저를 다른 조직의 ID 와 없는 ID 로 각각 부른다.
 * 부르는 사람은 자기 조직과 프로젝트가 따로 있다. 새 프로시저를 여기에 넣지 않으면 마지막 시험이 실패한다.
 */
describe.skipIf(!url)('볼 수 없는 것은 없는 것과 똑같이 답한다', () => {
  let app: FastifyInstance
  let outsider: string
  type Ids = 'orgId' | 'memberId' | 'projectId' | 'projectMemberId' | 'snapshotId'
  let ids: Record<Ids | 'libraryId' | 'itemId' | 'requestId', string>
  /** 부르는 사람의 프로젝트. */
  let ownProjectId: string
  const call = (token: string, type: 'query' | 'mutation', path: string, input: unknown) =>
    app.inject({
      method: type === 'query' ? 'GET' : 'POST',
      url:
        type === 'query'
          ? `/trpc/${path}?input=${encodeURIComponent(JSON.stringify(input ?? null))}`
          : `/trpc/${path}`,
      cookies: { erdd_session: token },
      headers: type === 'query' ? {} : { 'content-type': 'application/json' },
      ...(type === 'query' ? {} : { payload: JSON.stringify(input) }),
    })

  beforeAll(async () => {
    app = await createTestApp()
    await resetDb(app.pgPool)
    const db = app.db
    const owner = await createAccount(db, {
      email: 'o@t.dev',
      name: '오너',
      password: 'password-o',
      role: 'user',
    })
    await createAccount(db, { email: 'x@t.dev', name: '남', password: 'password-x', role: 'user' })
    const token = await loginAs(app, 'o@t.dev', 'password-o')
    outsider = await loginAs(app, 'x@t.dev', 'password-x')
    const data = async (session: string, path: string, input: unknown) =>
      (await call(session, 'mutation', path, input)).json().result.data
    const project = async (session: string) => {
      const orgId: string = (await data(session, 'org.create', { name: '팀' })).id
      const dialects = ['postgresql']
      return {
        orgId,
        id: (await data(session, 'project.create', { orgId, name: 'P', dialects })).id,
      }
    }
    const { orgId, id: projectId } = await project(token)
    ownProjectId = (await project(outsider)).id
    const snapshot = await data(token, 'snapshot.create', { projectId, name: 's' })
    const memberId = (await db.select().from(members).where(eq(members.orgId, orgId)))[0]!.id
    ids = {
      orgId,
      memberId,
      projectId,
      projectMemberId: uuidv7(),
      snapshotId: snapshot.id,
      libraryId: uuidv7(),
      itemId: uuidv7(),
      requestId: uuidv7(),
    }
    await db.delete(projectMembers).where(eq(projectMembers.projectId, projectId))
    await db
      .insert(projectMembers)
      .values({ id: ids.projectMemberId, orgId, projectId, memberId, role: 'admin' })
    await db
      .insert(resourceLibraries)
      .values({ id: ids.libraryId, scope: 'org', orgId, name: '사전' })
    await db
      .insert(resourceItems)
      .values({ id: ids.itemId, orgId, libraryId: ids.libraryId, kind: 'word', payload: {} })
    await db.insert(promotionRequests).values({
      id: ids.requestId,
      orgId,
      projectId,
      libraryId: ids.libraryId,
      requesterId: owner.id,
      entityIds: [],
    })
  })
  afterAll(async () => {
    await app.close()
  })

  type Key = keyof typeof ids
  const cases: [string, 'query' | 'mutation', Key, Record<string, unknown>][] = [
    ['project.get', 'query', 'projectId', {}],
    ['project.update', 'mutation', 'projectId', { name: 'x' }],
    ['project.delete', 'mutation', 'projectId', {}],
    ['project.members.list', 'query', 'projectId', {}],
    ['project.members.add', 'mutation', 'projectId', { memberId: uuidv7(), role: 'viewer' }],
    ['project.members.remove', 'mutation', 'projectId', { projectMemberId: uuidv7() }],
    ['model.get', 'query', 'projectId', {}],
    ['model.mutate', 'mutation', 'projectId', { ops: [{}] }],
    ['model.push', 'mutation', 'projectId', { expectedSeq: 0, ops: [{}] }],
    ['revision.list', 'query', 'projectId', {}],
    ['snapshot.create', 'mutation', 'projectId', { name: 's' }],
    ['snapshot.list', 'query', 'projectId', {}],
    ['snapshot.get', 'query', 'projectId', { snapshotId: uuidv7() }],
    ['snapshot.delete', 'mutation', 'projectId', { snapshotId: uuidv7() }],
    ['snapshot.restore', 'mutation', 'projectId', { snapshotId: uuidv7() }],
    ['resource.library.listForProject', 'query', 'projectId', {}],
    ['promotion.listForProject', 'query', 'projectId', {}],
    ['promotion.create', 'mutation', 'projectId', { libraryId: uuidv7(), entityIds: [uuidv7()] }],
    [
      'resource.promote',
      'mutation',
      'projectId',
      {
        libraryId: uuidv7(),
        entries: [
          {
            entityId: uuidv7(),
            expectedStatus: 'new',
            expectedTargetItemId: null,
            expectedTargetVersion: null,
          },
        ],
      },
    ],
    ['resource.library.export', 'query', 'libraryId', {}],
    ['resource.library.update', 'mutation', 'libraryId', { name: 'x' }],
    ['resource.library.remove', 'mutation', 'libraryId', {}],
    ['resource.items.list', 'query', 'libraryId', {}],
    ['resource.items.page', 'query', 'libraryId', { kind: 'word', offset: 0, limit: 1 }],
    ['resource.items.create', 'mutation', 'libraryId', { kind: 'word', payload: {} }],
    ['resource.items.update', 'mutation', 'itemId', { payload: {} }],
    ['resource.items.remove', 'mutation', 'itemId', {}],
    ['promotion.get', 'query', 'requestId', {}],
    ['promotion.resolve', 'mutation', 'requestId', { approve: [] }],
    ['promotion.cancel', 'mutation', 'requestId', {}],
  ]
  const answer = async (path: string, type: 'query' | 'mutation', input: unknown) => {
    const res = await call(outsider, type, path, input)
    const { error, result } = res.json()
    if (error === undefined) return { status: res.statusCode, data: result.data }
    return { status: res.statusCode, message: error.message, code: error.data.code }
  }
  it.each(cases)('%s', async (path, type, key, rest) => {
    const hidden = await answer(path, type, { ...rest, [key]: ids[key] })
    expect(hidden.status).toBe(404)
    expect(hidden).toEqual(await answer(path, type, { ...rest, [key]: uuidv7() }))
  })

  // 조직을 고르는 프로시저는 없는 조직에도 「멤버가 아니다」(403)로 답한다.
  const org = (orgId: string) => ({ scope: 'org', orgId })
  const byOrg: [string, 'query' | 'mutation', (orgId: string) => unknown][] = [
    ['project.create', 'mutation', (orgId) => ({ orgId, name: 'x', dialects: ['mysql'] })],
    ['project.list', 'query', (orgId) => ({ orgId })],
    ['promotion.listForOrg', 'query', (orgId) => ({ orgId })],
    ['resource.library.list', 'query', org],
    ['resource.library.create', 'mutation', (orgId) => ({ ...org(orgId), name: 'x' })],
    [
      'resource.library.import',
      'mutation',
      (orgId) => ({ target: { create: { ...org(orgId), name: 'x' } }, text: 'x' }),
    ],
  ]
  it.each(byOrg)('%s (조직)', async (path, type, input) => {
    const hidden = await answer(path, type, input(ids.orgId))
    expect(hidden.status).toBe(403)
    expect(hidden).toEqual(await answer(path, type, input(uuidv7())))
  })

  // 제 프로젝트에서 다른 조직의 것을 가리킨다.
  const entry = {
    entityId: uuidv7(),
    expectedStatus: 'new',
    expectedTargetItemId: null,
    expectedTargetVersion: null,
  }
  const inside: [string, 'query' | 'mutation', Key, Record<string, unknown>][] = [
    ['project.members.add', 'mutation', 'memberId', { role: 'viewer' }],
    ['project.members.remove', 'mutation', 'projectMemberId', {}],
    ['snapshot.get', 'query', 'snapshotId', {}],
    ['snapshot.delete', 'mutation', 'snapshotId', {}],
    ['snapshot.restore', 'mutation', 'snapshotId', {}],
    ['promotion.create', 'mutation', 'libraryId', { entityIds: [uuidv7()] }],
    ['resource.promote', 'mutation', 'libraryId', { entries: [entry] }],
  ]
  it.each(inside)('%s (제 프로젝트에서 다른 조직의 것, %s %s)', async (path, type, key, rest) => {
    const input = (id: string) => ({ projectId: ownProjectId, ...rest, [key]: id })
    const hidden = await answer(path, type, input(ids[key]))
    // 멤버 빼기는 없는 것에도 성공으로 답한다. 남의 것이 남아 있는지는 맨 끝에서 본다.
    expect(hidden.status).toBe(path === 'project.members.remove' ? 200 : 404)
    expect(hidden).toEqual(await answer(path, type, input(uuidv7())))
  })

  it('라이브러리 파일을 남의 라이브러리에 넣지 못한다', async () => {
    const input = (libraryId: string) => ({ target: { libraryId }, text: 'x' })
    const hidden = await answer('resource.library.import', 'mutation', input(ids.libraryId))
    expect(hidden.status).toBe(404)
    expect(hidden).toEqual(await answer('resource.library.import', 'mutation', input(uuidv7())))
  })

  it('내 조직의 것만 센다', async () => {
    const res = await call(outsider, 'query', 'promotion.pendingCount', undefined)
    expect(res.json().result.data).toMatchObject({ total: 0 })
  })

  it('위에서 부른 것이 다른 조직의 데이터를 하나도 바꾸지 않았다', async () => {
    const left = await Promise.all([
      app.db.select().from(projectMembers).where(eq(projectMembers.id, ids.projectMemberId)),
      app.db.select().from(snapshots).where(eq(snapshots.id, ids.snapshotId)),
      app.db.select().from(resourceItems).where(eq(resourceItems.id, ids.itemId)),
      app.db.select().from(projects).where(eq(projects.id, ids.projectId)),
      app.db.select().from(promotionRequests).where(eq(promotionRequests.status, 'pending')),
    ])
    expect(left.map((rows) => rows.length)).toEqual([1, 1, 1, 1, 1])
    expect(left[3][0]).toMatchObject({ name: 'P' })
  })

  it('조직 데이터의 프로시저가 모두 위에 있다', () => {
    const orgData = procedureEntries()
      .map(([path]) => path)
      .filter((path) => /^(project|model|revision|snapshot|resource|promotion)\./.test(path))
    const covered = new Set([...cases, ...byOrg].map(([path]) => path)).add(
      'promotion.pendingCount',
    )
    expect(orgData).toHaveLength(37)
    expect(orgData.filter((path) => !covered.has(path))).toEqual([])
  })
})
