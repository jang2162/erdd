import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import pg from 'pg'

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
      await admin(`DROP DATABASE ${name} WITH (FORCE)`)
    },
  }
}
