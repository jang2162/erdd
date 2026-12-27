import { ConfigError, formatConfigCheck } from '@sillplate/config'
import {
  assertMigrationsApplied,
  getDbMode,
  getMigrationStatus,
  MigrationError,
  MigrationPendingError,
} from '@sillplate/db'
import { check, loadConfig, schema, type Config } from './config.js'
import { hashLegacySessions } from './auth/session.js'
import { openDb, type DbHandle } from './db/client.js'
import { CORE_SOURCES, grantAppLogin, migrate, serviceMigrator } from './db/migrate.js'
import { safeError } from '@sillplate/telemetry/error'
import { buildServer } from './server.js'
import { ensureBootstrapAdmin } from './services/accounts.js'
import { ensureStarterGlobalLibrary } from './services/resource-library.js'

type Env = Record<string, string | undefined>
export type CliIo = { out: (line: string) => void; err: (line: string) => void }
/** 시험이 `serve` 를 띄우고 끄는 자리. 진입점은 주지 않는다(SIGTERM·SIGINT 로 끝난다). */
export type ServeHooks = { stop?: AbortSignal; onListening?: () => void }

const USAGE = `사용법: erdd-server [명령]
  serve            서버를 시작합니다(기본값)
  migrate          DB를 최신 스키마로 올립니다
  migrate status   DB 모드와 남은 마이그레이션을 표시합니다
  config check     환경 변수를 검사하고 최종 값을 표시합니다(비밀값은 가립니다)
  grant-app-login <로그인>
                   서버 전용 DB 로그인에 필요한 권한을 줍니다. migrate와 같은 로그인으로 실행하세요
                   DATABASE_URL에 비밀번호가 없으면 로그인을 만들고 비밀번호를 PGPASSWORD로 맞춥니다`

const describeMode = (mode: string | null) => mode ?? '정해지지 않음(마이그레이션 전)'

async function using<T>(db: DbHandle, work: (db: DbHandle) => Promise<T>): Promise<T> {
  try {
    return await work(db)
  } finally {
    await db.close()
  }
}

/** 종료 코드를 돌려준다. 성공 0, 실패 1, 모르는 명령 2. */
export async function runCli(
  args: string[],
  env: Env,
  io: CliIo,
  hooks: ServeHooks = {},
): Promise<number> {
  const command = args.join(' ') || 'serve'
  const config = () => loadConfig(env, (message) => io.err(`경고: ${message}`))
  try {
    if (command === 'serve') return await serve(config(), io, hooks)
    if (command === 'migrate') {
      await using(openDb(config().database, { limits: false }), ({ pool }) => migrate(pool, io.out))
      return 0
    }
    if (command === 'migrate status') return await migrationStatus(config(), io)
    const [name, login] = args
    if (name === 'grant-app-login' && login !== undefined && args.length === 2) {
      const { database } = config()
      // 두 로그인이 비밀번호 하나를 쓴다. 주소에 비밀번호가 있으면 앱의 주소도 따로 있는 설치라 로그인을 건드리지 않는다.
      const password = new URL(database.url).password === '' ? env['PGPASSWORD'] : undefined
      await using(openDb(database, { limits: false }), ({ pool }) =>
        grantAppLogin(pool, login, password || undefined),
      )
      io.out(`권한을 주었습니다: ${login}`)
      return 0
    }
    if (command === 'config check') return await configCheck(env, io)
  } catch (err) {
    // 앞의 셋은 고치는 법을 담고 비밀값은 담지 않는다. 그 밖의 오류에는 질의의 매개변수(최초 관리자의 비밀번호 해시 등)가
    // 들어 있을 수 있다.
    const known = [ConfigError, MigrationError, MigrationPendingError]
    io.err(
      known.some((type) => err instanceof type)
        ? (err as Error).message
        : `실패했습니다: ${JSON.stringify(safeError(err), null, 2)}`,
    )
    return 1
  }
  io.err(USAGE)
  return 2
}

function migrationStatus(config: Config, io: CliIo): Promise<number> {
  return using(openDb(config.database), async ({ pool }) => {
    const status = await getMigrationStatus({
      pool,
      sources: CORE_SOURCES,
      service: serviceMigrator(),
    })
    const names = (list: { name: string }[]) => list.map((e) => e.name).join(', ') || '없음'
    io.out(`DB 모드: ${describeMode(await getDbMode(pool))}`)
    io.out(`core 적용: ${names(status.applied)}`)
    io.out(`core 남음: ${names(status.pending)}`)
    if (status.ahead.length > 0) {
      io.out(
        `더 새로운 버전이 적용한 core: ${names(status.ahead)}. 이 버전으로는 migrate를 실행할 수 없습니다`,
      )
    }
    io.out(`erdd 남음: ${status.servicePending}건`)
    return 0
  })
}

async function configCheck(env: Env, io: CliIo): Promise<number> {
  const result = check(env)
  const { text, exitCode } = formatConfigCheck(result, schema)
  ;(exitCode === 0 ? io.out : io.err)(text.trimEnd())
  if (result.ok) {
    const { database } = loadConfig(env)
    // DB 에 닿지 못해도 설정은 맞을 수 있어 종료 코드를 바꾸지 않는다.
    const mode = await using(openDb(database), ({ pool }) => getDbMode(pool)).catch(() => undefined)
    io.out(`DB 모드: ${mode === undefined ? '확인하지 못했습니다(연결 실패)' : describeMode(mode)}`)
  }
  return exitCode
}

/** SIGTERM·SIGINT 를 받을 때까지 돈다. */
async function serve(config: Config, io: CliIo, hooks: ServeHooks): Promise<number> {
  if (config.migrateOnStart) {
    await using(openDb(config.database, { limits: false }), ({ pool }) => migrate(pool, io.out))
  }
  const stopped = stopSignal(hooks.stop)
  const app = await buildServer(config)
  try {
    await assertMigrationsApplied({
      pool: app.pgPool,
      sources: CORE_SOURCES,
      service: serviceMigrator(),
      command: 'erdd-server migrate(소스에서 실행하면 pnpm --filter @erdd/server db:migrate)',
    })
    await hashLegacySessions(app.db)
    await ensureBootstrapAdmin(app.db, config.bootstrapAdmin)
    await ensureStarterGlobalLibrary(app.tenancy.system)
    await app.listen({ port: config.port, host: config.host })
    io.out(`ERDD server listening on :${config.port}`)
    hooks.onListening?.()
    await stopped
  } finally {
    await app.close()
  }
  return 0
}

/** 첫 신호에 풀린다. 두 번째 신호는 기본 동작(바로 끝남)으로 돌아간다. */
function stopSignal(abort?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (abort?.aborted) return resolve()
    abort?.addEventListener('abort', () => resolve(), { once: true })
    const onSignal = () => {
      process.off('SIGTERM', onSignal).off('SIGINT', onSignal)
      resolve()
    }
    process.on('SIGTERM', onSignal).on('SIGINT', onSignal)
  })
}
