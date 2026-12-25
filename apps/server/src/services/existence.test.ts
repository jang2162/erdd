import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { uuidv7 } from 'uuidv7'
import { promotionRequests, resourceItems, resourceLibraries } from '../db/schema.js'
import { resetDb } from '../testing/db.js'
import { createTestApp, loginAs } from '../testing/helpers.js'
import { createAccount } from './accounts.js'

const url = process.env.DATABASE_URL

/**
 * 볼 수 없는 것과 없는 것의 답이 글자까지 같은지 본다. ID 를 받는 프로시저를 남의 ID 와 없는 ID 로 각각 부른다.
 * 새 프로시저가 프로젝트·라이브러리·항목·요청의 ID 를 받으면 여기에 더한다.
 */
describe.skipIf(!url)('볼 수 없는 것은 없는 것과 똑같이 답한다', () => {
  let app: FastifyInstance
  let outsider: string
  let ids: Record<'projectId' | 'libraryId' | 'itemId' | 'requestId', string>
  const call = (token: string, type: 'query' | 'mutation', path: string, input: unknown) =>
    app.inject({
      method: type === 'query' ? 'GET' : 'POST',
      url:
        type === 'query'
          ? `/trpc/${path}?input=${encodeURIComponent(JSON.stringify(input))}`
          : `/trpc/${path}`,
      cookies: { erdd_session: token },
      headers: type === 'query' ? {} : { 'content-type': 'application/json' },
      ...(type === 'query' ? {} : { payload: JSON.stringify(input) }),
    })

  beforeAll(async () => {
    app = await createTestApp()
    await resetDb(app.pgPool!)
    const db = app.db!
    const owner = await createAccount(db, {
      email: 'o@t.dev',
      name: '오너',
      password: 'password-o',
      role: 'user',
    })
    await createAccount(db, { email: 'x@t.dev', name: '남', password: 'password-x', role: 'user' })
    const token = await loginAs(app, 'o@t.dev', 'password-o')
    outsider = await loginAs(app, 'x@t.dev', 'password-x')
    const orgId = (await call(token, 'mutation', 'org.create', { name: '팀' })).json().result.data
      .id as string
    const projectId = (
      await call(token, 'mutation', 'project.create', {
        orgId,
        name: 'P',
        dialects: ['postgresql'],
      })
    ).json().result.data.id as string
    ids = { projectId, libraryId: uuidv7(), itemId: uuidv7(), requestId: uuidv7() }
    await db
      .insert(resourceLibraries)
      .values({ id: ids.libraryId, scope: 'org', orgId, name: '사전' })
    await db
      .insert(resourceItems)
      .values({ id: ids.itemId, libraryId: ids.libraryId, kind: 'word', payload: {} })
    await db.insert(promotionRequests).values({
      id: ids.requestId,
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
  it.each(cases)('%s', async (path, type, key, rest) => {
    const answer = async (id: string) => {
      const res = await call(outsider, type, path, { ...rest, [key]: id })
      const { message, data } = res.json().error
      return { status: res.statusCode, message, code: data.code }
    }
    const hidden = await answer(ids[key])
    expect(hidden.status).toBe(404)
    expect(hidden).toEqual(await answer(uuidv7()))
  })
})
