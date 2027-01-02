import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, screen, waitFor } from '@testing-library/react'
import { done, json, mockServer, openAt, problem, resetBrowser, secret } from '@/testing/auth-mock'

const LINK = '/recover#7KQ2M-9TX4C-HB6RN-3WYPD'
const ALIVE = { username: 'yuna', resetsSecondFactor: false }

afterEach(() => {
  cleanup()
  resetBrowser()
})

async function fill(user: ReturnType<typeof openAt>['user'], password: string, again = password) {
  await user.clear(await screen.findByLabelText('새 비밀번호'))
  await user.clear(secret('새 비밀번호 확인'))
  await user.type(secret('새 비밀번호'), password)
  await user.type(secret('새 비밀번호 확인'), again)
  await user.click(screen.getByRole('button', { name: '비밀번호 변경' }))
}

describe('비밀번호 재설정', () => {
  it('누구의 비밀번호인지 보이고, 정하면 계정이 채워진 로그인 화면으로 간다', async () => {
    const { sent } = mockServer({
      'POST /api/auth/recover/check': ALIVE,
      'POST /api/auth/recover': done,
    })
    const { user, at } = openAt(LINK)
    expect(await screen.findByText(/yuna 계정의 새 비밀번호/)).toBeInTheDocument()
    expect(window.location.hash).toBe('')
    expect(screen.queryByText(/모두 삭제됩니다/)).toBeNull()
    await fill(user, 'quiet-harbor-90')
    await waitFor(() => expect(at()).toBe('/login'))
    expect(sent('/api/auth/recover')).toEqual([
      { key: expect.stringMatching(/^7KQ2M/), password: 'quiet-harbor-90' },
    ])
    expect(await screen.findByText(/새 비밀번호로 로그인하세요/)).toBeInTheDocument()
    expect(screen.getByLabelText('이메일 또는 사용자 이름')).toHaveValue('yuna')
  })

  it('짧거나 서로 다르면 보내지 않고, 서버가 거절한 까닭은 그 칸에 붙인다', async () => {
    const { sent } = mockServer({
      'POST /api/auth/recover/check': ALIVE,
      'POST /api/auth/recover': () =>
        problem(400, {
          code: 'validation_failed',
          errors: [{ path: 'password', userMessage: '흔히 쓰는 비밀번호입니다.' }],
        }),
    })
    const { user } = openAt(LINK)
    await fill(user, 'short', 'other')
    expect(screen.getByText('비밀번호는 12자 이상입니다')).toBeInTheDocument()
    expect(screen.getByText('비밀번호가 일치하지 않습니다')).toBeInTheDocument()
    expect(sent('/api/auth/recover')).toEqual([])
    await fill(user, 'password1234')
    expect(await screen.findByText('흔히 쓰는 비밀번호입니다.')).toBeInTheDocument()
    expect(secret('새 비밀번호')).toHaveValue('password1234')
  })

  it('2단계 인증도 지우는 링크면 먼저 알린다', async () => {
    mockServer({ 'POST /api/auth/recover/check': { ...ALIVE, resetsSecondFactor: true } })
    openAt(LINK)
    expect(
      await screen.findByText(/인증 앱, 복구 코드, 패스키가 모두 삭제됩니다/),
    ).toBeInTheDocument()
  })

  it('죽은 링크면 칸을 그리지 않고 새 링크를 받게 한다', async () => {
    mockServer({
      'POST /api/auth/recover/check': () =>
        problem(401, { code: 'unauthenticated', reason: 'recovery_key_invalid' }),
    })
    openAt(LINK)
    expect(await screen.findByText('만료되었거나 이미 사용한 링크입니다')).toBeInTheDocument()
    expect(screen.getByText('관리자에게 새 링크를 요청하세요.')).toBeInTheDocument()
    expect(screen.queryByLabelText('새 비밀번호')).toBeNull()
  })

  it('확인하지 못했을 뿐이면 링크가 죽었다고 하지 않고 다시 시도하게 한다', async () => {
    let down = true
    mockServer({
      'POST /api/auth/recover/check': () =>
        down ? Promise.reject(new TypeError('Failed to fetch')) : json(ALIVE),
    })
    const { user } = openAt(LINK)
    expect(await screen.findByText(/서버에 연결하지 못했습니다/)).toBeInTheDocument()
    expect(screen.queryByText(/관리자에게/)).toBeNull()
    down = false
    await user.click(screen.getByRole('button', { name: '다시 시도' }))
    expect(await screen.findByLabelText('새 비밀번호')).toBeInTheDocument()
  })

  it('업데이트하기 전에 만든 링크는 새 링크를 받게 한다', async () => {
    const { calls } = mockServer()
    openAt('/reset/erdd_rst_OLD')
    expect(await screen.findByText('관리자에게 새 링크를 요청하세요.')).toBeInTheDocument()
    expect(calls).toEqual([])
  })
})
