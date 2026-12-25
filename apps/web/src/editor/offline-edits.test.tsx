import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createTRPCClient, httpBatchLink } from '@trpc/client'
import { createEmptyModel, type Op, type ProjectModel } from '@erdd/core'
import { UIProvider } from '@develma/ui'
import { TRPCProvider } from '@/lib/trpc'
import type { AppRouter } from '@erdd/server/src/router.js'
import { fakeModelServer } from '@/testing/fake-model-server'
import { grantEditPermission } from '@/testing/editor-store'
import { addTable, removeTable, updateTable } from './model-edits.js'
import { addColumn } from './column-edits.js'
import { clearOutbox } from './outbox.js'
import { useEditorStore } from './store.js'
import { useModelMutation } from './use-model.js'

const { toastError } = vi.hoisted(() => ({ toastError: vi.fn() }))
vi.mock('@/lib/toast', () => ({
  toast: { info: vi.fn(), error: toastError, success: vi.fn(), dismiss: vi.fn() },
}))

const PID = '018f6b0e-0000-7000-8000-0000000000aa'
const T1 = '018f6b0e-0000-7000-8000-0000000000d1'
const T2 = '018f6b0e-0000-7000-8000-0000000000d2'
const T9 = '018f6b0e-0000-7000-8000-0000000000d9'
const C9 = '018f6b0e-0000-7000-8000-0000000000e9'

function baseModel(): ProjectModel {
  let m = createEmptyModel()
  for (const [id, name] of [
    [T1, '회원'],
    [T2, '주문'],
  ] as const) {
    m = addTable(m, { id, position: { x: 0, y: 0 } })
    m = updateTable(m, id, { logicalName: name, physicalName: name })
  }
  return m
}

const rename = (
  id: string,
  prop: 'logicalName' | 'physicalName',
  from: string,
  to: string,
): Op => ({
  action: 'update',
  entity: 'table',
  entityId: id,
  changes: { [prop]: { from, to } },
})

function setup() {
  const server = fakeModelServer(baseModel())
  useEditorStore.getState().setLoaded(server.model, server.seq, PID)
  grantEditPermission()
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const trpcClient = createTRPCClient<AppRouter>({ links: [httpBatchLink({ url: '/trpc' })] })
  const { result } = renderHook(() => useModelMutation(PID), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>
        <TRPCProvider trpcClient={trpcClient} queryClient={queryClient}>
          <UIProvider>{children}</UIProvider>
        </TRPCProvider>
      </QueryClientProvider>
    ),
  })
  const edit = async (fn: (m: ProjectModel) => ProjectModel) => {
    await act(async () => {
      await result.current(fn)
    })
  }
  /** 화면의 모델이 서버와 같아질 때까지. 새로고침이나 단추 없이 저절로 되어야 한다. */
  const settled = () =>
    waitFor(() => expect(useEditorStore.getState().model).toEqual(server.model), { timeout: 9000 })
  return { server, edit, settled }
}

const said = () => toastError.mock.calls.map((c) => c.join(' ')).join(' / ')
const screen = () => useEditorStore.getState().model

beforeEach(() => toastError.mockClear())
afterEach(() => {
  clearOutbox()
  vi.unstubAllGlobals()
  useEditorStore.getState().reset()
})

