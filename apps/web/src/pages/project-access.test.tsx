import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createTRPCClient, httpBatchLink } from '@trpc/client'
import { UIProvider } from '@develma/ui'
import {
  createEmptyModel,
  DEFAULT_NAMING_RULES,
  DEFAULT_TABLE_OPTIONS,
  type ServerMessage,
} from '@erdd/core'
import { TRPCProvider } from '@/lib/trpc'
import type { AppRouter } from '@erdd/server/src/router.js'
import { RequireAuth } from '@/components/require-auth'
import { addTable, updateTable } from '@/editor/model-edits'
import { useEditorStore } from '@/editor/store'
import { mockTrpcFetch } from '@/testing/trpc-mock'
import { ProjectPage } from './project.js'

const PID = '018f6b0e-0000-7000-8000-0000000000bb'
const T1 = '018f6b0e-0000-7000-8000-0000000000d1'

class FakeSocket {
  static all: FakeSocket[] = []
  readyState = 1
  onopen: (() => void) | null = null
  onmessage: ((e: { data: string }) => void) | null = null
  onclose: ((e: { code: number }) => void) | null = null
  constructor(public url: string) {
    FakeSocket.all.push(this)
  }
  send() {}
  close() {}
  emit(msg: ServerMessage) {
    this.onmessage?.({ data: JSON.stringify(msg) })
  }
}

const state = { role: 'editor' as 'editor' | 'viewer' | null, session: true, seq: 1 }
const model = updateTable(addTable(createEmptyModel(), { id: T1, position: { x: 0, y: 0 } }), T1, {
  logicalName: '비밀 테이블',
  physicalName: 'SECRET',
})

async function openProject() {
  const deny = () =>
    !state.session
      ? { error: { code: -32001, message: '로그인이 필요합니다' } }
      : state.role === null
        ? { error: { code: -32004, message: '프로젝트를 찾을 수 없습니다' } }
        : null
  mockTrpcFetch({
    'auth.me': () =>
      state.session
        ? { data: { id: 'u1', email: 'me@t.dev', name: '나', role: 'user', mode: 'server' } }
        : { error: { code: -32001, message: '로그인이 필요합니다' } },
    'model.get': () => deny() ?? { data: { model, seq: state.seq } },
    'project.get': () =>
      deny() ?? {
        data: {
          id: PID,
          name: '프로젝트',
          dialects: ['postgresql'],
          namingRules: DEFAULT_NAMING_RULES,
          tableOptions: DEFAULT_TABLE_OPTIONS,
          canEdit: state.role === 'editor',
          canManage: false,
        },
      },
  })
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const client = createTRPCClient<AppRouter>({ links: [httpBatchLink({ url: '/trpc' })] })
  render(
    <MemoryRouter initialEntries={[`/p/${PID}`]}>
      <QueryClientProvider client={queryClient}>
        <TRPCProvider trpcClient={client} queryClient={queryClient}>
          <UIProvider>
            <Routes>
              <Route path="/login" element={<p>로그인 화면</p>} />
              <Route
                path="/p/:projectId"
                element={
                  <RequireAuth>
                    <ProjectPage />
                  </RequireAuth>
                }
              />
            </Routes>
          </UIProvider>
        </TRPCProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  )
  await screen.findAllByRole('button', { name: '테이블 추가' })
  expect(screen.getAllByText('SECRET').length).toBeGreaterThan(0)
  await waitFor(() => expect(FakeSocket.all.length).toBeGreaterThan(0))
  const socket = FakeSocket.all.at(-1)!
  act(() => socket.emit({ type: 'ready', seq: 1, peers: [] }))
  return socket
}

beforeEach(() => {
  FakeSocket.all = []
  Object.assign(state, { role: 'editor', session: true })
  vi.stubGlobal('WebSocket', FakeSocket)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  act(() => useEditorStore.getState().reset())
})

describe('열어 둔 창의 권한이 바뀔 때', () => {
  it('볼 수 없게 되면 내용을 치우고 알린다. 다시 볼 수 있게 되면 저절로 열린다', async () => {
    const socket = await openProject()
    state.role = null
    act(() => socket.onclose?.({ code: 4403 }))
    expect(await screen.findByText(/더 이상 볼 수 없습니다/)).toBeInTheDocument()
    expect(screen.queryByText('SECRET')).not.toBeInTheDocument()
    expect(useEditorStore.getState().model.tables).toEqual({})

    state.role = 'viewer' // 역할을 바꾸려면 뺐다가 다시 넣는다
    expect(await screen.findByText('읽기 전용', {}, { timeout: 8000 })).toBeInTheDocument()
    expect(FakeSocket.all.length).toBeGreaterThan(1)
  }, 15000)

  it('볼 수는 있으면 읽기 전용으로 바꾸고 알린다', async () => {
    const socket = await openProject()
    state.role = 'viewer'
    act(() => socket.emit({ type: 'ready', seq: 1, peers: [] }))
    expect(await screen.findByText('읽기 전용')).toBeInTheDocument()
    expect(await screen.findByText(/편집할 수 없습니다/)).toBeInTheDocument()
    expect(screen.getAllByText('SECRET').length).toBeGreaterThan(0)
  })

  it('로그인이 끝나면 내용을 치우고 로그인 화면에서 알린다', async () => {
    const socket = await openProject()
    state.session = false
    act(() => socket.onclose?.({ code: 4401 }))
    expect(await screen.findByText('로그인 화면')).toBeInTheDocument()
    expect(await screen.findByText(/로그아웃되었습니다/)).toBeInTheDocument()
    expect(useEditorStore.getState().model.tables).toEqual({})
  })

  it('권한은 그대로인데 닫혔으면 다시 붙는다', async () => {
    const socket = await openProject()
    act(() => socket.onclose?.({ code: 4403 }))
    await waitFor(() => expect(FakeSocket.all).toHaveLength(2))
    expect(screen.getAllByText('SECRET').length).toBeGreaterThan(0)
  })
})
