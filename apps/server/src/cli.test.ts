import { afterEach, describe, expect, it } from 'vitest'
import { runCli, type ServeHooks } from './cli.js'
import { createScratchDb, type ScratchDb } from './testing/db.js'
import { createAccount, TEST_AUTH } from './testing/helpers.js'

const url = process.env.DATABASE_URL
const ENV = { ...TEST_AUTH, PUBLIC_URL: 'http://127.0.0.1:33917', LOG_LEVEL: 'fatal' }

const run = async (args: string[], env: Record<string, string>, hooks?: ServeHooks) => {
  const out: string[] = []
  const err: string[] = []
  const io = {
    out: (l: string) => void out.push(l),
    err: (l: string) => void err.push(l),
    askNewPassword: async () => 'river-stone-42',
  }
  const code = await runCli(args, env, io, hooks)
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
      ...ENV,
      DATABASE_URL: 'postgres://u:hidden-pw@127.0.0.1:1/none',
    })
    expect(code).toBe(0)
    expect(out).toContain('확인하지 못했습니다')
    for (const secret of ['hidden-pw', ...Object.values(TEST_AUTH)])
      expect(out).not.toContain(secret)
  })
})

describe.skipIf(!url)('erdd-server 와 DB', () => {
  let db: ScratchDb | undefined
  afterEach(async () => {
    await db?.drop()
    db = undefined
  })

  /** 서버를 띄우고, 뜬 뒤 `work` 를 하고, 끈다. */
  async function serving<T>(env: Record<string, string>, work: () => Promise<T>) {
    const stop = new AbortController()
    let result: Promise<T> | undefined
    const served = await run(['serve'], env, {
      stop: stop.signal,
      onListening: () => {
        result = work()
        void result.catch(() => undefined).finally(() => stop.abort())
      },
    })
    return { ...served, result: await result }
  }

  it('마이그레이션 전에는 할 명령을 말하고 뜨지 않는다. 처음 뜨면 첫 설정의 링크를 낸다', async () => {
    db = await createScratchDb()
    const env = { ...ENV, DATABASE_URL: db.url, PORT: '33917', HOST: '127.0.0.1' }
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

    const served = await serving(env, () => fetch(`${ENV.PUBLIC_URL}/trpc/auth.me`))
    expect(served).toMatchObject({ code: 0, err: '' })
    expect(served.result!.status).toBe(401)
    expect(served.out).toMatch(/http:\/\/127\.0\.0\.1:33917\/setup#[0-9A-Z-]+/)
  })

  it('명령으로 만든 첫 관리자는 이 앱의 권한과 조직을 갖고, 그 뒤로 첫 설정이 나오지 않는다', async () => {
    db = await createScratchDb()
    const env = { ...ENV, DATABASE_URL: db.url, PORT: '33917', HOST: '127.0.0.1' }
    await run(['migrate'], env)
    for (const args of [['boss', '개발팀'], ['second']])
      expect(await run(['admin', 'create', ...args], env)).toMatchObject({ code: 0, err: '' })
    const { rows } = await db.pool.query(
      `SELECT u.email, u.role, array_agg(o.kind || ':' || o.name || ':' || m.role ORDER BY o.kind) AS orgs
       FROM users u JOIN members m ON m.user_id = u.id JOIN organizations o ON o.id = m.org_id
       GROUP BY u.id ORDER BY u.email`,
    )
    expect(rows).toEqual([
      {
        email: 'boss@noemail.invalid',
        role: 'admin',
        orgs: ['personal:boss의 공간:owner', 'team:개발팀:owner'],
      },
      { email: 'second@noemail.invalid', role: 'admin', orgs: ['personal:second의 공간:owner'] },
    ])

    const served = await serving(env, async () => {
      // 혼자인 관리자가 비밀번호를 잃은 때. 서버가 떠 있는 채로 친다.
      const { out } = await run(['admin', 'reset-link', 'boss'], env)
      const key = /\/recover#(\S+)/.exec(out)![1]
      const post = async (path: string, body: unknown) =>
        (
          await fetch(`${ENV.PUBLIC_URL}/api/auth/${path}`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body),
          })
        ).status
      return [
        await post('recover', { key, password: 'maple-cloud-77' }),
        await post('sign-in', { login: 'boss', password: 'maple-cloud-77' }),
      ]
    })
    expect(served.result).toEqual([204, 200])
    expect(served.out).not.toContain('/setup#')
  })

  it('admin grant 는 이 앱의 권한까지 바꾼다', async () => {
    db = await createScratchDb()
    const env = { ...ENV, DATABASE_URL: db.url }
    await run(['migrate'], env)
    await createAccount(
      { pgPool: db.pool },
      { email: 'kim@t.dev', name: '김', password: 'password-k', role: 'user' },
    )
    expect(await run(['admin', 'grant', 'kim@t.dev'], env)).toMatchObject({ code: 0, err: '' })
    const { rows } = await db.pool.query(
      `SELECT u.role, c.role AS login FROM users u JOIN core."user" c ON c.id = u.id`,
    )
    expect(rows).toEqual([{ role: 'admin', login: 'admin' }])
    expect(await run(['admin', 'grant', 'nobody'], env)).toMatchObject({ code: 1 })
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
        const { code, out, err } = await run(command, { ...ENV, DATABASE_URL: target })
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
        ...ENV,
        DATABASE_URL: db.url,
        PORT: '33918',
        HOST: '127.0.0.1',
        MIGRATE_ON_START: 'true',
      },
      { stop: stop.signal, onListening: () => stop.abort() },
    )
    expect(code).toBe(0)
  })
})
