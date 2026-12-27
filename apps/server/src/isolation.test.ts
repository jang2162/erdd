import { sql } from 'drizzle-orm'
import pg from 'pg'
import { uuidv7 } from 'uuidv7'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { grantAppLogin, migrate } from './db/migrate.js'
import { createTenancy, type OrgTx, type Tenancy } from './tenant.js'
import {
  createScratchDb,
  createTestLogin,
  ORG_TABLES,
  type ScratchDb,
  type TestLogin,
} from './testing/db.js'

const url = process.env.DATABASE_URL
type Row = Record<string, unknown>

/** 조직 하나의 행. 조직 데이터의 테이블마다 하나씩이고, 앞의 것을 뒤의 것이 가리킨다. */
function seedRows(orgId: string, userId: string, memberId: string) {
  const id = Object.fromEntries(ORG_TABLES.map((t) => [t, uuidv7()])) as Record<string, string>
  const own = { org_id: orgId, project_id: id.projects }
  const named = { logical_name: 'l', physical_name: 'p' }
  const rows: [string, Row][] = [
    ['projects', { org_id: orgId, name: 'P', dialects: '[]' }],
    ['project_members', { ...own, member_id: memberId, role: 'admin' }],
    ['model_table_groups', { ...own, name: 'g', color: 'c' }],
    ['model_tables', { ...own, ...named, group_id: id.model_table_groups, position: '{}' }],
    [
      'model_domains',
      { ...own, name: 'd', logical_type: 'INT', dialect_types: '{}', allowed_values: '[]' },
    ],
    [
      'model_columns',
      {
        ...own,
        ...named,
        table_id: id.model_tables,
        domain_id: id.model_domains,
        type: 'INT',
        is_pk: true,
        auto_increment: false,
        nullable: false,
        order: 0,
      },
    ],
    ['model_words', { ...own, logical_name: 'l', abbreviation: 'a' }],
    ['model_terms', { ...own, ...named, domain_id: id.model_domains }],
    [
      'model_custom_fields',
      {
        ...own,
        name: 'f',
        target: 'table',
        type: 'text',
        options: '[]',
        required: false,
        order: 0,
      },
    ],
    [
      'model_relationships',
      {
        ...own,
        parent_table_id: id.model_tables,
        child_table_id: id.model_tables,
        column_mappings: '[]',
        cardinality: '1:N',
        identifying: false,
      },
    ],
    [
      'model_indexes',
      { ...own, table_id: id.model_tables, name: 'i', columns: '[]', unique: false },
    ],
    ['model_notes', { ...own, content: 'n', position: '{}', color: 'c' }],
    [
      'revisions',
      { ...own, seq: 1, actor_user_id: userId, source: 'web', ops: '[]', summary: 's' },
    ],
    ['snapshots', { ...own, name: 's', revision_seq: 1, model: '{}' }],
    ['resource_libraries', { org_id: orgId, scope: 'org', name: 'L' }],
    [
      'resource_items',
      { org_id: orgId, library_id: id.resource_libraries, kind: 'word', payload: '{}' },
    ],
    [
      'promotion_requests',
      { ...own, library_id: id.resource_libraries, requester_id: userId, entity_ids: '[]' },
    ],
  ]
  return {
    orgId,
    memberId,
    id,
    rows: rows.map(([t, r]): [string, Row] => [t, { id: id[t], ...r }]),
  }
}
type Seed = ReturnType<typeof seedRows>

/** 다른 조직의 것을 가리킬 수 있는 열과 그 부모. */
const REFERENCES: [table: string, column: string, parent: string][] = [
  ...ORG_TABLES.filter(
    (t) => !['projects', 'resource_libraries', 'resource_items'].includes(t),
  ).map((t): [string, string, string] => [t, 'project_id', 'projects']),
  ['project_members', 'member_id', 'members'],
  ['model_tables', 'group_id', 'model_table_groups'],
  ['model_columns', 'table_id', 'model_tables'],
  ['model_columns', 'domain_id', 'model_domains'],
  ['model_terms', 'domain_id', 'model_domains'],
  ['model_indexes', 'table_id', 'model_tables'],
  ['model_relationships', 'parent_table_id', 'model_tables'],
  ['model_relationships', 'child_table_id', 'model_tables'],
  ['promotion_requests', 'library_id', 'resource_libraries'],
  ['resource_items', 'library_id', 'resource_libraries'],
]

