import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createTRPCClient, httpBatchLink } from '@trpc/client'
import { UIProvider } from '@develma/ui'
import { TRPCProvider } from '@/lib/trpc'
import type { AppRouter } from '@erdd/server/src/router.js'
import { createEmptyModel, DEFAULT_TABLE_OPTIONS } from '@erdd/core'
import { mockTrpcFetch } from '@/testing/trpc-mock'
import { CLI_VERSION } from '@/testing/cli-version'
import { RequireAuth } from '@/components/require-auth'
import { useEditorStore } from '@/editor/store'
import { ProjectPage } from './project.js'

const PROJECT_ID = '018f6b0e-0000-7000-8000-0000000000bb'

/** EventSource·WebSocket 은 jsdom 에 없다 — 로컬은 SSE 를, 서버는 소켓을 연다. */
class FakeEventSource {
  onmessage: ((e: { data: string }) => void) | null = null
  constructor(public url: string) {}
  close() {}
}
class FakeSocket {
  static readonly OPEN = 1
  readyState = 1
  onopen: (() => void) | null = null
  onmessage: ((e: { data: string }) => void) | null = null
  onclose: (() => void) | null = null
  constructor(public url: string) {}
  send() {}
  close() {}
}

/**
 * ⚠️ **저장 상태를 렌더 전에 세운다.** 렌더 뒤에 세우면 첫 단언이 리렌더보다 먼저 지나가
 * 「배너가 없다」가 **가드와 무관하게** 통과한다(실제로 그렇게 써서 구분력이 없었다).
 */
function renderProject(
  mode: 'server' | 'local',
  handlers: Parameters<typeof mockTrpcFetch>[0] = {},
) {
  useEditorStore.getState().setLocalSaveStatus({ dirty: true, external: true })
  mockTrpcFetch({
    'auth.me': () => ({
      data: { id: 'u1', email: 'me@t.dev', name: '사용자', role: 'user', mode },
    }),
    'model.get': () => ({ data: { model: createEmptyModel(), seq: 0 } }),
    'project.get': () => ({
      data: {
        id: PROJECT_ID,
        orgId: 'o1',
        name: '프로젝트',
        description: '',
        dialects: ['postgresql'],
        namingRules: {
          case: 'UPPER_SNAKE',
          separator: '_',
          logicalSeparator: '_',
          maxLengthBytes: 30,
          tablePhysicalTemplate: '',
          tableLogicalTemplate: '',
        },
        tableOptions: DEFAULT_TABLE_OPTIONS,
        createdAt: new Date(0).toISOString(),
        myRole: 'admin',
        myOrgRole: 'owner',
        canEdit: true,
        canManage: true,
      },
    }),
    ...handlers,
  })
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const trpcClient = createTRPCClient<AppRouter>({ links: [httpBatchLink({ url: '/trpc' })] })
  const wrapper = ({ children }: { children: ReactNode }) => (
    <MemoryRouter initialEntries={[`/p/${PROJECT_ID}`]}>
      <QueryClientProvider client={queryClient}>
        <TRPCProvider trpcClient={trpcClient} queryClient={queryClient}>
          <UIProvider>{children}</UIProvider>
        </TRPCProvider>
      </QueryClientProvider>
    </MemoryRouter>
  )
  render(
    <RequireAuth>
      <Routes>
        <Route path="/p/:projectId" element={<ProjectPage />} />
      </Routes>
    </RequireAuth>,
    { wrapper },
  )
}

beforeEach(() => {
  vi.stubGlobal('EventSource', FakeEventSource)
  vi.stubGlobal('WebSocket', FakeSocket)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  useEditorStore.getState().reset()
})

describe('ProjectPage 의 로컬 가드', () => {
  /**
   * 🔥 **서버 모드에는 저장 UI 가 하나도 없어야 한다.** 렌더 자체를 막는 것이 요점이다 —
   * `LocalSaveControls`/`LocalSaveBanner` 가 마운트되면 `useLocalSave` 가 `Cmd+S` 를 가로채
   * 서버 모드에서 브라우저의 「페이지 저장」이 죽는다(cli.md 「로컬 라우터는 서버 라우터의 계약을 따른다」 의 「닫아 두는 것이 아니라
   * 렌더하지 않는 것」과 같은 규칙).
   */
  it('서버 모드에는 저장 UI 가 하나도 없다', async () => {
    renderProject('server')
    // ⚠️ **`loaded` 가 된 뒤에 단언해야 한다.** 저장 컨트롤은 `loaded && isLocal` 가드 아래에
    // 있어서, 로딩 중에 재면 `isLocal` 가드를 떼도 「없다」가 통과한다(실제로 그랬다).
    // 「버전」은 `loaded` 일 때만 뜨는 HeaderTools 의 버튼이라 그 시점의 표식으로 쓴다.
    await screen.findByRole('button', { name: /버전/ })
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByRole('button', { name: /저장$/ })).toBeNull()
    expect(screen.queryByRole('button', { name: '저장 옵션' })).toBeNull()
  })

  it('로컬 모드에서는 같은 상태에서 배너와 저장 버튼이 뜬다', async () => {
    renderProject('local')
    await screen.findByRole('button', { name: /버전/ })
    expect(await screen.findByRole('alert')).toHaveTextContent('다른 곳에서 파일을 변경했습니다')
    expect(screen.getByRole('button', { name: /저장$/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '저장 옵션' })).toBeInTheDocument()
  })
})

