import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createTRPCClient, httpBatchLink } from '@trpc/client'
import { deleteTableCascade } from '@erdd/core'
import { buildSampleModel } from '@erdd/core/src/testing/fixtures.js'
import { UIProvider } from '@develma/ui'
import type { AppRouter } from '@erdd/server/src/router.js'
import { TRPCProvider } from '@/lib/trpc'
import { grantEditPermission } from '@/testing/editor-store'
import { mockTrpcFetch } from '@/testing/trpc-mock'
import { useEditorStore } from './store.js'
import { useDeleteWithUndo } from './use-delete-with-undo.js'
import { useUndoRedo } from './use-model.js'

const PROJECT_ID = '018f6b0e-0000-7000-8000-0000000000aa'

function Buttons() {
  const remove = useDeleteWithUndo(PROJECT_ID)
  const { undo } = useUndoRedo(PROJECT_ID)
  const drop = (id: string) => () =>
    void remove((m) => deleteTableCascade(m, id), { summary: '삭제', title: `${id} 삭제함` })
  return (
    <>
      <button onClick={drop('t1')}>t1 지우기</button>
      <button onClick={drop('t2')}>t2 지우기</button>
      <button onClick={() => void undo()}>실행 취소</button>
    </>
  )
}

const tables = () => Object.keys(useEditorStore.getState().model.tables)
const click = (name: string) => userEvent.click(screen.getByRole('button', { name }))
/** 토스트는 새것이 앞에 온다는 약속이 없으므로 제목으로 찾는다. */
const undoOf = (title: string) =>
  screen.getByText(title).closest('[role="alertdialog"]')!.querySelector('button')!

describe('useDeleteWithUndo', () => {
  beforeEach(() => {
    let seq = 1
    mockTrpcFetch({ 'model.mutate': () => ({ data: { seq: ++seq } }) })
    useEditorStore.getState().setLoaded(buildSampleModel(), 1, PROJECT_ID)
    grantEditPermission()
    const queryClient = new QueryClient()
    const trpcClient = createTRPCClient<AppRouter>({ links: [httpBatchLink({ url: '/trpc' })] })
    render(
      <QueryClientProvider client={queryClient}>
        <TRPCProvider trpcClient={trpcClient} queryClient={queryClient}>
          <UIProvider>
            <Buttons />
          </UIProvider>
        </TRPCProvider>
      </QueryClientProvider>,
    )
  })
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    useEditorStore.getState().reset()
  })

  it('마지막 편집이면 되살린다', async () => {
    await click('t1 지우기')
    await screen.findByText('t1 삭제함')
    await userEvent.click(undoOf('t1 삭제함'))
    await waitFor(() => expect(tables()).toContain('t1'))
  })

  it('그 뒤에 다른 편집이 있으면 건드리지 않고 순서를 알린다', async () => {
    await click('t1 지우기')
    await screen.findByText('t1 삭제함')
    await click('t2 지우기')
    await screen.findByText('t2 삭제함')
    await userEvent.click(undoOf('t1 삭제함'))
    expect(
      await screen.findByText(/이후 편집부터 Cmd\/Ctrl\+Z로 차례대로 실행 취소하세요/),
    ).toBeInTheDocument()
    expect(tables()).not.toContain('t2')
  })

  it('이미 되살렸으면 실행 취소를 권하지 않는다', async () => {
    await click('t1 지우기')
    await screen.findByText('t1 삭제함')
    await click('실행 취소')
    await waitFor(() => expect(tables()).toContain('t1'))
    await userEvent.click(undoOf('t1 삭제함'))
    expect(await screen.findByText(/이미 복원했거나/)).toBeInTheDocument()
  })

  it('다시 읽기로 기록이 비워졌으면 실행 취소를 권하지 않는다', async () => {
    await click('t1 지우기')
    await screen.findByText('t1 삭제함')
    act(() => useEditorStore.setState({ undoStack: [], redoStack: [] }))
    await userEvent.click(undoOf('t1 삭제함'))
    expect(await screen.findByText(/이미 복원했거나/)).toBeInTheDocument()
  })
})
