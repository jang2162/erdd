import { hashLegacySessions } from './auth/session.js'
import { ConfigError, loadConfig } from './config.js'
import { safeError } from './log.js'
import { buildServer } from './server.js'
import { ensureBootstrapAdmin } from './services/accounts.js'
import { ensureStarterGlobalLibrary } from './services/resource-library.js'

async function start() {
  const config = loadConfig(process.env, (message) => console.warn(`경고: ${message}`))
  const app = buildServer(config)
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.on(signal, () => {
      app.close().then(() => process.exit(0))
    })
  }
  await hashLegacySessions(app.db)
  await ensureBootstrapAdmin(app.db, config.bootstrapAdmin)
  await ensureStarterGlobalLibrary(app.db)
  await app.listen({ port: config.port, host: config.host })
  console.log(`ERDD server listening on :${config.port}`)
}

start().catch((err) => {
  // 뜨다가 실패한 질의에는 최초 관리자의 이메일과 비밀번호 해시가 매개변수로 들어 있을 수 있다.
  // 설정 오류는 고치는 법을 담고 있고 비밀값은 담지 않는다.
  if (err instanceof ConfigError) console.error(err.message)
  else console.error('서버를 시작하지 못했습니다', JSON.stringify(safeError(err), null, 2))
  process.exit(1)
})
