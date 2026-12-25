import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createTRPCClient, httpBatchLink } from '@trpc/client'
import { ReactFlowProvider } from '@xyflow/react'
import { buildSampleModel } from '@erdd/core/src/testing/fixtures.js'
import { UIProvider } from '@develma/ui'
import { TRPCProvider } from '@/lib/trpc'
import type { AppRouter } from '@erdd/server/src/router.js'
import { mockTrpcFetch } from '@/testing/trpc-mock'
import { grantEditPermission } from '@/testing/editor-store'
import { useEditorStore } from './store.js'
import { EditPanel } from './edit-panel.js'
import { useEditorShortcuts } from './use-shortcuts.js'
import { openMenu } from '@/testing/open-menu'

const PROJECT_ID = '018f6b0e-0000-7000-8000-0000000000aa'

/** 캔버스의 단축키 훅. document 에 걸린다. */
function Shortcuts() {
  useEditorShortcuts({ projectId: PROJECT_ID })
  return null
}

function renderEditor() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const trpcClient = createTRPCClient<AppRouter>({ links: [httpBatchLink({ url: '/trpc' })] })
  const w = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <TRPCProvider trpcClient={trpcClient} queryClient={queryClient}>
        <UIProvider>
          <ReactFlowProvider>{children}</ReactFlowProvider>
        </UIProvider>
      </TRPCProvider>
    </QueryClientProvider>
  )
  render(
    <>
      <EditPanel projectId={PROJECT_ID} />
      <Shortcuts />
    </>,
    { wrapper: w },
  )
}

function load() {
  mockTrpcFetch({ 'model.mutate': () => ({ data: { seq: 2 } }) })
  useEditorStore.getState().setLoaded(buildSampleModel(), 1, PROJECT_ID)
  grantEditPermission()
  useEditorStore.getState().setViewMode('physical')
}

/** 마이크로태스크로 미뤄진 mutate 까지 한 바퀴 돈다 — 지워질 것이었다면 이때 지워져 있다. */
const settle = () => new Promise((r) => setTimeout(r, 30))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  useEditorStore.getState().reset()
})

// t1 = 회원등급(컬럼 c1 GRD_CD 하나), t2 = 회원(c2 MBR_NO · c3 MBR_NM · c4 GRD_CD).
describe('단축키 가드 — 메뉴', () => {
  it('컬럼 더 보기 메뉴를 연 채 Delete 를 눌러도 테이블·컬럼이 남는다', async () => {
    load()
    useEditorStore.getState().select('t1')
    renderEditor()

    await openMenu(screen.getByRole('button', { name: 'GRD_CD 더 보기' }))
    expect(screen.getByRole('menu')).toBeInTheDocument()
    await userEvent.keyboard('{Delete}')
    await settle()
    const { model } = useEditorStore.getState()
    expect(model.tables['t1']).toBeDefined()
    expect(model.columns['c1']).toBeDefined()
  })
})

