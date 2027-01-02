import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, waitFor } from '@testing-library/react'
import { mockServer, openAt, resetBrowser } from '@/testing/auth-mock'
import { routes } from './routes.js'

vi.mock('@/lib/browser-nav', () => ({ assignLocation: vi.fn(), reloadPage: vi.fn() }))

afterEach(() => {
  cleanup()
  resetBrowser()
})

/** 로그인하지 않고 여는 화면. 로컬 모드에서 이리로 오는 길은 없다. */
const OPEN = ['/login', '/setup', '/recover', '/invite/:token', '/reset/:token', '*']
/** 라우트 표에서 뽑으므로 화면을 더하면 저절로 는다. */
const paths = routes.map((route) => route.path!).filter((path) => !OPEN.includes(path))

it('볼 화면이 있다', () => expect(paths.length).toBeGreaterThanOrEqual(6))

/**
 * `erdd serve` 의 서버에는 `/trpc` 와 `/local` 뿐이다. 웹은 서버와 같은 것이라, 로그인하는 서버의 주소를 부르는
 * 부품이 로컬 모드의 화면에 들어가면 사용자는 이유 없는 오류를 본다.
 */
it.each(paths)('로컬 모드의 %s 는 /trpc 와 /local 밖을 부르지 않는다', async (path) => {
  const me = vi.fn(() => ({
    data: { id: 'x', email: 'local@erdd', name: '로컬', role: 'user', mode: 'local' },
  }))
  const { calls } = mockServer({}, { 'auth.me': me })
  vi.stubGlobal(
    'EventSource',
    class {
      close() {}
      addEventListener() {}
    },
  )
  openAt(path.replace(/:\w+/g, '00000000-0000-7000-8000-000000000001'))
  await waitFor(() => expect(me).toHaveBeenCalled())
  // 화면이 그려진 다음에 부르는 것까지 기다린다. 오지 않을 것이라 신호가 없다.
  await new Promise((resolve) => setTimeout(resolve, 150))
  expect(calls.map((c) => c.path).filter((p) => !p.startsWith('/local/'))).toEqual([])
})
