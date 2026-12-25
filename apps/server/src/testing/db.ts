import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import pg from 'pg'
import { grantAppLogin } from '../db/migrate.js'

export const TEST_TABLES = [
  'invitations',
  'password_reset_tokens',
  'promotion_requests',
  'revisions',
  'snapshots',
  'model_columns',
  'model_indexes',
  'model_relationships',
  'model_notes',
  'model_tables',
  'model_table_groups',
  'model_terms',
  'model_words',
  'model_domains',
  'model_custom_fields',
  'resource_items',
  'resource_libraries',
  'project_members',
  'projects',
  'members',
  'organizations',
  'access_tokens',
  'sessions',
  'users',
] as const

/** 통합 테스트용 초기화 — 전 테이블 TRUNCATE. */
export async function resetDb(pool: pg.Pool): Promise<void> {
  await pool.query(`TRUNCATE TABLE ${TEST_TABLES.join(', ')} CASCADE`)
}

/** 0.9.0 서버가 만든 DB. 조직 셋 이상, 모델, 이력, 라이브러리, 세션이 들어 있다. */
export const FIXTURE_090 = new URL('./fixtures/0.9.0.sql', import.meta.url)

/** 이 DB 의 앱 로그인. 역할은 DB 서버 전체에 하나라 DB 마다 이름을 다르게 한다. */
const appLoginOf = (url: string) => `app_${new URL(url).pathname.slice(1)}`

/**
 * 앱 전용 로그인을 만들고 그 주소를 돌려준다. **시험의 서버는 운영처럼 이 로그인으로 붙는다** — `withTenant` 를 빠뜨린
 * 질의가 권한 오류로 드러난다. 시험이 자료를 넣고 들여다보는 `app.db` 는 `DATABASE_URL` 의 로그인 그대로다.
 */
export async function appDatabaseUrl(ownerUrl: string): Promise<string> {
  const url = new URL(ownerUrl)
  const pool = new pg.Pool({ connectionString: ownerUrl, max: 2 })
  try {
    await grantAppLogin(pool, appLoginOf(ownerUrl), 'test')
    await refuseMissingOrg(pool)
  } finally {
    await pool.end()
  }
  url.username = appLoginOf(ownerUrl)
  url.password = 'test'
  return url.href
}

/**
 * 앱이 `org_id` 없이 넣으면 실패하게 트리거를 바꾼다. 원래의 트리거는 되돌린 0.9.0 을 위해 조용히 채우므로, 그대로 두면
 * 새 코드가 빠뜨린 것이 드러나지 않는다. 시험이 `app.db` 로 넣는 것은 지금처럼 채워진다.
 */
async function refuseMissingOrg(pool: pg.Pool): Promise<void> {
  const { rows } = await pool.query<{ src: string }>(
    `SELECT prosrc AS src FROM pg_proc WHERE proname = 'fill_org_id'`,
  )
  const src = rows[0]!.src
  const guard = `IF NEW.org_id IS NOT NULL AND current_user IN ('app_user', 'app_system') THEN
        RAISE EXCEPTION 'org_id 를 적지 않고 넣었다: %', TG_TABLE_NAME;
      END IF;`
  if (src.includes('org_id 를 적지 않고')) return
  // 채운 뒤에도 비어 있는 것(전역 라이브러리의 항목)은 빠뜨린 것이 아니다.
  const at = src.lastIndexOf('END IF;\n  END IF;')
  if (at < 0) throw new Error('fill_org_id 의 모양이 바뀌었다')
  const strict = `${src.slice(0, at)}END IF;\n      ${guard}\n  END IF;${src.slice(at + 'END IF;\n  END IF;'.length)}`
  await pool.query(
    `CREATE OR REPLACE FUNCTION fill_org_id() RETURNS trigger LANGUAGE plpgsql AS ${pg.escapeLiteral(strict)}`,
  )
}

export type ScratchDb = { url: string; pool: pg.Pool; drop: () => Promise<void> }

/**
 * 이 시험만 쓰는 DB 를 새로 만든다. `DATABASE_URL` 과 같은 서버에 만들고 `drop` 으로 지운다.
 * `owner` 를 주면 그 로그인이 DB 와 덤프에 든 것의 주인이다.
 * 스키마를 올리거나 권한을 바꾸는 시험이 쓴다 — 그 밖의 시험은 `resetDb` 로 충분하다.
 */
export async function createScratchDb(sqlFile?: URL, owner?: string): Promise<ScratchDb> {
  const url = new URL(process.env.DATABASE_URL!)
  const name = `erdd_scratch_${randomUUID().replaceAll('-', '')}`
  const admin = async (statement: string) => {
    const client = new pg.Client({ connectionString: process.env.DATABASE_URL! })
    await client.connect()
    await client.query(statement).finally(() => client.end())
  }
  await admin(`CREATE DATABASE ${name}${owner ? ` OWNER ${owner}` : ''}`)
  url.pathname = `/${name}`
  const pool = new pg.Pool({ connectionString: url.href })
  if (sqlFile) {
    // 덤프는 search_path 를 비운다. 그 연결을 다른 질의가 다시 쓰지 않게 따로 연다.
    const client = new pg.Client({ connectionString: url.href })
    await client.connect()
    // public 스키마는 DB 의 주인이 아니라 pg_database_owner 의 것이라 그대로 만들 수 있다.
    if (owner) await client.query(`SET ROLE ${owner}`)
    await client.query(readFileSync(sqlFile, 'utf8')).finally(() => client.end())
  }
  return {
    url: url.href,
    pool,
    drop: async () => {
      await pool.end()
      // 서버가 연결을 다 정리하기 전에 FORCE 로 끊으면 닫는 중인 클라이언트가 처리되지 않은 오류를 낸다
      await admin(
        `DO $$ BEGIN FOR i IN 1..50 LOOP
           EXIT WHEN NOT EXISTS (SELECT FROM pg_stat_activity WHERE datname = '${name}');
           PERFORM pg_sleep(0.02); PERFORM pg_stat_clear_snapshot();
         END LOOP; END $$`,
      )
      await admin(`DROP DATABASE ${name} WITH (FORCE)`)
      await admin(`DROP ROLE IF EXISTS ${appLoginOf(url.href)}`)
    },
  }
}
