import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, screen, waitFor, within } from '@testing-library/react'
import {
  CODES,
  ENTERED,
  PASSKEY_OPTIONS,
  TOTP,
  config,
  json,
  mockServer,
  openAt,
  problem,
  resetBrowser,
  secret,
  title,
  typeCode,
  withPasskeys,
} from '@/testing/auth-mock'

afterEach(() => {
  cleanup()
  resetBrowser()
})

const press = (user: ReturnType<typeof openAt>['user'], name: string) =>
  user.click(screen.getByRole('button', { name }))

async function signIn(answer: unknown, more: Record<string, unknown> = {}) {
  const server = mockServer({ 'POST /api/auth/sign-in': answer, ...more })
  const page = openAt('/login')
  await page.user.type(
    await screen.findByLabelText('이메일 또는 사용자 이름'),
    ' yuna@example.com ',
  )
  await page.user.type(secret('비밀번호'), 'river-stone-42')
  await press(page.user, '로그인')
  return { ...page, ...server }
}

describe('비밀번호로 로그인', () => {
  it('이메일이나 사용자 이름 하나로 보내고 홈으로 간다', async () => {
    const { at, sent } = await signIn(ENTERED)
    await waitFor(() => expect(at()).toBe('/'))
    expect(sent('/api/auth/sign-in')).toEqual([
      { login: 'yuna@example.com', password: 'river-stone-42' },
    ])
  })

  it('틀리면 비밀번호 칸에 알리고 입력한 계정은 남는다', async () => {
    const { at } = await signIn(() =>
      problem(401, { code: 'unauthenticated', reason: 'invalid_credentials' }),
    )
    expect(await screen.findByText('계정이나 비밀번호가 올바르지 않습니다.')).toBeInTheDocument()
    expect(secret('비밀번호')).toHaveAccessibleDescription(/계정이나 비밀번호가/)
    expect(secret('비밀번호')).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByLabelText('이메일 또는 사용자 이름')).toHaveValue(' yuna@example.com ')
    expect(at()).toBe('/login')
  })

  it('비활성 계정이면 서버가 준 까닭을 그대로 보인다', async () => {
    await signIn(() =>
      problem(403, {
        code: 'permission_denied',
        reason: 'account_blocked',
        userMessage: '비활성 계정입니다.',
      }),
    )
    expect(await screen.findByText('비활성 계정입니다.')).toBeInTheDocument()
    expect(secret('비밀번호')).not.toHaveAttribute('aria-invalid', 'true')
  })

  it('첫 설정을 마치지 않은 서버면 초기 설정으로 보낸다', async () => {
    mockServer({
      'GET /api/config': config({
        setup: { required: true, signInPolicies: ['password'], previousToken: false },
      }),
    })
    const { at } = openAt('/login')
    await waitFor(() => expect(at()).toBe('/setup'))
  })

  it('서버에 닿지 않으면 칸을 그리지 않고 다시 시도하게 한다', async () => {
    let down = true
    mockServer({
      'GET /api/config': () => (down ? Promise.reject(new TypeError()) : json(config())),
    })
    const { user } = openAt('/login')
    expect(await screen.findByText(/서버에 연결하지 못했습니다/)).toBeInTheDocument()
    expect(screen.queryByLabelText('비밀번호')).toBeNull()
    down = false
    await press(user, '다시 시도')
    expect(await screen.findByLabelText('비밀번호')).toBeInTheDocument()
  })
})

describe('패스키로 로그인', () => {
  const passkeys = { 'GET /api/config': config({ methods: ['password', 'passkey'] }) }

  it('이 브라우저에서 쓸 수 있을 때만 버튼을 보인다', async () => {
    mockServer(passkeys)
    openAt('/login')
    await screen.findByLabelText('비밀번호')
    expect(screen.queryByRole('button', { name: '패스키로 로그인' })).toBeNull()
  })

  it('복구 코드가 하나도 없으면 새 코드를 보인 다음에 들여보낸다', async () => {
    const credentials = withPasskeys()
    mockServer({
      ...passkeys,
      'POST /api/auth/passkeys/sign-in/options': PASSKEY_OPTIONS,
      'POST /api/auth/passkeys/sign-in': { ...ENTERED, recoveryCodesLeft: 0 },
      'POST /api/auth/recovery-codes': { recoveryCodes: CODES },
    })
    const { user, at } = openAt('/login')
    await user.click(await screen.findByRole('button', { name: '패스키로 로그인' }))
    await title('복구 코드')
    expect(credentials.get).toHaveBeenCalledOnce()
    for (const code of CODES) expect(screen.getByText(code)).toBeInTheDocument()
    expect(at()).toBe('/login')
    await press(user, '완료')
    await waitFor(() => expect(at()).toBe('/'))
  })
})

