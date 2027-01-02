import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, screen, waitFor } from '@testing-library/react'
import {
  ENTERED,
  PASSKEY_OPTIONS,
  config,
  mockServer,
  openAt,
  problem,
  resetBrowser,
  secret,
  title,
  withPasskeys,
} from '@/testing/auth-mock'

const KEY = '7KQ2M-9TX4C-HB6RN-3WYPD'
const NEEDED = {
  'GET /api/config': config({
    setup: {
      required: true,
      signInPolicies: ['password', 'password_and_second_factor'],
      previousToken: false,
    },
  }),
  'POST /api/auth/setup/check': { expiresAt: '2099-01-02T00:00:00Z' },
}
const press = (user: ReturnType<typeof openAt>['user'], name: string) =>
  user.click(screen.getByRole('button', { name }))

afterEach(() => {
  cleanup()
  resetBrowser()
})

async function fill(answer: unknown, more: Record<string, unknown> = {}) {
  const server = mockServer({ ...NEEDED, 'POST /api/auth/setup': answer, ...more })
  const page = openAt(`/setup#${KEY}`)
  await page.user.type(await screen.findByLabelText('조직 이름'), '골목 책방')
  await page.user.type(screen.getByLabelText('사용자 이름'), 'haneul')
  await page.user.type(secret('비밀번호'), 'paper-lantern-31')
  await page.user.type(secret('비밀번호 확인'), 'paper-lantern-31')
  return { ...page, ...server }
}

describe('첫 설정', () => {
  it('링크의 키로 열고, 주소창에서 키를 지우고, 마치면 홈으로 간다', async () => {
    const { user, at, sent } = await fill(ENTERED)
    expect(window.location.hash).toBe('')
    expect(screen.getByRole('radio', { name: '비밀번호' })).toBeChecked()
    await press(user, '설정 완료')
    await waitFor(() => expect(at()).toBe('/'))
    expect(sent('/api/auth/setup')).toEqual([
      {
        key: expect.stringMatching(/^7KQ2M/),
        organizationName: '골목 책방',
        signInPolicy: 'password',
        username: 'haneul',
        password: 'paper-lantern-31',
      },
    ])
  })

  it('키 없이 열면 설정 키를 받고, 틀린 키는 그 칸에 알린다', async () => {
    const { sent } = mockServer({
      ...NEEDED,
      'POST /api/auth/setup/check': () =>
        problem(401, { code: 'unauthenticated', reason: 'setup_key_invalid' }),
    })
    const { user } = openAt('/setup')
    const field = await screen.findByLabelText('설정 키')
    await press(user, '다음')
    expect(screen.getByRole('alert')).toHaveTextContent('설정 키를 입력하세요')
    expect(sent('/api/auth/setup/check')).toEqual([])
    await user.type(field, KEY)
    await press(user, '다음')
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent('설정 키가 올바르지 않습니다'),
    )
    expect(screen.queryByLabelText('조직 이름')).toBeNull()
  })

  it('만료된 키면 새 키를 얻는 명령을 보인다', async () => {
    mockServer({
      ...NEEDED,
      'POST /api/auth/setup/check': () =>
        problem(401, { code: 'unauthenticated', reason: 'setup_key_expired' }),
    })
    openAt(`/setup#${KEY}`)
    expect(await screen.findByText('설정 키가 만료되었습니다')).toBeInTheDocument()
    expect(screen.getByLabelText('명령')).toHaveValue(
      'docker compose exec app erdd-server setup key',
    )
  })

  it('이미 마친 서버면 로그인으로 보낸다', async () => {
    mockServer()
    const { at } = openAt(`/setup#${KEY}`)
    await waitFor(() => expect(at()).toBe('/login'))
  })

  it('비었거나 짧거나 서로 다르면 보내지 않고, 서버가 거절한 칸에는 그 까닭을 붙인다', async () => {
    const { sent } = mockServer({
      ...NEEDED,
      'POST /api/auth/setup': () =>
        problem(400, {
          code: 'validation_failed',
          errors: [{ path: 'username', userMessage: '사용자 이름의 형식이 올바르지 않습니다.' }],
        }),
    })
    const { user } = openAt(`/setup#${KEY}`)
    await user.type(await screen.findByLabelText('사용자 이름'), 'HA')
    await user.type(secret('비밀번호'), 'short')
    await press(user, '설정 완료')
    expect(screen.getByText('조직 이름을 입력하세요')).toBeInTheDocument()
    expect(screen.getByText('비밀번호는 12자 이상입니다')).toBeInTheDocument()
    expect(screen.getByText('비밀번호가 일치하지 않습니다')).toBeInTheDocument()
    expect(sent('/api/auth/setup')).toEqual([])

    await user.type(screen.getByLabelText('조직 이름'), '골목 책방')
    await user.clear(secret('비밀번호'))
    await user.type(secret('비밀번호'), 'paper-lantern-31')
    await user.type(secret('비밀번호 확인'), 'paper-lantern-31')
    await press(user, '설정 완료')
    expect(await screen.findByText('사용자 이름의 형식이 올바르지 않습니다.')).toBeInTheDocument()
    expect(screen.getByLabelText('사용자 이름')).toHaveAttribute('aria-invalid', 'true')
  })

  it('2단계 인증을 고르면 바로 등록으로 이어진다', async () => {
    const { user, sent } = await fill({
      status: 'second_factor_setup_required',
      methods: ['totp', 'passkey'],
    })
    await user.click(screen.getByRole('radio', { name: /2단계 인증/ }))
    await press(user, '설정 완료')
    await title('2단계 인증 등록')
    expect(sent('/api/auth/setup')[0]).toMatchObject({ signInPolicy: 'password_and_second_factor' })
    // 첫 계정이라 다른 계정이 없다.
    expect(screen.queryByRole('button', { name: '다른 계정으로 로그인' })).toBeNull()
  })

  it('패스키를 쓸 수 있으면 한 번 권하고, 건너뛸 수 있다', async () => {
    const credentials = withPasskeys()
    const { user, at } = await fill(ENTERED)
    await press(user, '설정 완료')
    await title('패스키 등록')
    await press(user, '나중에')
    await waitFor(() => expect(at()).toBe('/'))
    expect(credentials.create).not.toHaveBeenCalled()
  })

  it('패스키 창을 닫으면 까닭을 보이고, 다시 누르면 등록된다', async () => {
    const credentials = withPasskeys()
    credentials.create.mockRejectedValueOnce(new DOMException('no', 'NotAllowedError'))
    const { user, at } = await fill(ENTERED, {
      'POST /api/auth/passkeys/options': PASSKEY_OPTIONS,
      'POST /api/auth/passkeys': { ...ENTERED, recoveryCodes: null },
    })
    await press(user, '설정 완료')
    await title('패스키 등록')
    await press(user, '패스키 등록')
    expect(await screen.findByText(/패스키 확인을 마치지 못했습니다/)).toBeInTheDocument()
    await press(user, '패스키 등록')
    await waitFor(() => expect(at()).toBe('/'))
  })
})
