import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createTRPCClient, httpBatchLink } from '@trpc/client'
import { RouterProvider, createMemoryRouter } from 'react-router'
import { vi } from 'vitest'
import { UIProvider } from '@develma/ui'
import type { AppRouter } from '@erdd/server/src/router.js'
import { TRPCProvider } from '@/lib/trpc'
import { mockTrpcFetch } from '@/testing/trpc-mock'
import { routes } from '@/routes'

type Api = Record<string, unknown>
export type Sent = { method: string; path: string; body: unknown }

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
export const done = () => new Response(null, { status: 204 })
/** `@sillplate/auth` 가 내는 오류의 모양. */
export const problem = (status: number, body: object) =>
  new Response(JSON.stringify({ type: 'about:blank', title: 'Error', status, ...body }), {
    status,
    headers: { 'content-type': 'application/problem+json' },
  })

export const CONFIG = {
  setup: { required: false },
  methods: ['password'],
  secondFactors: ['totp', 'passkey'],
  singleAccount: false,
}
export const config = (more: object = {}) => ({
  publicUrl: 'http://localhost:3000',
  auth: { ...CONFIG, ...more },
})
export const HANEUL = { id: 'u1', username: 'haneul', name: '하늘', email: null, role: 'admin' }
export const ENTERED = { status: 'signed_in', user: HANEUL }
export const CODES = ['7KQ2M-9TX4C-HB6RN', '3WYPD-J81VE-5QGZA']
export const TOTP = {
  secret: 'JBSWY3DPEHPK3PXP',
  uri: 'otpauth://totp/x?secret=JBSWY3DPEHPK3PXP',
  state: 's1',
  expiresAt: '2099-01-01T00:30:00Z',
}
export const PASSKEY_OPTIONS = {
  options: { challenge: 'AAAA', user: { id: 'dTE', name: 'haneul', displayName: 'haneul' } },
  state: 'p1',
}

/** 로그인한 사람에게 tRPC 가 주는 것. `auth.me` 를 따로 주면 그것이 이긴다. */
const SIGNED_IN: Parameters<typeof mockTrpcFetch>[0] = {
  'auth.me': () => ({
    data: { id: 'u1', email: 'haneul', name: '하늘', role: 'admin', mode: 'server' },
  }),
  'auth.tokens.list': () => ({ data: [] }),
  'org.list': () => ({ data: [] }),
  'promotion.pendingCount': () => ({ data: { total: 0, byOrg: [] } }),
}

/**
 * `/trpc` 와 `/api` 를 함께 받는 가짜 서버. `api` 의 키는 `POST /api/auth/sign-in` 처럼 메서드와 주소다.
 * 값이 함수가 아니면 JSON 으로 내고, 없는 주소는 404 다.
 */
export function mockServer(api: Api = {}, trpc: Parameters<typeof mockTrpcFetch>[0] = {}) {
  mockTrpcFetch({ ...SIGNED_IN, ...trpc })
  const trpcFetch = globalThis.fetch
  const answers: Api = { 'GET /api/config': config(), ...api }
  const calls: Sent[] = []
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const { pathname: path } = new URL(String(input), 'http://localhost')
    if (path.startsWith('/trpc')) return trpcFetch(input, init)
    const method = init.method ?? 'GET'
    calls.push({
      method,
      path,
      body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
    })
    const answer = answers[`${method} ${path}`]
    if (answer === undefined) return problem(404, { code: 'not_found' })
    return typeof answer === 'function'
      ? (answer as () => Response | Promise<Response>)()
      : json(answer)
  })
  return {
    calls,
    /** 그 주소로 보낸 본문들. */
    sent: (path: string) => calls.filter((c) => c.path === path).map((c) => c.body),
  }
}

/** 실제 라우트 표로 연다. */
export function openAt(path: string) {
  window.history.replaceState(null, '', path)
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const trpcClient = createTRPCClient<AppRouter>({ links: [httpBatchLink({ url: '/trpc' })] })
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  render(
    <QueryClientProvider client={queryClient}>
      <TRPCProvider trpcClient={trpcClient} queryClient={queryClient}>
        <UIProvider>
          <RouterProvider router={router} />
        </UIProvider>
      </TRPCProvider>
    </QueryClientProvider>,
  )
  return { router, user: userEvent.setup(), at: () => router.state.location.pathname }
}

/** 이 브라우저에서 패스키를 쓸 수 있게 한다. 서명이 맞는지는 서버의 시험이 본다. */
export function withPasskeys() {
  const bytes = new Uint8Array([1, 2, 3]).buffer
  const made = {
    id: 'AQID',
    rawId: bytes,
    type: 'public-key',
    getClientExtensionResults: () => ({}),
    response: {
      clientDataJSON: bytes,
      attestationObject: bytes,
      authenticatorData: bytes,
      signature: bytes,
      userHandle: null,
    },
  }
  const credentials = { create: vi.fn(async () => made), get: vi.fn(async () => made) }
  vi.stubGlobal('PublicKeyCredential', function PublicKeyCredential() {})
  Object.defineProperty(navigator, 'credentials', { value: credentials, configurable: true })
  return credentials
}

export function resetBrowser() {
  vi.unstubAllGlobals()
  Reflect.deleteProperty(navigator, 'credentials')
  window.history.replaceState(null, '', '/')
}

export const title = (name: string) => screen.findByRole('heading', { level: 1, name })
/** 이름이 같은 선택지(「비밀번호」)와 가른다. */
export const secret = (label: string) =>
  screen.getByLabelText(label, { selector: 'input[type="password"]' })
export async function typeCode(user: ReturnType<typeof userEvent.setup>, code: string) {
  await user.click(screen.getByLabelText('1번째 자리'))
  await user.keyboard(code)
}