describe('둘째 단계', () => {
  const needed = (...methods: string[]) => ({ status: 'second_factor_required', methods })

  it('코드를 다 적어야 보내고, 틀리면 다시 받는다', async () => {
    const answers = [
      problem(401, { code: 'unauthenticated', reason: 'second_factor_invalid' }),
      json(ENTERED),
    ]
    const { user, at, sent } = await signIn(needed('totp', 'recovery_code'), {
      'POST /api/auth/sign-in/second-factor': () => answers.shift()!,
    })
    await title('2단계 인증')
    await press(user, '로그인')
    expect(screen.getByText('6자리 코드를 입력하세요')).toBeInTheDocument()
    expect(sent('/api/auth/sign-in/second-factor')).toEqual([])
    await typeCode(user, '000000')
    await press(user, '로그인')
    expect(await screen.findByText(/코드가 올바르지 않거나/)).toBeInTheDocument()
    expect(at()).toBe('/login')
    await typeCode(user, '123456')
    await press(user, '로그인')
    await waitFor(() => expect(at()).toBe('/'))
    expect(sent('/api/auth/sign-in/second-factor')).toEqual([
      { code: '000000' },
      { code: '123456' },
    ])
  })

  it('복구 코드로도 들어가고, 코드 화면으로 돌아올 수 있다', async () => {
    const { user, at, sent } = await signIn(needed('totp', 'recovery_code'), {
      'POST /api/auth/sign-in/second-factor': { ...ENTERED, recoveryCodesLeft: 3 },
    })
    await title('2단계 인증')
    await press(user, '복구 코드로 로그인')
    await press(user, '인증 앱의 코드로 로그인')
    expect(screen.getByLabelText('1번째 자리')).toBeInTheDocument()
    await press(user, '복구 코드로 로그인')
    await user.type(screen.getByLabelText('복구 코드'), CODES[0]!)
    await press(user, '로그인')
    await waitFor(() => expect(at()).toBe('/'))
    expect(sent('/api/auth/sign-in/second-factor')).toEqual([{ recoveryCode: CODES[0] }])
  })

  it('패스키만 켠 사람에게는 코드 칸을 보이지 않는다', async () => {
    withPasskeys()
    const { user, at } = await signIn(needed('recovery_code', 'passkey'), {
      'POST /api/auth/passkeys/sign-in/options': PASSKEY_OPTIONS,
      'POST /api/auth/passkeys/sign-in': ENTERED,
    })
    await title('2단계 인증')
    expect(screen.queryByLabelText('1번째 자리')).toBeNull()
    await press(user, '패스키로 로그인')
    await waitFor(() => expect(at()).toBe('/'))
  })

  it('쓸 수단이 하나도 없으면 할 일을 알리고, 다른 계정으로 돌아갈 수 있다', async () => {
    const { user } = await signIn(needed())
    await title('2단계 인증')
    expect(screen.getByText(/사용할 수 있는 인증 방법이 없습니다/)).toBeInTheDocument()
    await press(user, '다른 계정으로 로그인')
    await title('로그인')
    expect(secret('비밀번호')).toHaveValue('')
  })
})

describe('2단계 인증이 필수인 서버', () => {
  const required = { status: 'second_factor_setup_required', methods: ['totp', 'passkey'] }

  it('인증 앱을 등록하고 복구 코드를 본 다음에 들여보낸다', async () => {
    const { user, at, sent } = await signIn(required, {
      'POST /api/auth/totp/setup': TOTP,
      'POST /api/auth/totp': { ...ENTERED, recoveryCodes: CODES },
    })
    await title('2단계 인증 등록')
    // 이 브라우저에서 쓸 수 없는 패스키는 권하지 않는다.
    const ways = within(screen.getByRole('list', { name: '2단계 인증 등록' }))
    expect(ways.getAllByRole('button')).toHaveLength(1)
    await user.click(ways.getByRole('button', { name: /인증 앱/ }))
    await title('인증 앱 등록')
    expect(screen.getByRole('img', { name: '인증 앱에 등록하는 QR 코드' })).toBeInTheDocument()
    expect(screen.getByLabelText('직접 입력할 키')).toHaveValue('JBSW Y3DP EHPK 3PXP')
    await typeCode(user, '123456')
    await press(user, '등록')
    await title('복구 코드')
    expect(sent('/api/auth/totp')).toEqual([{ state: 's1', code: '123456' }])
    expect(at()).toBe('/login')
    await press(user, '완료')
    await waitFor(() => expect(at()).toBe('/'))
  })

  it('등록할 시간이 지나면 까닭과 함께 비밀번호부터 다시 받는다', async () => {
    const { user } = await signIn(required, {
      'POST /api/auth/totp/setup': () => problem(401, { code: 'unauthenticated' }),
    })
    await title('2단계 인증 등록')
    await user.click(screen.getByRole('button', { name: /인증 앱/ }))
    await title('로그인')
    expect(screen.getByRole('alert')).toHaveTextContent('다시 로그인하세요')
  })
})
