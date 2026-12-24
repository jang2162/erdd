import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createTRPCClient, httpBatchLink } from '@trpc/client'
import { ReactFlowProvider } from '@xyflow/react'
import { computeLayout, estimateTableSizes, strategyRequest } from '@erdd/core'
import { UIProvider } from '@develma/ui'
import { TRPCProvider } from '@/lib/trpc'
import type { AppRouter } from '@erdd/server/src/router.js'
import { mockTrpcFetch } from '@/testing/trpc-mock'
import { buildSampleModel } from '@erdd/core/src/testing/fixtures.js'
import { grantEditPermission } from '@/testing/editor-store'
import { useEditorStore } from './store.js'
import { dagreLayered } from './auto-layout.js'
import { Toolbar } from './toolbar.js'
import { openMenu } from '@/testing/open-menu'

/**
 * jsdom 에는 React Flow 실측(`measured`)이 없다. 그래서 툴바가 실측을 쓰는지, 「그룹별」에서 추정과의
 * 큰 쪽을 쓰는지를 보려면 실측을 꾸며 넣어야 한다 — 모든 노드를 추정보다 작은 50×40 으로 잰 것처럼 한다.
 */
const MEASURED = { width: 50, height: 40 }
vi.mock('@xyflow/react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@xyflow/react')>()
  return {
    ...actual,
    useReactFlow: () => {
      const rf = actual.useReactFlow()
      return { ...rf, getNode: (id: string) => ({ id, measured: MEASURED }) }
    },
  }
})

const PROJECT_ID = '018f6b0e-0000-7000-8000-0000000000bc'

function renderToolbar() {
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
  render(<Toolbar projectId={PROJECT_ID} />, { wrapper: w })
}

function model() {
  const m = buildSampleModel()
  m.tables['t3'] = { ...m.tables['t1']!, id: 't3', physicalName: 'LOOSE', groupId: null }
  return m
}

async function choose(item: string) {
  let seq = 1
  mockTrpcFetch({ 'model.mutate': () => ({ data: { seq: ++seq } }) })
  useEditorStore.getState().setLoaded(model(), 1, PROJECT_ID)
  grantEditPermission()
  renderToolbar()
  await openMenu(screen.getByRole('button', { name: /자동 정렬/ }))
  await userEvent.click(screen.getByRole('menuitem', { name: item }))
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  useEditorStore.getState().reset()
})

describe('Toolbar 자동 정렬 — 크기', () => {
  it('실측이 있으면 실측으로 배치한다(위에서 아래로)', async () => {
    await choose('위에서 아래로')
    const m = model()
    const ids = Object.keys(m.tables)
    const expected = computeLayout(
      strategyRequest(m, 'tb', ids, new Map(ids.map((id) => [id, MEASURED]))),
      dagreLayered,
    )
    await waitFor(() => {
      const tables = useEditorStore.getState().model.tables
      for (const [id, p] of expected) expect(tables[id]!.position).toEqual(p)
    })
  })

  it('「그룹별로 묶기」는 테이블마다 실측과 추정 중 큰 쪽으로 잰다 — 그룹 영역(추정)이 묶음 상자 안에 든다', async () => {
    await choose('그룹별로 묶기')
    const m = model()
    const ids = Object.keys(m.tables)
    // 실측 50×40 은 추정보다 작으므로 큰 쪽 = 추정(보기 방식 기본 physical).
    const expected = computeLayout(
      strategyRequest(m, 'groups', ids, estimateTableSizes(m, ids, 'physical')),
      dagreLayered,
    )
    await waitFor(() => {
      const tables = useEditorStore.getState().model.tables
      for (const [id, p] of expected) expect(tables[id]!.position).toEqual(p)
    })
  })
})
