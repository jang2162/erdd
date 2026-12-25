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
import type pg from 'pg'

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
    await drizzleMigrate(drizzle(pool), { migrationsFolder: dir, ...RECORDS })
    log(pending.length === 0 ? 'erdd: 적용할 것이 없습니다' : `erdd: ${pending.length}건 적용`)
  },
  pending: async ({ pool }) => (await pendingFiles(pool, dir)).length,
})

/** core 를 올리고 이 앱의 것을 올린다. 질의 시간 제한이 없는 풀(`openDb` 의 `limits: false`)을 준다. */
export async function migrate(pool: pg.Pool, log: Log = () => {}, dir?: string): Promise<void> {
  await runMigrations({ pool, sources: CORE_SOURCES, service: serviceMigrator(log, dir), log })
}
