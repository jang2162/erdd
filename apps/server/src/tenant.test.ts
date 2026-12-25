import { sql } from 'drizzle-orm'
import type { FastifyInstance } from 'fastify'
import { uuidv7 } from 'uuidv7'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { organizations, projects } from './db/schema.js'
import type { OrgTx } from './tenant.js'
import { resetDb } from './testing/db.js'
import { createTestApp } from './testing/helpers.js'

const url = process.env.DATABASE_URL

describe.skipIf(!url)('Tenancy', () => {
  let app: FastifyInstance
  const orgId = uuidv7()
  const projectId = uuidv7()
  beforeAll(async () => {
    app = await createTestApp()
  })
  afterAll(async () => {
    await app.close()
  })
  beforeEach(async () => {
    await resetDb(app.pgPool)
    await app.db.insert(organizations).values({ id: orgId, name: '팀', kind: 'team' })
    await app.db
      .insert(projects)
      .values({ id: projectId, orgId, name: '처음', dialects: ['postgresql'] })
  })
  const one = async (tx: OrgTx, text: string) =>
    Object.values((await tx.execute(sql.raw(text))).rows[0]!)[0]
  const nameNow = async () => (await app.db.select().from(projects))[0]!.name

  it('조직과 DB 역할이 걸린 트랜잭션에서 돈다', async () => {
    const tenant = app.tenancy.org(orgId)
    expect(await tenant.run((tx) => one(tx, 'SELECT current_user'))).toBe('app_user')
    expect(await tenant.run((tx) => one(tx, `SELECT current_setting('app.org_id')`))).toBe(orgId)
    expect(await app.tenancy.system.run((tx) => one(tx, 'SELECT current_user'))).toBe('app_system')
  })

  it('던지면 되돌린다', async () => {
    const work = app.tenancy.org(orgId).run(async (tx) => {
      await tx.update(projects).set({ name: '바뀜' })
      throw new Error('그만')
    })
    await expect(work).rejects.toThrow('그만')
    expect(await nameNow()).toBe('처음')
  })

  it('transaction() 을 부르면 바깥을 커밋하지 않고 실패한다', async () => {
    const work = app.tenancy.org(orgId).run(async (tx) => {
      await tx.update(projects).set({ name: '바뀜' })
      await (tx as unknown as typeof app.db).transaction(async () => undefined)
    })
    await expect(work).rejects.toThrow('transaction()')
    expect(await nameNow()).toBe('처음')
  })

  it('snapshot 은 한 시점을 보고, 돌려준 연결에 격리 수준을 남기지 않는다', async () => {
    const tenant = app.tenancy.org(orgId)
    const isolation = `SELECT current_setting('transaction_isolation')`
    const seen = await tenant.snapshot(async (tx) => {
      expect(await one(tx, isolation)).toBe('repeatable read')
      const read = async () => (await tx.select({ name: projects.name }).from(projects))[0]!.name
      const before = await read()
      await app.db.update(projects).set({ name: '그사이' })
      return [before, await read()]
    })
    expect(seen).toEqual(['처음', '처음'])
    // 풀이 가진 연결을 모두 지나게 함께 부른다.
    const levels = await Promise.all(
      Array.from({ length: 10 }, () => tenant.run((tx) => one(tx, isolation))),
    )
    expect(new Set(levels)).toEqual(new Set(['read committed']))
  })

  it('실패가 이어져도 연결을 흘리지 않는다', async () => {
    const tenant = app.tenancy.org(orgId)
    for (let i = 0; i < 25; i++) {
      await expect(tenant.run((tx) => one(tx, 'SELECT nope'))).rejects.toThrow()
    }
    expect(await tenant.run((tx) => one(tx, 'SELECT 1'))).toBe(1)
  })
})
