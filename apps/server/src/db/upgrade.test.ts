import { randomUUID } from 'node:crypto'
import { getDbMode } from '@sillplate/db'
import pg from 'pg'
import { afterEach, describe, expect, it } from 'vitest'
import { createScratchDb, FIXTURE_090, type ScratchDb } from '../testing/db.js'
import { grantAppLogin, migrate, orgMismatches, PROJECT_TABLES } from './migrate.js'

const url = process.env.DATABASE_URL

describe.skipIf(!url)('0.9.0 에서 올리기', () => {
  const cleanup: (() => Promise<unknown>)[] = []
  afterEach(async () => {
    for (const fn of cleanup.splice(0).reverse()) await fn()
  })
  const scratch = async (file?: URL, owner?: string): Promise<ScratchDb> => {
    const db = await createScratchDb(file, owner)
    cleanup.push(db.drop)
    return db
  }
  /** 시험이 끝나면 지우는 로그인. */
  const login = (): string => {
    const name = `erdd_t_${randomUUID().slice(0, 8)}`
    // 맨 앞에 넣어 맨 나중에 지운다 — 이 로그인의 것이 든 DB 가 먼저 없어져야 한다.
    cleanup.unshift(async () => {
      const client = new pg.Client({ connectionString: url! })
      await client.connect()
      await client.query(`DROP ROLE IF EXISTS ${name}`).finally(() => client.end())
    })
    return name
  }
  const connect = (db: ScratchDb, user: string, password: string): pg.Pool => {
    const u = new URL(db.url)
    u.username = user
    u.password = encodeURIComponent(password)
    const pool = new pg.Pool({ connectionString: u.href })
    cleanup.push(() => pool.end())
    return pool
  }
  /** 행의 내용. `org_id` 는 빼고 본다. 세션은 0016 이 ID 를 해시로 바꾸므로 보지 않는다. */
  const contents = async (pool: pg.Pool) => {
    const out: Record<string, unknown[]> = {}
    for (const t of [
      ...PROJECT_TABLES,
      'projects',
      'resource_libraries',
      'resource_items',
      'users',
      'members',
      'organizations',
      'invitations',
    ]) {
      const { rows } = await pool.query(
        `SELECT to_jsonb(t) ${PROJECT_TABLES.includes(t as never) || t === 'resource_items' ? "- 'org_id'" : ''} AS row FROM public.${t} t ORDER BY id`,
      )
      out[t] = rows.map((r) => r.row)
    }
    return out
  }

  it('내용은 그대로이고 모든 행에 그 프로젝트의 조직이 적힌다', async () => {
    const { pool } = await scratch(FIXTURE_090)
    const before = await contents(pool)
    const log: string[] = []
    await migrate(pool, (line) => log.push(line))
    expect(await contents(pool)).toEqual(before)
    expect(await orgMismatches(pool)).toEqual({})
    expect(log).toContain('조직이 어긋난 행: 없음')
    for (const t of PROJECT_TABLES) {
      const { rows } = await pool.query(`SELECT count(*)::int AS n FROM ${t} WHERE org_id IS NULL`)
      expect([t, rows[0].n]).toEqual([t, 0])
    }
    const globals = await pool.query(
      `SELECT count(*)::int AS n FROM resource_items i JOIN resource_libraries l ON l.id = i.library_id
       WHERE l.scope = 'global' AND i.org_id IS NULL`,
    )
    expect(globals.rows[0].n).toBeGreaterThan(0)
  })

  it('org_id 를 모르는 0.9.0 이 넣은 행에도 조직이 적힌다 — 되돌린 서버', async () => {
    const { pool } = await scratch(FIXTURE_090)
    await migrate(pool)
    const { rows } = await pool.query(
      `INSERT INTO model_notes (id, project_id, content, position, color)
       SELECT gen_random_uuid(), id, 'c', '{}', 'x' FROM projects LIMIT 1
       RETURNING org_id = (SELECT org_id FROM projects p WHERE p.id = project_id) AS same`,
    )
    expect(rows).toEqual([{ same: true }])
    const item = await pool.query(
      `INSERT INTO resource_items (id, library_id, kind, payload)
       SELECT gen_random_uuid(), id, 'word', '{}' FROM resource_libraries WHERE scope = 'global' LIMIT 1
       RETURNING org_id`,
    )
    expect(item.rows).toEqual([{ org_id: null }])
  })

  it('다른 조직의 멤버를 가리키는 옛 행을 세어 알린다', async () => {
    const { pool } = await scratch(FIXTURE_090)
    await pool.query(
      `UPDATE project_members SET member_id =
         (SELECT m.id FROM members m, projects p WHERE p.id = project_members.project_id AND m.org_id <> p.org_id LIMIT 1)
       WHERE id = (SELECT id FROM project_members ORDER BY id LIMIT 1)`,
    )
    const log: string[] = []
    await migrate(pool, (line) => log.push(line))
    expect(log.at(-1)).toBe('조직이 어긋난 행이 있습니다: project_members 1건')
  })

  it('앱 로그인은 조직 데이터를 직접 읽지 못하고, 비밀번호가 바뀌면 따라간다', async () => {
    const db = await scratch(FIXTURE_090)
    await migrate(db.pool)
    const name = login()
    await grantAppLogin(db.pool, name, `first'pw@:/#?`)
    await grantAppLogin(db.pool, name, 'second-pw')
    await expect(connect(db, name, `first'pw@:/#?`).query('SELECT 1')).rejects.toThrow('password')
    const app = connect(db, name, 'second-pw')
    expect((await app.query('SELECT count(*)::int AS n FROM users')).rows[0].n).toBeGreaterThan(0)
    for (const t of [...PROJECT_TABLES, 'projects', 'resource_libraries', 'resource_items']) {
      await expect(app.query(`SELECT 1 FROM ${t}`), t).rejects.toThrow('permission denied')
    }
    const { rows } = await app.query(
      'SELECT rolsuper OR rolbypassrls AS bypass FROM pg_roles WHERE rolname = current_user',
    )
    expect(rows).toEqual([{ bypass: false }])
  })

  it('슈퍼유저가 아닌 로그인으로 설치한 DB 는 single 모드로 올라간다', async () => {
    const owner = login()
    const admin = new pg.Client({ connectionString: url! })
    await admin.connect()
    await admin.query(`CREATE ROLE ${owner} LOGIN PASSWORD 'pw'`).finally(() => admin.end())
    const db = await scratch(FIXTURE_090, owner)
    const pool = connect(db, owner, 'pw')
    const before = await contents(pool)
    await migrate(pool)
    expect(await getDbMode(pool)).toBe('single')
    expect(await contents(pool)).toEqual(before)
    expect(await orgMismatches(pool)).toEqual({})
  })
})
