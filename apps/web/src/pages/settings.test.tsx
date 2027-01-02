import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, screen, waitFor, within } from '@testing-library/react'
import { toast } from '@/lib/toast'
import {
  CODES,
  ENTERED,
  PASSKEY_OPTIONS,
  TOTP,
  done,
  mockServer,
  openAt,
  problem,
  resetBrowser,
  secret,
  title,
  typeCode,
  withPasskeys,
} from '@/testing/auth-mock'

vi.mock('@/lib/toast', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

const MAC = { id: 'k1', name: 'Mac', createdAt: '2026-01-02T03:00:00Z', lastUsedAt: null }
const PHONE = { ...MAC, id: 'k2', name: 'iPhone', lastUsedAt: '2026-01-05T03:00:00Z' }
const ON = {
  required: false,
  enabled: true,
  confirmed: true,
  addable: ['totp', 'passkey'],
  totp: { createdAt: '2026-01-02T03:00:00Z' },
  recoveryCodesLeft: 8,
  passkeys: [MAC, PHONE],
}
const OFF = { ...ON, enabled: false, totp: null, recoveryCodesLeft: 0, passkeys: [] }
const later = () => problem(403, { code: 'permission_denied', reason: 'confirmation_required' })

afterEach(() => {
  cleanup()
  resetBrowser()
  vi.clearAllMocks()
})

async function show(overview: object, more: Record<string, unknown> = {}) {
  const server = mockServer({ 'GET /api/auth/security': overview, ...more })
  const page = openAt('/settings')
  await screen.findByRole('heading', { level: 2, name: '2단계 인증' })
  return { ...page, ...server }
}
type User = ReturnType<typeof openAt>['user']
const press = (user: User, name: string) => user.click(screen.getByRole('button', { name }))
async function answer(user: User, label: string) {
  const question = await screen.findByRole('alertdialog')
  await user.click(within(question).getByRole('button', { name: label }))
  return question
}

describe('설정', () => {
  it('큰 제목이 화면의 이름을 말하고, 카드의 제목은 그 아래 단계다', async () => {
    await show(OFF)
    await title('설정')
    for (const name of ['로그인', '2단계 인증', '액세스 토큰'])
      expect(screen.getByRole('heading', { level: 2, name })).toBeInTheDocument()
  })

  it('비밀번호만 쓰는 계정에는 복구 코드를 말하지 않는다', async () => {
    await show(OFF)
    expect(screen.queryByText('복구 코드')).toBeNull()
    expect(screen.getByRole('button', { name: '인증 앱 등록' })).toBeInTheDocument()
    // 이 브라우저에서 쓸 수 없고 등록한 것도 없으면 패스키 카드가 없다.
    expect(screen.queryByRole('heading', { name: '패스키' })).toBeNull()
  })

  it('켜 둔 것과 남은 복구 코드, 패스키마다 마지막 사용일을 보인다', async () => {
    withPasskeys()
    await show(ON)
    // 인증 앱과, 아직 쓰지 않은 패스키.
    expect(screen.getAllByText('2026. 1. 2. 등록')).toHaveLength(2)
    expect(screen.getByText('8개 남음')).toBeInTheDocument()
    expect(screen.getByText('마지막 사용 2026. 1. 5.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'iPhone 패스키 삭제' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '패스키 추가' })).toBeInTheDocument()
  })

  it('로그인이 끝나 있으면 로그인 화면으로 보낸다', async () => {
    mockServer({
      'GET /api/auth/security': () => problem(401, { code: 'unauthenticated' }),
    })
    const { at } = openAt('/settings')
    await waitFor(() => expect(at()).toBe('/login'))
  })
})

describe('비밀번호 변경', () => {
  async function open(result: unknown) {
    const page = await show(OFF, { 'POST /api/auth/change-password': result })
    await press(page.user, '비밀번호 변경')
    await screen.findByRole('dialog', { name: '비밀번호 변경' })
    return page
  }
  async function fill(user: User, current: string, next: string, again = next) {
    for (const [label, value] of [
      ['현재 비밀번호', current],
      ['새 비밀번호', next],
      ['새 비밀번호 확인', again],
    ] as const) {
      await user.clear(secret(label))
      await user.type(secret(label), value)
    }
    await press(user, '변경')
  }

  it('새 비밀번호가 짧거나 서로 다르면 보내지 않는다', async () => {
    const { user, sent } = await open(done)
    await fill(user, 'password-1', 'short', 'other')
    expect(screen.getByText('비밀번호는 12자 이상입니다')).toBeInTheDocument()
    expect(screen.getByText('새 비밀번호가 일치하지 않습니다')).toBeInTheDocument()
    expect(sent('/api/auth/change-password')).toEqual([])
  })

  it('틀린 칸에 까닭을 붙이고, 맞으면 닫고 알린다', async () => {
    const answers = [
      problem(401, { code: 'unauthenticated', reason: 'invalid_credentials' }),
      problem(400, {
        code: 'validation_failed',
        errors: [{ path: 'newPassword', userMessage: '흔히 쓰는 비밀번호입니다.' }],
      }),
      done(),
    ]
    const { user, sent, at } = await open(() => answers.shift()!)
    await fill(user, 'wrong', 'password1234')
    expect(await screen.findByText('현재 비밀번호가 올바르지 않습니다')).toBeInTheDocument()
    await press(user, '변경')
    expect(await screen.findByText('흔히 쓰는 비밀번호입니다.')).toBeInTheDocument()
    await fill(user, 'password-1', 'quiet-harbor-90')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(toast.success).toHaveBeenCalledWith('비밀번호를 변경했습니다')
    expect(sent('/api/auth/change-password').at(-1)).toEqual({
      currentPassword: 'password-1',
      newPassword: 'quiet-harbor-90',
    })
    expect(at()).toBe('/settings')
  })
})

describe('2단계 인증과 패스키', () => {
  it('인증 앱을 창에서 등록하고, 복구 코드는 「완료」 를 눌러야 닫힌다', async () => {
    const { user, sent, calls } = await show(OFF, {
      'POST /api/auth/totp/setup': TOTP,
      'POST /api/auth/totp': { ...ENTERED, recoveryCodes: CODES },
    })
    await press(user, '인증 앱 등록')
    const box = await screen.findByRole('dialog', { name: '인증 앱 등록' })
    await typeCode(user, '123456')
    await user.click(within(box).getByRole('button', { name: '등록' }))
    const codes = await screen.findByRole('dialog', { name: '복구 코드' })
    expect(sent('/api/auth/totp')).toEqual([{ state: 's1', code: '123456' }])
    await user.keyboard('{Escape}')
    expect(screen.getByRole('dialog', { name: '복구 코드' })).toBeInTheDocument()
    await user.click(within(codes).getByRole('button', { name: '완료' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    const loads = () => calls.filter((c) => c.path === '/api/auth/security').length
    await waitFor(() => expect(loads()).toBe(2))
  })

  it.each([
    ['다른 수단이 남으면', {}, '남은 수단으로 계속됩니다'],
    ['마지막이면', { passkeys: [] }, '이제 비밀번호만으로 로그인할 수 있습니다'],
  ])('인증 앱을 끄기 전에 묻고, %s 그 결과를 알린다', async (_name, state, words) => {
    const { user, sent } = await show({ ...ON, ...state }, { 'POST /api/auth/totp/remove': done })
    await press(user, '인증 앱 끄기')
    expect(await screen.findByRole('alertdialog')).toHaveTextContent(words)
    expect(sent('/api/auth/totp/remove')).toEqual([])
    await answer(user, '끄기')
    await waitFor(() => expect(sent('/api/auth/totp/remove')).toHaveLength(1))
  })

  it('필수인 서버에서는 하나뿐인 수단을 끌 수 없고, 까닭을 적는다', async () => {
    await show({ ...ON, required: true, passkeys: [] })
    expect(screen.queryByRole('button', { name: '인증 앱 끄기' })).toBeNull()
    expect(screen.getByText(/하나뿐인 수단은 삭제할 수 없습니다/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '인증 앱 변경' })).toBeInTheDocument()
  })

  it('확인한 지 오래됐으면 본인 확인을 받고 하던 일을 마친다', async () => {
    let confirmed = false
    const answers = [
      problem(401, { code: 'unauthenticated', reason: 'second_factor_invalid' }),
      done(),
    ]
    const { user, sent } = await show(ON, {
      'POST /api/auth/passkeys/remove': () => (confirmed ? done() : later()),
      'POST /api/auth/confirm': () => {
        const result = answers.shift()!
        confirmed = result.status === 204
        return result
      },
    })
    await press(user, 'iPhone 패스키 삭제')
    await answer(user, '삭제')
    const box = await screen.findByRole('dialog', { name: '본인 확인' })
    await user.type(within(box).getByLabelText('비밀번호'), 'river-stone-42')
    await typeCode(user, '000000')
    await user.click(within(box).getByRole('button', { name: '확인' }))
    expect(await within(box).findByText(/코드가 올바르지 않거나/)).toBeInTheDocument()
    await typeCode(user, '123456')
    await user.click(within(box).getByRole('button', { name: '확인' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(sent('/api/auth/confirm').at(-1)).toEqual({
      password: 'river-stone-42',
      code: '123456',
    })
    expect(sent('/api/auth/passkeys/remove')).toEqual([{ id: 'k2' }, { id: 'k2' }])
  })

  it('본인 확인을 그만두면 오류를 보이지 않고 그대로 둔다', async () => {
    const { user } = await show(ON, { 'POST /api/auth/totp/remove': later })
    await press(user, '인증 앱 끄기')
    await answer(user, '끄기')
    await screen.findByRole('dialog', { name: '본인 확인' })
    await press(user, '취소')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('복구 코드를 새로 발급하기 전에 앞의 것이 끝난다고 알린다', async () => {
    const { user } = await show(ON, { 'POST /api/auth/recovery-codes': { recoveryCodes: CODES } })
    await press(user, '복구 코드 새로 발급')
    const question = await screen.findByRole('dialog', { name: '복구 코드를 새로 발급할까요?' })
    expect(question).toHaveTextContent('모두 사용할 수 없게 됩니다')
    await user.click(within(question).getByRole('button', { name: '새로 발급' }))
    expect(await screen.findByRole('dialog', { name: '복구 코드' })).toBeInTheDocument()
  })

  it('패스키를 더하고, 이미 등록한 기기면 그렇다고 알린다', async () => {
    const credentials = withPasskeys()
    credentials.create.mockRejectedValueOnce(new DOMException('again', 'InvalidStateError'))
    const { user, sent } = await show(ON, {
      'POST /api/auth/passkeys/options': PASSKEY_OPTIONS,
      'POST /api/auth/passkeys': { ...ENTERED, recoveryCodes: null },
    })
    await press(user, '패스키 추가')
    expect(await screen.findByText('이미 등록한 패스키입니다.')).toBeInTheDocument()
    await press(user, '패스키 추가')
    await waitFor(() => expect(sent('/api/auth/passkeys')).toHaveLength(1))
    await waitFor(() => expect(screen.queryByText('이미 등록한 패스키입니다.')).toBeNull())
  })
})

it('사용자 메뉴의 로그아웃은 세션을 끝내고 로그인 화면으로 간다', async () => {
  const { user, at, sent } = await show(OFF, { 'POST /api/auth/sign-out': done })
  await press(user, '하늘')
  await user.click(await screen.findByRole('menuitem', { name: '로그아웃' }))
  await waitFor(() => expect(at()).toBe('/login'))
  expect(sent('/api/auth/sign-out')).toHaveLength(1)
})
