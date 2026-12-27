import { afterEach, describe, expect, it } from 'vitest'
import { runCli, type ServeHooks } from './cli.js'
import { createScratchDb, type ScratchDb } from './testing/db.js'

const url = process.env.DATABASE_URL

const run = async (args: string[], env: Record<string, string>, hooks?: ServeHooks) => {
  const out: string[] = []
  const err: string[] = []
  const code = await runCli(
    args,
    env,
    { out: (l) => void out.push(l), err: (l) => void err.push(l) },
    hooks,
  )
  return { code, out: out.join('\n'), err: err.join('\n') }
}

describe('erdd-server', () => {
  it('모르는 명령이면 사용법을 보이고 2 로 끝난다', async () => {
    expect(await run(['migrat'], {})).toMatchObject({
      code: 2,
      err: expect.stringContaining('migrate status'),
    })
  })

  it('설정이 틀리면 변수의 이름을 말하고 1 로 끝난다', async () => {
    for (const command of [[], ['serve'], ['migrate'], ['config', 'check']]) {
      const { code, err } = await run(command, {})
      expect(code).toBe(1)
      expect(err).toContain('DATABASE_URL')
    }
  })

  it('DB 에 닿지 못해도 config check 는 되고, 비밀번호는 가린다', async () => {
    const { code, out } = await run(['config', 'check'], {
      DATABASE_URL: 'postgres://u:hidden-pw@127.0.0.1:1/none',
      ADMIN_PASSWORD: 'secret-pass',
    })
    expect(code).toBe(0)
    expect(out).toContain('확인하지 못했습니다')
    expect(out).not.toMatch(/hidden-pw|secret-pass/)
  })
})

describe.skipIf(!url)('erdd-server 와 DB', () => {
  let db: ScratchDb | undefined
  afterEach(async () => {
    await db?.drop()
    db = undefined
  })

  it('마이그레이션 전에는 할 명령을 말하고 뜨지 않는다. 올린 뒤에는 뜨고 최초 관리자가 있다', async () => {
    db = await createScratchDb()
    const env = {
      DATABASE_URL: db.url,
      PORT: '33917',
      HOST: '127.0.0.1',
      LOG_LEVEL: 'fatal',
      ADMIN_EMAIL: 'first@test.dev',
      ADMIN_PASSWORD: 'first-pass-1',
    }
    const refused = await run(['serve'], env)
    expect(refused.code).toBe(1)
    expect(refused.err).toContain('erdd-server migrate')

    expect(await run(['migrate', 'status'], env)).toMatchObject({
      code: 0,
      out: expect.stringContaining('마이그레이션 전'),
    })
    expect(await run(['migrate'], env)).toMatchObject({ code: 0 })
    expect(await run(['migrate', 'status'], env)).toMatchObject({
      code: 0,
      out: expect.stringContaining('erdd 남음: 0건'),
    })

    const stop = new AbortController()
    let ping = 0
    const served = await run(['serve'], env, {
      stop: stop.signal,
      onListening: () =>
        void fetch('http://127.0.0.1:33917/trpc/health.ping')
          .then((r) => (ping = r.status))
          .finally(() => stop.abort()),
    })
    expect(served).toMatchObject({ code: 0, err: '' })
    expect(ping).toBe(200)
    const { rows } = await db.pool.query('SELECT email, role FROM users')
    expect(rows).toEqual([{ email: 'first@test.dev', role: 'admin' }])
  })

  it('DB 에 붙지 못해도 비밀번호와 주소를 남기지 않는다', async () => {
    const wrong = new URL(url!)
    wrong.password = 'hidden-pw'
    wrong.username = 'erdd_no_such_login'
    for (const target of [
      wrong.href,
      'postgres://u:hidden-pw@127.0.0.1:1/none',
      'postgres://u:hidden-pw@127.0.0.1:port/none',
    ]) {
      for (const command of [['serve'], ['migrate'], ['grant-app-login', 'erdd_no_such_login']]) {
        const { code, out, err } = await run(command, { DATABASE_URL: target, LOG_LEVEL: 'fatal' })
        expect(code).toBe(1)
        expect(err).not.toBe('')
        expect(out + err).not.toMatch(/hidden-pw|postgres:\/\//)
      }
    }
  })

  it('MIGRATE_ON_START 면 스스로 올리고 뜬다', async () => {
    db = await createScratchDb()
    const stop = new AbortController()
    const { code } = await run(
      ['serve'],
      {
        DATABASE_URL: db.url,
        PORT: '33918',
        HOST: '127.0.0.1',
        LOG_LEVEL: 'fatal',
        MIGRATE_ON_START: 'true',
      },
      { stop: stop.signal, onListening: () => stop.abort() },
    )
    expect(code).toBe(0)
  })
})
