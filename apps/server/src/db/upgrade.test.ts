import { randomUUID } from 'node:crypto'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { coreDbSource, getDbMode, runMigrations } from '@sillplate/db'
import pg from 'pg'
import { afterEach, describe, expect, it } from 'vitest'
import { hashToken } from '../auth/token.js'
import { buildServer } from '../server.js'
import { createScratchDb, FIXTURE_090, ORG_TABLES, type ScratchDb } from '../testing/db.js'
import { loginAs, postAuth, SESSION_COOKIE, testConfig } from '../testing/helpers.js'
import { grantAppLogin, migrate, serviceMigrator } from './migrate.js'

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

/** 0.11 의 `migrate`. 그 버전에는 로그인의 마이그레이션(`authSource`)이 없었고, 이 앱의 것은 지금과 같다. */
const migrateTo011 = (pool: pg.Pool): Promise<unknown> =>
  runMigrations({ pool, sources: [coreDbSource], service: serviceMigrator() })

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
  /** 슈퍼유저가 아닌 로그인. 비밀번호는 `pw` 다. */
  const ownerLogin = async (): Promise<string> => {
    const name = login()
    const admin = new pg.Client({ connectionString: url! })
    await admin.connect()
    await admin.query(`CREATE ROLE ${name} LOGIN PASSWORD 'pw'`).finally(() => admin.end())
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
    const owner = await ownerLogin()
    const db = await scratch(FIXTURE_090, owner)
    const pool = connect(db, owner, 'pw')
    const before = await contents(pool)
    await migrate(pool)
    expect(await getDbMode(pool)).toBe('single')
    // 정책이 걸린 뒤에는 이 로그인에도 조직을 정하지 않으면 보이지 않는다
    expect((await pool.query('SELECT 1 FROM projects')).rowCount).toBe(0)
    expect(await contents(db.pool)).toEqual(before)
  })

  /**
   * 배포 하나가 통째로 지나는 길이다: 쓰던 0.11 의 DB, 새 `migrate`, 그 DB 로 뜬 새 서버. 로그인은 두 가지다. 서버 전용 로그인을
   * 따로 두는 설치(compose)와, **슈퍼유저가 아닌 로그인 하나로 만들고 쓰는 설치**(DB 를 빌려 쓰는 곳). 뒤의 것은 행 수준 보안이
   * 그 로그인에도 걸리고, 로그인의 표에 권한을 따로 주지 않는다.
   */
  it.each([
    ['서버 전용 로그인', 'roles'],
    ['슈퍼유저가 아닌 로그인 하나', 'single'],
  ] as const)('0.11 을 쓰던 사람과 도구가 그대로 통한다 — %s', async (_name, mode) => {
    const owner = mode === 'single' ? await ownerLogin() : undefined
    const db = await scratch(FIXTURE_090, owner)
    const pool = owner ? connect(db, owner, 'pw') : db.pool
    await migrateTo011(pool)
    // 표본의 기한은 지나간다.
    await db.pool.query(`UPDATE sessions SET expires_at = now() + interval '5 days'`)
    await db.pool.query(
      `INSERT INTO invitations (id, email, org_id, org_role, user_role, token_hash, expires_at, created_by)
       SELECT gen_random_uuid(), 'late@t.dev', org_id, 'member', 'user', $1, now() + interval '3 days', created_by
       FROM invitations WHERE email = 'invited@t.dev'`,
      [hashToken('erdd_inv_before')],
    )
    await db.pool.query(
      `INSERT INTO access_tokens (id, user_id, name, token_hash)
       SELECT gen_random_uuid(), id, 'ci', $1 FROM users WHERE email = 'alice@t.dev'`,
      [hashToken('erdd_pat_before')],
    )
    const before = await contents(db.pool)

    await migrate(pool)
    expect(await getDbMode(pool)).toBe(mode)
    expect(await contents(db.pool)).toEqual(before)

    const url = new URL(db.url)
    url.username = owner ?? login()
    url.password = 'pw'
    if (!owner) await grantAppLogin(db.pool, url.username, 'pw')
    const app = await buildServer(testConfig({ database: { url: url.href, poolMax: 5 } }))
    cleanup.push(() => app.close())
    const get = async (path: string, how: object, input?: unknown) => {
      const query = input === undefined ? '' : `?input=${encodeURIComponent(JSON.stringify(input))}`
      const res = await app.inject({ method: 'GET', url: `/trpc/${path}${query}`, ...how })
      return { status: res.statusCode, data: res.json().result?.data, cookies: res.cookies }
    }

    // 새로 설치한 서버로 보이면 아무나 첫 관리자가 된다.
    expect((await app.inject('/api/config')).json().auth.setup).toEqual({ required: false })

    const session = await loginAs(app, 'alice@t.dev', 'password-1')
    const alice = { cookies: { [SESSION_COOKIE]: session } }
    const orgs = (await get('org.list', alice)).data as { id: string; name: string }[]
    expect(orgs.map((o) => o.name).sort()).toEqual(['A팀', 'alice의 공간'])
    const orgId = orgs.find((o) => o.name === 'A팀')!.id
    const projects = (await get('project.list', alice, { orgId })).data as { id: string }[]
    expect(projects).toHaveLength(1)
    const model = await get('model.get', alice, { projectId: projects[0]!.id })
    expect(model.status).toBe(200)
    expect(JSON.stringify(model.data).length).toBeGreaterThan(1_000)

    const cookie = /INSERT INTO public\.sessions VALUES \('([^']{43})', '([^']+)'/.exec(
      readFileSync(FIXTURE_090, 'utf8'),
    )!
    const old = await get('auth.me', { cookies: { erdd_session: cookie[1]! } })
    expect(old.data).toMatchObject({ id: cookie[2] })
    expect(old.cookies.map((c) => c.name)).toContain(SESSION_COOKIE)

    const bearer = { headers: { authorization: 'Bearer erdd_pat_before' } }
    expect((await get('auth.me', bearer)).data).toMatchObject({ email: 'alice@t.dev' })

    const gone = await postAuth(app, 'sign-in', { login: 'gone@t.dev', password: 'password-1' })
    expect(gone.json().reason).toBe('account_blocked')

    const joined = await app.inject({
      method: 'POST',
      url: '/trpc/invitation.accept',
      headers: { 'content-type': 'application/json' },
      payload: { token: 'erdd_inv_before', name: '늦은 사람', password: 'river-stone-42' },
    })
    expect(joined.statusCode, joined.body).toBe(200)
    const late = {
      cookies: { [SESSION_COOKIE]: await loginAs(app, 'late@t.dev', 'river-stone-42') },
    }
    expect((await get('org.list', late)).data).toHaveLength(2)
    // 조직과 멤버는 이 앱의 표만 정한다.
    const { rows } = await db.pool.query('SELECT count(*)::int AS n FROM core.organization')
    expect(rows).toEqual([{ n: 0 }])
  })
})