describe('서버와 끊긴 동안의 편집', () => {
  it('다시 이어지면 차례대로 저장하고 오류를 알리지 않는다', async () => {
    const { server, edit, settled } = setup()
    server.down = true
    await edit((m) => updateTable(m, T1, { logicalName: '고객' }))
    await edit((m) => updateTable(m, T1, { logicalName: '우수 고객' }))
    await edit((m) => addTable(m, { id: T9, position: { x: 9, y: 9 } }))
    await edit((m) => addColumn(m, T9, { id: C9 }))
    expect(screen().tables[T1]!.logicalName).toBe('우수 고객')
    expect(screen().columns[C9]).toBeDefined()

    server.down = false
    await waitFor(() => expect(server.model.columns[C9]).toBeDefined(), { timeout: 9000 })
    await settled()
    expect(server.model.tables[T1]!.logicalName).toBe('우수 고객')
    expect(toastError).not.toHaveBeenCalled()
  }, 15000)

  it('저장됐는데 답만 잃었으면 두 번 저장하지 않는다', async () => {
    const { server, edit, settled } = setup()
    server.loseNextReply = true
    await edit((m) => addTable(m, { id: T9, position: { x: 9, y: 9 } }))
    await settled()
    expect(server.sent).toHaveLength(1)
    expect(toastError).not.toHaveBeenCalled()
  }, 15000)

  it('답만 잃은 뒤 남이 고치거나 지웠으면 남의 것을 그대로 두고, 저장하지 못했다고 하지 않는다', async () => {
    const { server, edit, settled } = setup()
    server.loseNextReply = true
    await edit((m) => updateTable(m, T1, { logicalName: '고객' }))
    server.other([rename(T1, 'logicalName', '고객', '남의 이름')])
    await settled()
    expect(screen().tables[T1]!.logicalName).toBe('남의 이름')

    server.loseNextReply = true
    await edit((m) => addTable(m, { id: T9, position: { x: 9, y: 9 } }))
    server.other([
      { action: 'delete', entity: 'table', entityId: T9, before: server.model.tables[T9] },
    ])
    await settled()
    expect(screen().tables[T9]).toBeUndefined()
    expect(toastError).not.toHaveBeenCalled()
  }, 25000)

  it('그사이 남이 같은 칸을 고쳤으면 남의 값으로 맞추고 내 값을 알린다', async () => {
    const { server, edit, settled } = setup()
    server.down = true
    await edit((m) => updateTable(m, T1, { logicalName: '내가 친 이름', physicalName: 'MINE' }))
    server.other([rename(T1, 'logicalName', '회원', '남의 이름')])
    server.down = false
    await settled()
    expect(server.model.tables[T1]).toMatchObject({
      logicalName: '남의 이름',
      physicalName: 'MINE',
    })
    expect(said()).toContain('저장하지 못했습니다')
    expect(said()).toContain('내가 친 이름')
    expect(said()).not.toContain('물리명')
  }, 15000)

  it('그사이 남이 지운 테이블의 편집은 알리고, 다른 테이블의 편집은 저장한다', async () => {
    const { server, edit, settled } = setup()
    server.down = true
    await edit((m) => updateTable(m, T1, { logicalName: '사라질 이름' }))
    await edit((m) => updateTable(m, T2, { logicalName: '남을 이름' }))
    server.other([
      { action: 'delete', entity: 'table', entityId: T1, before: server.model.tables[T1] },
    ])
    server.down = false
    await settled()
    expect(server.model.tables[T1]).toBeUndefined()
    expect(server.model.tables[T2]!.logicalName).toBe('남을 이름')
    expect(said()).toContain('사라질 이름')
    expect(said()).not.toContain('남을 이름')
  }, 15000)

  it('그사이 남이 고친 테이블은 지우지 않고 알린다', async () => {
    const { server, edit, settled } = setup()
    server.down = true
    await edit((m) => removeTable(m, T1))
    server.other([rename(T1, 'physicalName', '회원', 'CUSTOMER')])
    server.down = false
    await settled()
    expect(screen().tables[T1]!.physicalName).toBe('CUSTOMER')
    expect(said()).toContain('저장하지 못했습니다')
  }, 15000)

  it('끊긴 사이 편집 권한이 없어졌으면 무엇이 저장되지 않았는지 알린다', async () => {
    const { server, edit, settled } = setup()
    server.down = true
    await edit((m) => updateTable(m, T1, { logicalName: '못 보낸 이름' }))
    server.down = false
    server.rejectNext = { code: -32003, message: '이 프로젝트에서 이 작업을 할 권한이 없습니다' }
    await settled()
    expect(server.model.tables[T1]!.logicalName).toBe('회원')
    expect(said()).toContain('못 보낸 이름')
  }, 15000)

  it('거절된 편집을 되맞추다 끊겨도 거절된 값이 화면에 남지 않는다', async () => {
    const { server, edit, settled } = setup()
    server.rejectNext = { code: -32600, message: '거절' }
    const fetchNow = globalThis.fetch
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const res = await fetchNow(url, init)
      server.down = true // 답을 받은 직후 끊긴다
      return res
    })
    await edit((m) => updateTable(m, T1, { logicalName: '거절된 이름' }))
    vi.stubGlobal('fetch', fetchNow)
    server.down = false
    await settled()
    expect(screen().tables[T1]!.logicalName).toBe('회원')
  }, 15000)

  it('서버가 처리하지 못한 편집(500)은 다시 보낸다', async () => {
    const { server, edit, settled } = setup()
    server.rejectNext = { code: -32603, message: '오류' }
    await edit((m) => updateTable(m, T1, { logicalName: '다시 보낸 이름' }))
    await settled()
    expect(server.model.tables[T1]!.logicalName).toBe('다시 보낸 이름')
    expect(toastError).not.toHaveBeenCalled()
  }, 15000)

  it('들고 있는 동안 온 남의 편집을 화면에 얹지 않고, 이어지면 둘 다 남는다', async () => {
    const { server, edit, settled } = setup()
    server.down = true
    await edit((m) => updateTable(m, T1, { logicalName: '내 이름' }))
    server.other([rename(T1, 'physicalName', '회원', 'CUSTOMER')])
    server.other([rename(T2, 'logicalName', '주문', '발주')])
    expect(useEditorStore.getState().unsent).toBe(1)
    server.down = false
    await settled()
    expect(server.model.tables[T1]).toMatchObject({
      logicalName: '내 이름',
      physicalName: 'CUSTOMER',
    })
    expect(server.model.tables[T2]!.logicalName).toBe('발주')
    expect(useEditorStore.getState().unsent).toBeNull()
    expect(toastError).not.toHaveBeenCalled()
  }, 15000)
})
