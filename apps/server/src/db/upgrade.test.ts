import { randomUUID } from 'node:crypto'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { getDbMode } from '@sillplate/db'
import pg from 'pg'
import { afterEach, describe, expect, it } from 'vitest'
import { createScratchDb, FIXTURE_090, ORG_TABLES, type ScratchDb } from '../testing/db.js'
import { grantAppLogin, migrate } from './migrate.js'

const url = process.env.DATABASE_URL
const DRIZZLE = fileURLToPath(new URL('../../drizzle', import.meta.url))
/** 프로젝트에 딸린 테이블. */
const PROJECT_TABLES = ORG_TABLES.filter(
  (t) => t !== 'projects' && t !== 'resource_libraries' && t !== 'resource_items',
)

/** 0.10.0 의 마이그레이션 폴더로 올린다. */
async function migrateTo0100(pool: pg.Pool): Promise<void> {
  const dir = mkdtempSync(path.join(tmpdir(), 'erdd-upgrade-'))
  try {
    cpSync(DRIZZLE, dir, { recursive: true })
    const file = path.join(dir, 'meta/_journal.json')
    const journal = JSON.parse(readFileSync(file, 'utf8')) as { entries: { tag: string }[] }
    journal.entries = journal.entries.filter((e) => e.tag <= '0017_org_id')
    writeFileSync(file, JSON.stringify(journal))
    await migrate(pool, undefined, dir)
  } finally {
    rmSync(dir, { recursive: true })
  }
}

/** 열, 제약, 인덱스, 정책, 트리거, 권한. 어느 길로 올렸든 같아야 한다. 열의 순서는 더한 때에 따라 달라 보지 않는다. */
async function schemaOf(pool: pg.Pool): Promise<string[]> {
  const { rows } = await pool.query<{ line: string }>(`
    WITH t AS (SELECT oid, relname FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind = 'r')
    SELECT format('%s.%s %s null=%s %s', relname, attname, format_type(atttypid, atttypmod), NOT attnotnull,
      pg_get_expr(d.adbin, d.adrelid)) AS line
      FROM t JOIN pg_attribute a ON attrelid = t.oid AND attnum > 0 AND NOT attisdropped
      LEFT JOIN pg_attrdef d ON d.adrelid = t.oid AND d.adnum = attnum
    UNION ALL SELECT format('%s %s %s', relname, conname, pg_get_constraintdef(c.oid)) FROM t JOIN pg_constraint c ON conrelid = t.oid
    UNION ALL SELECT pg_get_indexdef(indexrelid) FROM t JOIN pg_index ON indrelid = t.oid
    UNION ALL SELECT format('%s %s %s %s %s', relname, polname, polcmd, pg_get_expr(polqual, polrelid), pg_get_expr(polwithcheck, polrelid))
      FROM t JOIN pg_policy ON polrelid = t.oid
    UNION ALL SELECT format('%s rls %s %s %s', relname, c.relrowsecurity, c.relforcerowsecurity, c.relacl::text) FROM t JOIN pg_class c USING (oid, relname)
    UNION ALL SELECT pg_get_triggerdef(g.oid) FROM t JOIN pg_trigger g ON tgrelid = t.oid WHERE NOT tgisinternal
    UNION ALL SELECT 'function ' || proname FROM pg_proc WHERE pronamespace = 'public'::regnamespace`)
  return rows.map((r) => r.line).sort()
}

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

  it('새 설치, 0.9.0 에서 바로, 0.10.0 을 거친 것의 스키마가 같다', async () => {
    const fresh = await scratch()
    await migrate(fresh.pool)
    const direct = await scratch(FIXTURE_090)
    await migrate(direct.pool)
    const through = await scratch(FIXTURE_090)
    await migrateTo0100(through.pool)
    const between = await schemaOf(through.pool)
    expect(between).toContain('function fill_org_id')
    await migrate(through.pool)
    const expected = await schemaOf(fresh.pool)
    expect(expected.length).toBeGreaterThan(250)
    expect(expected).not.toContain('function fill_org_id')
    expect(await schemaOf(direct.pool)).toEqual(expected)
    expect(await schemaOf(through.pool)).toEqual(expected)
  })

  it('다른 조직의 멤버를 가리키는 옛 행이 있으면 알리고 멈추며 DB 는 그대로다', async () => {
    const { pool } = await scratch(FIXTURE_090)
    await migrateTo0100(pool)
    await pool.query(
      `UPDATE project_members SET member_id =
         (SELECT m.id FROM members m, projects p WHERE p.id = project_members.project_id AND m.org_id <> p.org_id LIMIT 1)
       WHERE id = (SELECT id FROM project_members ORDER BY id LIMIT 1)`,
    )
    const before = [await schemaOf(pool), await contents(pool)]
    await expect(migrate(pool)).rejects.toThrow(
      /^다른 조직의 데이터를 가리키는 행이 있어 업데이트하지 않았습니다\. DB는 그대로입니다: project_members\.member_id 1건$/,
    )
    expect([await schemaOf(pool), await contents(pool)]).toEqual(before)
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
    for (const t of ORG_TABLES) {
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
    // 정책이 걸린 뒤에는 이 로그인에도 조직을 정하지 않으면 보이지 않는다
    expect((await pool.query('SELECT 1 FROM projects')).rowCount).toBe(0)
    expect(await contents(db.pool)).toEqual(before)
  })
})
