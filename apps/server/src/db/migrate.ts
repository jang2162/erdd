import { fileURLToPath } from 'node:url'
import {
  coreDbSource,
  MigrationError,
  runMigrations,
  type MigrationSource,
  type ServiceMigrator,
} from '@sillplate/db'
import { readMigrationFiles, type MigrationMeta } from 'drizzle-orm/migrator'
import { drizzle } from 'drizzle-orm/node-postgres'
import { migrate as drizzleMigrate } from 'drizzle-orm/node-postgres/migrator'
import pg from 'pg'

export const CORE_SOURCES: MigrationSource[] = [coreDbSource]

/** `drizzle-kit migrate` 의 기본값과 같다. 다르면 이미 돌린 것을 처음부터 다시 돌린다. */
const RECORDS = { migrationsSchema: 'drizzle', migrationsTable: '__drizzle_migrations' }
const MIGRATIONS_DIR = fileURLToPath(new URL('../../drizzle', import.meta.url))

/**
 * 아직 적용하지 않은 파일. Drizzle 처럼 **마지막 기록보다 늦은 것**으로 센다 — 이름이나 개수로 견주면 더 새로운 버전이 올린
 * DB 에서 되돌린 앱이 뜨지 않는다.
 *
 * 마지막 기록보다 이른데 기록에 없는 파일은 Drizzle 이 말없이 건너뛴다(두 브랜치에서 만든 마이그레이션이 뒤바뀌어 합쳐졌을 때).
 * 그 파일은 영영 적용되지 않으므로 여기서 멈춘다.
 */
async function pendingFiles(pool: pg.Pool, dir: string): Promise<MigrationMeta[]> {
  const files = readMigrationFiles({ migrationsFolder: dir })
  const table = `${RECORDS.migrationsSchema}.${RECORDS.migrationsTable}`
  const exists = await pool.query<{ ok: boolean }>('SELECT to_regclass($1) IS NOT NULL AS ok', [
    table,
  ])
  if (!exists.rows[0]!.ok) return files
  const { rows } = await pool.query<{ at: string }>(`SELECT created_at AS at FROM ${table}`)
  const applied = new Set(rows.map((r) => Number(r.at)))
  const last = Math.max(0, ...applied)
  const skipped = files.filter((f) => f.folderMillis < last && !applied.has(f.folderMillis))
  if (skipped.length > 0) {
    throw new MigrationError(
      `적용하지 않은 마이그레이션이 이미 적용한 것보다 앞에 있습니다(when: ${skipped.map((f) => f.folderMillis).join(', ')}). drizzle/meta/_journal.json 에서 when 을 가장 늦은 값으로 바꾸세요.`,
    )
  }
  return files.filter((f) => f.folderMillis > last)
}

type Log = (line: string) => void

/** core 다음에 도는 이 앱의 마이그레이션. `dir` 은 시험이 바꾼다. */
export const serviceMigrator = (log: Log = () => {}, dir = MIGRATIONS_DIR): ServiceMigrator => ({
  name: 'erdd',
  async migrate({ pool }) {
    const pending = await pendingFiles(pool, dir)
    try {
      await drizzleMigrate(drizzle(pool), { migrationsFolder: dir, ...RECORDS })
    } catch (err) {
      // 마이그레이션이 스스로 멈춘 것(RAISE EXCEPTION)은 그 문장만 알린다. Drizzle 의 오류에는 SQL 전체가 붙는다.
      const cause = (err as Error).cause as { code?: string; message: string } | undefined
      if (cause?.code === 'P0001') throw new MigrationError(cause.message)
      throw err
    }
    log(pending.length === 0 ? 'erdd: 적용할 것이 없습니다' : `erdd: ${pending.length}건 적용`)
  },
  pending: async ({ pool }) => (await pendingFiles(pool, dir)).length,
})

/** core 를 올리고 이 앱의 것을 올린다. 질의 시간 제한이 없는 풀(`openDb` 의 `limits: false`)을 준다. */
export async function migrate(pool: pg.Pool, log: Log = () => {}, dir?: string): Promise<void> {
  await runMigrations({ pool, sources: CORE_SOURCES, service: serviceMigrator(log, dir), log })
}

/** 앱 로그인이 `withTenant` 밖에서 직접 읽고 쓰는 테이블. 로그인과 조직·멤버다. */
const LOGIN_TABLES = [
  'users',
  'sessions',
  'access_tokens',
  'password_reset_tokens',
  'organizations',
  'members',
  'invitations',
]

/**
 * 앱(`serve`) 전용 DB 로그인에 필요한 권한을 모두 준다. `migrate` 를 돌린 로그인으로 부르고 몇 번 불러도 같다.
 * `password` 를 주면 로그인이 없을 때 만들고 비밀번호를 그 값으로 맞춘다.
 * 조직 테이블은 주지 않는다 — `withTenant` 를 빠뜨린 질의가 권한 오류로 드러나야 한다.
 */
export async function grantAppLogin(
  pool: pg.Pool,
  login: string,
  password?: string,
): Promise<void> {
  const role = pg.escapeIdentifier(login)
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    if (password !== undefined) {
      const { rowCount } = await client.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [login])
      // 역할을 고치는 문장은 매개변수를 받지 않는다. RLS 를 우회하는 로그인이면 아래에서 거절되어 비밀번호도 되돌아간다.
      await client.query(
        `${rowCount ? 'ALTER' : 'CREATE'} ROLE ${role} LOGIN PASSWORD ${pg.escapeLiteral(password)}`,
      )
    }
    await client.query('SELECT core.grant_app_login($1::regrole)', [role])
    // 서버가 밀린 마이그레이션이 있는지 볼 때 읽는다.
    await client.query(`GRANT USAGE ON SCHEMA ${RECORDS.migrationsSchema} TO ${role}`)
    await client.query(
      `GRANT SELECT ON ${RECORDS.migrationsSchema}.${RECORDS.migrationsTable} TO ${role}`,
    )
    await client.query(
      `GRANT SELECT, INSERT, UPDATE, DELETE ON ${LOGIN_TABLES.map((t) => `public.${t}`).join(', ')} TO ${role}`,
    )
    await client.query('COMMIT')
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined)
    throw err
  } finally {
    client.release()
  }
}