describe('단축키 가드 — 편집 패널 포커스', () => {
  it('NN 토글을 누른 뒤 Backspace 는 펼친 컬럼을 지우지 않는다', async () => {
    load()
    useEditorStore.getState().selectColumn('t2', 'c3', 'replace')
    renderEditor()

    await userEvent.click(screen.getByRole('button', { name: 'NN' }))
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'NN' }))
    await userEvent.keyboard('{Backspace}')
    await settle()
    expect(useEditorStore.getState().model.columns['c3']).toBeDefined()
    expect(useEditorStore.getState().selectedColumnIds).toEqual(['c3'])
  })

  it('압축 행 버튼에서 Enter 로 펼친 뒤 Backspace 는 그 컬럼을 지우지 않는다', async () => {
    load()
    useEditorStore.getState().select('t2')
    renderEditor()

    const row = screen
      .getAllByRole('button', { name: /MBR_NM/ })
      .find((b) => !b.hasAttribute('aria-haspopup'))!
    row.focus()
    await userEvent.keyboard('{Enter}')
    expect(useEditorStore.getState().selectedColumnIds).toEqual(['c3'])
    await userEvent.keyboard('{Backspace}')
    await settle()
    expect(useEditorStore.getState().model.columns['c3']).toBeDefined()
    expect(useEditorStore.getState().model.tables['t2']).toBeDefined()
  })

  it('패널 제목(포커스 불가 영역)을 누른 뒤 Backspace 는 펼친 컬럼을 지우지 않는다', async () => {
    load()
    useEditorStore.getState().selectColumn('t2', 'c3', 'replace')
    renderEditor()

    await userEvent.click(screen.getByRole('heading', { name: /^컬럼/ }))
    // 포커스가 body 에 남지 않고 패널 경계로 간다 — 판정이 이 경로를 실제로 탄다.
    expect(document.activeElement).toBe(document.querySelector('[data-editor-panel]'))
    await userEvent.keyboard('{Backspace}')
    await settle()
    expect(useEditorStore.getState().model.columns['c3']).toBeDefined()
  })

  it('누른 단추가 사라져 포커스가 body 로 떨어져도 이어 친 Backspace 는 테이블을 지우지 않는다', async () => {
    load()
    useEditorStore.getState().select('t2')
    renderEditor()

    await userEvent.click(screen.getByRole('button', { name: '인덱스 컬럼 제거' }))
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: '인덱스 컬럼 제거' })).toBeNull(),
    )
    expect(document.activeElement).toBe(document.body)
    await userEvent.keyboard('{Backspace}')
    await settle()
    expect(useEditorStore.getState().model.tables['t2']).toBeDefined()
  })

  it('패널 메뉴로 컬럼을 지운 뒤에도 같다', async () => {
    load()
    useEditorStore.getState().select('t2')
    renderEditor()

    await openMenu(screen.getByRole('button', { name: 'MBR_NM 더 보기' }))
    await userEvent.click(screen.getByRole('menuitem', { name: '컬럼 삭제' }))
    await waitFor(() => expect(useEditorStore.getState().model.columns['c3']).toBeUndefined())
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
    await userEvent.keyboard('{Backspace}')
    await settle()
    expect(useEditorStore.getState().model.tables['t2']).toBeDefined()
  })

  it('패널 안의 Delete/Backspace 는 기본 동작도 막는다 — WebKit 의 Backspace 뒤로 가기', () => {
    load()
    useEditorStore.getState().selectColumn('t2', 'c3', 'replace')
    renderEditor()
    const panel = document.querySelector<HTMLElement>('[data-editor-panel]')!
    for (const key of ['Backspace', 'Delete']) {
      const ev = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
      panel.dispatchEvent(ev)
      expect(ev.defaultPrevented).toBe(true)
    }
    expect(useEditorStore.getState().model.columns['c3']).toBeDefined()
  })

  it('패널 경계는 포커스를 받는 박스다 — display: contents 가 아니다', () => {
    load()
    renderEditor()
    const panel = document.querySelector<HTMLElement>('[data-editor-panel]')!
    expect(panel.tabIndex).toBe(-1)
    expect(panel).not.toHaveClass('contents')
    expect(panel).toHaveClass('outline-none')
  })

  it('포커스가 패널 밖(body)이면 캔버스에서 고른 컬럼을 Delete 로 지운다 — 기존 동작', async () => {
    load()
    useEditorStore.getState().selectColumn('t2', 'c3', 'replace')
    renderEditor()

    expect(document.activeElement).toBe(document.body)
    await userEvent.keyboard('{Delete}')
    await waitFor(() => expect(useEditorStore.getState().model.columns['c3']).toBeUndefined())
    expect(useEditorStore.getState().model.tables['t2']).toBeDefined()
  })

  it('관계·메모 패널 안에서도 같은 판정이다 — 패널 루트 하나가 경계다', async () => {
    load()
    useEditorStore.getState().selectNote('n1')
    renderEditor()

    // 메모 패널의 아무 버튼에 포커스를 둔다(컴포넌트별 예외 목록이 아니라 DOM 위치로 판정한다).
    const panel = document.querySelector('[data-editor-panel]')!
    within(panel as HTMLElement)
      .getAllByRole('button')[0]!
      .focus()
    await userEvent.keyboard('{Delete}')
    await settle()
    expect(useEditorStore.getState().model.notes['n1']).toBeDefined()
  })
})
