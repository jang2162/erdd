import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { uuidv7 } from 'uuidv7'
import type { FastifyInstance } from 'fastify'
import { RESOURCE_PAYLOAD_SCHEMAS } from '@erdd/core'
import { resourceItems, resourceLibraries } from '../db/schema.js'
import { resetDb } from '../testing/db.js'
import { createTestApp } from '../testing/helpers.js'
import { ensureStarterGlobalLibrary } from './resource-library.js'

const url = process.env.DATABASE_URL

describe.skipIf(!url)('ensureStarterGlobalLibrary', () => {
  let app: FastifyInstance
  beforeAll(async () => {
    app = await createTestApp()
  })
  afterAll(async () => {
    await app.close()
  })
  beforeEach(async () => {
    await resetDb(app.pgPool)
  })

  it('전역 라이브러리가 없으면 예시 1개를 만든다', async () => {
    await ensureStarterGlobalLibrary(app.tenancy.system)
    const libs = await app.db.select().from(resourceLibraries)
    expect(libs).toHaveLength(1)
    expect(libs[0]!.scope).toBe('global')
    expect(libs[0]!.orgId).toBeNull()
    const items = await app.db.select().from(resourceItems)
    expect(items.length).toBeGreaterThan(0)
    for (const kind of ['domain', 'word', 'term', 'customField'] as const) {
      expect(items.some((i) => i.kind === kind)).toBe(true)
    }
  })

  it('두 번 호출해도 하나만 남는다 (멱등)', async () => {
    await ensureStarterGlobalLibrary(app.tenancy.system)
    await ensureStarterGlobalLibrary(app.tenancy.system)
    expect(await app.db.select().from(resourceLibraries)).toHaveLength(1)
  })

  it('이미 전역 라이브러리가 있으면 아무것도 만들지 않는다', async () => {
    await app.db
      .insert(resourceLibraries)
      .values({ id: uuidv7(), scope: 'global', orgId: null, name: '기존', description: '' })
    await ensureStarterGlobalLibrary(app.tenancy.system)
    const libs = await app.db.select().from(resourceLibraries)
    expect(libs).toHaveLength(1)
    expect(libs[0]!.name).toBe('기존')
  })

  it('용어 항목의 domainId가 같은 라이브러리의 도메인 항목을 가리킨다', async () => {
    await ensureStarterGlobalLibrary(app.tenancy.system)
    const lib = (await app.db.select().from(resourceLibraries))[0]!
    const items = await app.db
      .select()
      .from(resourceItems)
      .where(eq(resourceItems.libraryId, lib.id))
    const domainIds = new Set(items.filter((i) => i.kind === 'domain').map((i) => i.id))
    const linked = items.filter((i) => i.kind === 'term' && i.payload.domainId !== null)
    expect(linked.length).toBeGreaterThan(0)
    for (const term of linked) expect(domainIds.has(String(term.payload.domainId))).toBe(true)
  })

  it('시드된 모든 항목의 payload가 core RESOURCE_PAYLOAD_SCHEMAS[kind]를 통과한다', async () => {
    // 나중에 엔티티 스키마가 바뀌면 시드만 조용히 어긋나 fork 시 400이 나는 것을 막는 잠금 테스트.
    await ensureStarterGlobalLibrary(app.tenancy.system)
    const items = await app.db.select().from(resourceItems)
    expect(items.length).toBeGreaterThan(0)
    for (const item of items) {
      const result = RESOURCE_PAYLOAD_SCHEMAS[item.kind].safeParse(item.payload)
      expect(
        result.success,
        `${item.kind}:${item.id} — ${result.success ? '' : result.error.message}`,
      ).toBe(true)
    }
  })
})