describe('ProjectPage 의 손상 배너', () => {
  async function renderBlocked(failure: { path: string; message: string }) {
    renderProject('local')
    await screen.findByRole('button', { name: /버전/ })
    act(() => useEditorStore.getState().setBlocked([failure]))
    return screen.findByText(/파일을 읽지 못해 편집할 수 없습니다/)
  }

  it('고칠 파일의 경로를 말하되, 메시지에 이미 있으면 되풀이하지 않는다', async () => {
    const path = '.erdd/model/tables/MBR.yaml'
    expect(await renderBlocked({ path, message: '객체가 아닙니다' })).toHaveTextContent(
      `다시 열립니다. ${path}: 객체가 아닙니다`,
    )
    act(() =>
      useEditorStore
        .getState()
        .setBlocked([{ path: '.erdd/model/', message: `${path}을 읽지 못했습니다` }]),
    )
    expect(screen.getByText(/파일을 읽지 못해/)).toHaveTextContent(
      `다시 열립니다. ${path}을 읽지 못했습니다`,
    )
  })

  it('잠긴 동안에는 파일 충돌 배너를 숨기고, 풀리면 다시 보인다', async () => {
    await renderBlocked({ path: '.erdd/model/', message: '깨졌습니다' })
    expect(screen.queryByText(/다른 곳에서 파일을 변경했습니다/)).toBeNull()
    act(() => useEditorStore.getState().setBlocked(null))
    expect(screen.getByText(/다른 곳에서 파일을 변경했습니다/)).toBeInTheDocument()
  })
})

describe('ProjectPage 의 불러오기 실패', () => {
  const missing = {
    'model.get': () => ({ error: { code: -32004, message: '프로젝트를 찾을 수 없습니다' } }),
  }

  it('없는 프로젝트면 이유와 함께 홈으로 가는 길을 준다', async () => {
    renderProject('server', missing)
    expect(await screen.findByRole('alert')).toHaveTextContent('프로젝트를 찾을 수 없습니다')
    expect(screen.getByRole('link', { name: '홈으로 이동' })).toHaveAttribute('href', '/')
  })

  it('로컬 모드에는 홈이 없어 두지 않는다', async () => {
    renderProject('local', missing)
    expect(await screen.findByText('프로젝트를 찾을 수 없습니다')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: '홈으로 이동' })).toBeNull()
  })
})

describe('ProjectPage 의 좁은 화면 안내', () => {
  // jsdom 은 폭을 모른다 — 폭에 따라 숨는 것은 클래스로, 화면을 가리지 않는 것은 나머지가 남아 있는 것으로 본다.
  it('넓은 화면에서 열라고 알리고 홈으로 가는 길을 두되, 에디터를 가리지 않는다', async () => {
    renderProject('server')
    const notice = await screen.findByText('에디터는 넓은 화면에서 여세요.')
    expect(notice.closest('.md\\:hidden')).not.toBeNull()
    expect(screen.getByRole('link', { name: '홈으로 이동' })).toHaveAttribute('href', '/')
    expect(await screen.findByLabelText('테이블 검색')).toBeInTheDocument()
  })

  it('넘치는 도구 줄과 패널은 그 줄 안에서만 밀려, 안내와 문서는 옆으로 밀리지 않는다', async () => {
    renderProject('server')
    await screen.findByRole('button', { name: /버전/ })
    // jsdom 은 배치를 하지 않는다 — 넘칠 수 있는 세 줄이 저마다 옆으로 스크롤되는지를 클래스로 본다.
    const shell = screen.getByRole('banner').parentElement!
    const rows = [
      screen.getByRole('banner'),
      screen.getByRole('searchbox', { name: '테이블 검색' }).closest('aside')!.parentElement!,
      screen.getByRole('button', { name: '확대' }).closest('.border-t')!,
    ]
    for (const row of rows) {
      expect(row.parentElement).toBe(shell)
      expect(row).toHaveClass('overflow-x-auto')
    }
  })

  it('로컬 모드에는 홈으로 가는 길이 없다', async () => {
    renderProject('local')
    expect(await screen.findByText('에디터는 넓은 화면에서 여세요.')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: '홈으로 이동' })).toBeNull()
  })
})

describe('ProjectPage 의 헤더', () => {
  // 로컬 모드에는 사용자 메뉴가 없다 — 버전은 메뉴가 아니라 헤더 자체에 붙어 있어야 보인다.
  it('로컬 모드에서도 헤더에 제품 버전이 보인다', async () => {
    renderProject('local')
    await screen.findByRole('button', { name: /버전/ })
    expect(within(screen.getByRole('banner')).getByText(`v${CLI_VERSION}`)).toBeInTheDocument()
  })

  it('설정은 아이콘 버튼이고 접근 이름이 「설정」이다', async () => {
    renderProject('server')
    await screen.findByRole('button', { name: /버전/ })
    const settings = within(screen.getByRole('banner')).getByRole('link', { name: '설정' })
    expect(settings).toHaveAttribute('href', `/p/${PROJECT_ID}/settings`)
    // 글자 없이 아이콘만 — 접근 이름은 aria-label 이 갖는다.
    expect(settings).toHaveTextContent(/^$/)
  })
})
