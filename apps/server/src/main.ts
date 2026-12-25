import { hashLegacySessions } from './auth/session.js'
import { DEFAULT_PORT } from './context.js'
import { safeError } from './log.js'
import { buildServer } from './server.js'
import { ensureBootstrapAdmin } from './services/accounts.js'
import { ensureStarterGlobalLibrary } from './services/resource-library.js'

const port = Number(process.env.PORT ?? DEFAULT_PORT)
const app = buildServer({ databaseUrl: process.env.DATABASE_URL, port })

async function start() {
  if (app.db) {
    await hashLegacySessions(app.db)
    await ensureBootstrapAdmin(app.db)
    await ensureStarterGlobalLibrary(app.db)
  }
  await app.listen({ port, host: '0.0.0.0' })
  console.log(`ERDD server listening on :${port}`)
}

start().catch((err) => {
  // 뜨다가 실패한 질의에는 최초 관리자의 이메일과 비밀번호 해시가 매개변수로 들어 있을 수 있다.
  console.error('서버를 시작하지 못했습니다', JSON.stringify(safeError(err), null, 2))
  process.exit(1)
})

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    app.close().then(() => process.exit(0))
  })
}