const insert = (tx: OrgTx, table: string, row: Row) =>
  tx.execute(
    sql`INSERT INTO ${sql.identifier(table)} (${sql.join(
      Object.keys(row).map((c) => sql.identifier(c)),
      sql`, `,
    )}) VALUES (${sql.join(
      Object.values(row).map((v) => sql`${v}`),
      sql`, `,
    )})`,
  )
const count = async (tx: OrgTx, query: ReturnType<typeof sql>) => (await tx.execute(query)).rowCount

/** Drizzle 은 질의 오류를 감싸고 원인에 PostgreSQL 의 것을 둔다. */
async function rejection(work: Promise<unknown>): Promise<string> {
  try {
    await work
  } catch (err) {
    const { message, cause } = err as Error
    return cause instanceof Error ? cause.message : message
  }
  return '거절되지 않았다'
}

describe.skipIf(!url)('조직 사이의 격리', () => {
  describe.each(['roles', 'single'] as const)('DB 모드 %s', (mode) => {
    let db: ScratchDb
    let login: TestLogin
    let pool: pg.Pool
    let owner: pg.Pool
    let tenancy: Tenancy
    let a: Seed
    let b: Seed
    const global = { library: uuidv7(), item: uuidv7() }

    beforeAll(async () => {
      login = await createTestLogin()
      const connect = () => {
        const u = new URL(db.url)
        u.username = login.name
        u.password = login.password
        return new pg.Pool({ connectionString: u.href, max: 4 })
      }
      if (mode === 'roles') {
        db = await createScratchDb()
        owner = db.pool
        await migrate(owner)
        await grantAppLogin(owner, login.name)
        pool = connect()
      } else {
        db = await createScratchDb(undefined, login.name)
        pool = owner = connect()
        await migrate(owner)
      }
      tenancy = createTenancy(pool)
    })
    afterAll(async () => {
      await pool.end()
      await db.drop()
      await login.drop()
    })

    beforeEach(async () => {
      await owner.query('TRUNCATE users, organizations CASCADE')
      const org = async (name: string) => {
        const [orgId, userId, memberId] = [uuidv7(), uuidv7(), uuidv7()]
        await owner.query(`INSERT INTO organizations (id, name, kind) VALUES ($1, $2, 'team')`, [
          orgId,
          name,
        ])
        await owner.query(
          `INSERT INTO users (id, email, password_hash, name) VALUES ($1, $2, 'x', $2)`,
          [userId, name],
        )
        await owner.query(
          `INSERT INTO members (id, org_id, user_id, role) VALUES ($1, $2, $3, 'owner')`,
          [memberId, orgId, userId],
        )
        const seed = seedRows(orgId, userId, memberId)
        await tenancy.org(orgId).run(async (tx) => {
          for (const [table, row] of seed.rows) await insert(tx, table, row)
        })
        return seed
      }
      a = await org('a')
      b = await org('b')
      await tenancy.system.run(async (tx) => {
        const scope = { id: global.library, scope: 'global', name: 'G' }
        await insert(tx, 'resource_libraries', scope)
        const item = { id: global.item, library_id: global.library, kind: 'word', payload: '{}' }
        await insert(tx, 'resource_items', item)
      })
    })

    it('시험이 모든 조직 테이블에 행을 넣는다', () => {
      expect(a.rows.map(([t]) => t).sort()).toEqual([...ORG_TABLES].sort())
    })

    it.each(ORG_TABLES)('%s: 다른 조직의 행을 읽고 고치고 지우고 넣지 못한다', async (table) => {
      const t = sql.identifier(table)
      const other = b.id[table]
      const { run } = tenancy.org(a.orgId)
      await run(async (tx) => {
        expect(await count(tx, sql`SELECT 1 FROM ${t} WHERE id = ${a.id[table]}`)).toBe(1)
        expect(await count(tx, sql`SELECT 1 FROM ${t} WHERE org_id <> ${a.orgId}`)).toBe(0)
        expect(await count(tx, sql`SELECT 1 FROM ${t} WHERE id = ${other}`)).toBe(0)
        expect(await count(tx, sql`UPDATE ${t} SET id = id WHERE id = ${other}`)).toBe(0)
        expect(await count(tx, sql`DELETE FROM ${t} WHERE id = ${other}`)).toBe(0)
      })
      const row = b.rows.find(([name]) => name === table)![1]
      expect(await rejection(run((tx) => insert(tx, table, { ...row, id: uuidv7() })))).toContain(
        'row-level security',
      )
      const move = sql`UPDATE ${t} SET org_id = ${b.orgId} WHERE id = ${a.id[table]}`
      expect(await rejection(run((tx) => tx.execute(move)))).toContain('row-level security')
      await tenancy.org(b.orgId).run(async (tx) => {
        expect(await count(tx, sql`SELECT 1 FROM ${t} WHERE id = ${other}`)).toBe(1)
      })
    })

    it.each(REFERENCES)(
      '%s.%s 이 다른 조직의 %s 를 가리키지 못한다',
      async (table, col, parent) => {
        const target = parent === 'members' ? b.memberId : b.id[parent]
        const update = sql`UPDATE ${sql.identifier(table)} SET ${sql.identifier(col)} = ${target}
        WHERE id = ${a.id[table]}`
        expect(await rejection(tenancy.org(a.orgId).run((tx) => tx.execute(update)))).toContain(
          'foreign key',
        )
        // 모든 조직이 보이는 문으로도 어긋난 행은 만들 수 없다
        expect(await rejection(tenancy.system.run((tx) => tx.execute(update)))).toContain(
          'foreign key',
        )
      },
    )

    it('전역 라이브러리는 어느 조직에서나 읽고, 조직의 문으로는 쓰지 못한다', async () => {
      for (const seed of [a, b]) {
        await tenancy.org(seed.orgId).run(async (tx) => {
          for (const [table, id] of [
            ['resource_libraries', global.library],
            ['resource_items', global.item],
          ] as const) {
            const t = sql.identifier(table)
            expect(await count(tx, sql`SELECT 1 FROM ${t} WHERE id = ${id}`)).toBe(1)
            expect(await count(tx, sql`SELECT 1 FROM ${t} WHERE id = ${id} FOR UPDATE`)).toBe(0)
            expect(await count(tx, sql`UPDATE ${t} SET id = id WHERE id = ${id}`)).toBe(0)
            expect(await count(tx, sql`DELETE FROM ${t} WHERE id = ${id}`)).toBe(0)
          }
        })
      }
      const { run } = tenancy.org(a.orgId)
      const library = { id: uuidv7(), scope: 'global', name: 'x' }
      const item = { id: uuidv7(), library_id: global.library, kind: 'word', payload: '{}' }
      const cleared = sql`UPDATE resource_items SET org_id = NULL WHERE id = ${a.id.resource_items}`
      for (const work of [
        (tx: OrgTx) => insert(tx, 'resource_libraries', library),
        (tx: OrgTx) => insert(tx, 'resource_items', item),
        (tx: OrgTx) => tx.execute(cleared),
      ])
        expect(await rejection(run(work))).toContain('row-level security')
    })

    it('조직 라이브러리의 항목에 조직이 빠져도 다른 조직에 보이지 않는다', async () => {
      const id = uuidv7()
      const library_id = a.id.resource_libraries
      await tenancy.system.run((tx) =>
        insert(tx, 'resource_items', { id, library_id, kind: 'word', payload: '{}' }),
      )
      const seen = await tenancy
        .org(b.orgId)
        .run((tx) => count(tx, sql`SELECT 1 FROM resource_items WHERE id = ${id}`))
      expect(seen).toBe(0)
    })

    it('라이브러리의 범위와 조직이 어긋나지 못한다', async () => {
      for (const row of [
        { scope: 'global', org_id: a.orgId },
        { scope: 'org', org_id: null },
      ]) {
        const work = tenancy.system.run((tx) =>
          insert(tx, 'resource_libraries', { id: uuidv7(), name: 'x', ...row }),
        )
        expect(await rejection(work)).toContain('ck_resource_libraries_scope_org')
      }
    })

    it('조직을 정하지 않은 연결에는 한 행도 보이지 않는다', async () => {
      const read = pool.query('SELECT 1 FROM projects').then((r) => `${r.rowCount}행`, String)
      expect(await read).toMatch(mode === 'roles' ? /permission denied/ : /^0행$/)
    })

    it('프로젝트와 멤버를 지우면 딸린 것이 지워지고 다른 조직은 그대로다', async () => {
      const total = () =>
        tenancy.system.run(async (tx) => {
          const of = async (seed: Seed) => {
            let n = 0
            for (const t of ORG_TABLES)
              n += (await count(
                tx,
                sql`SELECT 1 FROM ${sql.identifier(t)} WHERE org_id = ${seed.orgId}`,
              ))!
            return n
          }
          return [await of(a), await of(b)]
        })
      const all = ORG_TABLES.length
      expect(await total()).toEqual([all, all])
      await owner.query('DELETE FROM members WHERE id = $1', [a.memberId])
      expect(await total()).toEqual([all - 1, all])
      const drop = sql`DELETE FROM projects WHERE id = ${a.id.projects}`
      expect(await tenancy.org(a.orgId).run((tx) => count(tx, drop))).toBe(1)
      // 라이브러리와 그 항목만 남는다
      expect(await total()).toEqual([2, all])
    })

    it('org_id 가 있는 테이블에는 모두 정책이 걸려 있다', async () => {
      const { rows } = await owner.query<{ name: string }>(`
        SELECT c.relname AS name FROM pg_class c
        JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'org_id' AND NOT a.attisdropped
        WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p')
          AND NOT (c.relrowsecurity AND c.relforcerowsecurity AND EXISTS (
            SELECT 1 FROM pg_policy p WHERE p.polrelid = c.oid AND p.polname = 'tenant_isolation'))
        ORDER BY 1`)
      // 어느 조직에 속하는지는 조직을 정하기 전에 읽어야 한다(ADR-0002 의 인증 테이블)
      expect(rows.map((r) => r.name)).toEqual(['invitations', 'members'])
    })

    it('조직 데이터에서 org_id 를 비울 수 있는 테이블은 전역 라이브러리의 둘뿐이다', async () => {
      // 다른 테이블에서 비면 어느 조직에도 보이지 않는 행이 된다
      const { rows } = await owner.query<{ name: string }>(
        `SELECT table_name AS name FROM information_schema.columns
         WHERE table_schema = 'public' AND column_name = 'org_id' AND is_nullable = 'YES' ORDER BY 1`,
      )
      const org: readonly string[] = ORG_TABLES
      expect(rows.map((r) => r.name).filter((t) => org.includes(t))).toEqual([
        'resource_items',
        'resource_libraries',
      ])
    })

    it('조직 데이터가 아닌 테이블은 정한 것뿐이다', async () => {
      const { rows } = await owner.query<{ name: string }>(
        `SELECT tablename AS name FROM pg_tables WHERE schemaname = 'public' ORDER BY 1`,
      )
      const org: readonly string[] = ORG_TABLES
      expect(rows.map((r) => r.name).filter((t) => !org.includes(t))).toEqual([
        'access_tokens',
        'invitations',
        'members',
        'organizations',
        'password_reset_tokens',
        'sessions',
        'users',
      ])
    })
  })
})
