import type { FastifyInstance } from 'fastify'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { verifyPassword } from '../auth/password.js'
import { resetDb } from '../testing/db.js'
import {
  createAccount,
  createTestApp,
  loginAs,
  postAuth,
  TEST_AUTH,
  totp,
} from '../testing/helpers.js'
import { adoptUsers } from './adopt.js'
import { runCli } from '../cli.js'
import { unlockAfterUpgrade } from './rollback.js'

const url = process.env.DATABASE_URL

describe.skipIf(!url)('0.11 로 되돌리기', () => {
  let app: FastifyInstance
  beforeAll(async () => {
    app = await createTestApp()
  })
  afterAll(() => app.close())
  beforeEach(async () => {
    await resetDb(app.pgPool)
    await account('boss', 'admin')
    await account('kim', 'user')
  })

  const account = (name: string, role: 'admin' | 'user') =>
    createAccount(app, { email: `${name}@t.dev`, name, password: 'password-1', role })

  async function enroll(email: string) {
    const session = await loginAs(app, email, 'password-1')
    const start = (await postAuth(app, 'totp/setup', {}, session)).json()
    const body = { state: start.state, code: totp(start.secret) }
    expect((await postAuth(app, 'totp', body, session)).statusCode).toBe(200)
    return session
  }
  async function lock() {
    const lines: string[] = []
    const say = (line: string) => void lines.push(line)
    const env = { ...TEST_AUTH, DATABASE_URL: url!, PUBLIC_URL: 'http://localhost:3000' }
    const code = await runCli(['admin', 'lock-for-rollback'], env, { out: say, err: say })
    return { code, text: lines.join('\n') }
  }
  /** 앞 버전의 로그인. 그 버전은 이 표와 이 함수만 본다. */
  async function oldSignIn(email: string, password: string): Promise<boolean> {
    const { rows } = await app.pgPool.query<{ hash: string }>(
      'SELECT password_hash AS hash FROM users WHERE email = $1',
      [email],
    )
    return verifyPassword(password, rows[0]!.hash)
  }
  const signIn = async (login: string, password: string) =>
    (await postAuth(app, 'sign-in', { login, password })).json().status
  /** 새 서버가 뜰 때 하는 일. */
  async function upgradeAgain() {
    await adoptUsers(app.pgPool, () => undefined)
    await unlockAfterUpgrade(app.pgPool)
  }

  it('2단계 인증을 켠 사람만 앞 버전에 들어가지 못하고, 지금 버전과 나머지는 그대로다', async () => {
    await enroll('kim@t.dev')
    // 전제: 잠그지 않으면 비밀번호만으로 들어간다.
    expect(await oldSignIn('kim@t.dev', 'password-1')).toBe(true)
    const first = await lock()
    expect(first).toMatchObject({ code: 0, text: expect.stringContaining('잠갔습니다: kim') })
    expect(await lock()).toEqual(first)
    expect(await oldSignIn('kim@t.dev', 'password-1')).toBe(false)
    expect(await oldSignIn('boss@t.dev', 'password-1')).toBe(true)
    expect(await signIn('kim@t.dev', 'password-1')).toBe('second_factor_required')
  })

  it('잠근 뒤 비밀번호를 바꿔도 풀리지 않고, 다시 올리면 새 비밀번호와 2단계 인증이 그대로다', async () => {
    const session = await enroll('kim@t.dev')
    await lock()
    const change = { currentPassword: 'password-1', newPassword: 'river-stone-42' }
    expect((await postAuth(app, 'change-password', change, session)).statusCode).toBe(204)
    expect(await oldSignIn('kim@t.dev', 'river-stone-42')).toBe(false)

    await upgradeAgain()
    expect(await oldSignIn('kim@t.dev', 'river-stone-42')).toBe(true)
    expect(await signIn('kim@t.dev', 'river-stone-42')).toBe('second_factor_required')
    await upgradeAgain()
    expect(await signIn('kim@t.dev', 'river-stone-42')).toBe('second_factor_required')
  })

  it('관리자가 모두 잠기면 알리고, 한 명이 끈 뒤 다시 치면 그 사람이 풀린다', async () => {
    await enroll('boss@t.dev')
    const all = await lock()
    expect(all.code).toBe(1)
    expect(all.text).toContain('관리자 한 명의 2단계 인증을 끄고')

    await app.pgPool.query(`UPDATE core."user" SET second_factor = false WHERE username = 'boss'`)
    expect((await lock()).code).toBe(0)
    expect(await oldSignIn('boss@t.dev', 'password-1')).toBe(true)
  })

  it('켠 사람이 없으면 잠글 것이 없다고 알린다', async () => {
    expect(await lock()).toEqual({ code: 0, text: expect.stringContaining('잠글 것이 없습니다') })
  })

  it('되돌린 동안 바꾼 비밀번호와 가입한 사람을 가져온다', async () => {
    const session = await loginAs(app, 'kim@t.dev', 'password-1')
    await app.pgPool.query(
      `UPDATE users SET password_hash = (SELECT password_hash FROM users WHERE email = 'boss@t.dev') WHERE email = 'kim@t.dev'`,
    )
    await upgradeAgain()
    // 비밀번호가 달라진 사람의 세션은 끊는다.
    const me = await app.inject({
      url: '/trpc/auth.me',
      cookies: { 'erdd.session_token': session },
    })
    expect(me.statusCode).toBe(401)
    expect(await signIn('kim@t.dev', 'password-1')).toBe('signed_in')
  })

  it('이메일이 없는 계정은 앞 버전에 칠 수 있는 주소를 갖고, 다시 올려도 그것이 이메일이 되지 않는다', async () => {
    await app.logins.createAdmin({ username: 'second', password: 'river-stone-42' })
    expect(await oldSignIn('second@noemail.invalid', 'river-stone-42')).toBe(true)
    await upgradeAgain()
    const { rows } = await app.pgPool.query(
      `SELECT email_sign_in AS used, email LIKE 'second@%' AS fake FROM core."user" WHERE username = 'second'`,
    )
    expect(rows).toEqual([{ used: false, fake: false }])
    expect(await signIn('second', 'river-stone-42')).toBe('signed_in')
  })
})
