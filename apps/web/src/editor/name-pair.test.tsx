import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createTRPCClient, httpBatchLink } from '@trpc/client'
import { UIProvider } from '@develma/ui'
import { TRPCProvider } from '@/lib/trpc'
import type { AppRouter } from '@erdd/server/src/router.js'
import { mockTrpcFetch } from '@/testing/trpc-mock'
import { grantEditPermission } from '@/testing/editor-store'
import { buildSampleModel } from '@erdd/core/src/testing/fixtures.js'
import { useEditorStore } from './store.js'
import { createTerm, createWord, removeTerm } from './dict-edits.js'
import { updateTable } from './model-edits.js'
import { NamePair } from './name-pair.js'

const PROJECT = '018f6b0e-0000-7000-8000-0000000000aa'

/** 단어 사전을 채운 모델을 store에 싣는다. t2 = 회원/MBR. */
function loadModel(
  over?: { logicalName?: string; physicalName?: string },
  terms?: { id: string; logicalName: string; physicalName: string }[],
) {
  let m = buildSampleModel()
  m = createWord(m, {
    id: 'w1',
    logicalName: '회원',
    abbreviation: 'MBR',
    englishName: null,
    description: null,
    origin: null,
  })
  m = createWord(m, {
    id: 'w2',
    logicalName: '주문',
    abbreviation: 'ORD',
    englishName: null,
    description: null,
    origin: null,
  })
  m = createWord(m, {
    id: 'w3',
    logicalName: '번호',
    abbreviation: 'NO',
    englishName: null,
    description: null,
    origin: null,
  })
  for (const t of terms ?? []) {
    m = createTerm(m, { ...t, domainId: null, description: null, origin: null })
  }
  if (over) m = updateTable(m, 't2', over)
  useEditorStore.getState().setLoaded(m, 1, PROJECT)
  grantEditPermission()
}

/**
 * store 를 **구독해** prop 을 흘리는 래퍼. 원격 변경(실시간·undo·남의 편집)이 실제로 prop 경로로
 * 도착해야 draft 동기화를 시험할 수 있다 — `renderPair` 는 값을 한 번 읽어 고정하므로 그 경로가 없다.
 */
function renderLivePair() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const trpcClient = createTRPCClient<AppRouter>({ links: [httpBatchLink({ url: '/trpc' })] })
  const w = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <TRPCProvider trpcClient={trpcClient} queryClient={queryClient}>
        <UIProvider>{children}</UIProvider>
      </TRPCProvider>
    </QueryClientProvider>
  )
  function Live() {
    const table = useEditorStore((s) => s.model.tables['t2']!)
    return (
      <NamePair
        projectId={PROJECT}
        logicalName={table.logicalName}
        physicalName={table.physicalName}
        idPrefix="tbl"
        physicalLabel="테이블 물리명"
        canEdit
        applyNames={(m, patch) => updateTable(m, 't2', patch)}
      />
    )
  }
  render(<Live />, { wrapper: w })
}

function renderPair(canEdit = true) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const trpcClient = createTRPCClient<AppRouter>({ links: [httpBatchLink({ url: '/trpc' })] })
  const w = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <TRPCProvider trpcClient={trpcClient} queryClient={queryClient}>
        <UIProvider>{children}</UIProvider>
      </TRPCProvider>
    </QueryClientProvider>
  )
  const table = useEditorStore.getState().model.tables['t2']!
  render(
    <NamePair
      projectId={PROJECT}
      logicalName={table.logicalName}
      physicalName={table.physicalName}
      idPrefix="tbl"
      physicalLabel="테이블 물리명"
      canEdit={canEdit}
      applyNames={(m, patch) => updateTable(m, 't2', patch)}
    />,
    { wrapper: w },
  )
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  useEditorStore.getState().reset()
})

describe('NamePair', () => {
  it('blur 하면 값을 커밋한다', async () => {
    mockTrpcFetch({ 'model.mutate': () => ({ data: { seq: 2 } }) })
    loadModel()
    renderPair()
    const input = screen.getByLabelText(/테이블 물리명/) as HTMLInputElement
    await userEvent.clear(input)
    await userEvent.type(input, 'MEMBER')
    await userEvent.tab()
    await waitFor(() =>
      expect(useEditorStore.getState().model.tables['t2']!.physicalName).toBe('MEMBER'),
    )
  })

  it('Enter 로도 커밋한다', async () => {
    mockTrpcFetch({ 'model.mutate': () => ({ data: { seq: 2 } }) })
    loadModel()
    renderPair()
    const input = screen.getByLabelText(/테이블 물리명/) as HTMLInputElement
    await userEvent.clear(input)
    await userEvent.type(input, 'MEMBER{Enter}')
    await waitFor(() =>
      expect(useEditorStore.getState().model.tables['t2']!.physicalName).toBe('MEMBER'),
    )
  })

  // ⚠️ 이 트랙의 핵심 회귀. `preventFocusOnPress` 를 지우면 빨개진다.
  it('치고 blur 없이 화살표를 누르면 방금 친 값을 기준으로 돈다', async () => {
    mockTrpcFetch({ 'model.mutate': () => ({ data: { seq: 2 } }) })
    loadModel()
    renderPair()
    const logical = screen.getByLabelText(/^논리명\*?$/) as HTMLInputElement
    await userEvent.clear(logical)
    await userEvent.type(logical, '회원주문번호') // blur 하지 않는다
    await userEvent.click(screen.getByRole('button', { name: '물리명 채우기' }))
    await waitFor(() => {
      const t = useEditorStore.getState().model.tables['t2']!
      expect(t.physicalName).toBe('MBR_ORD_NO') // 옛 값('회원')이면 'MBR' 이 나온다
      expect(t.logicalName).toBe('회원주문번호') // 친 값도 함께 확정된다
    })
  })

  it('화살표 한 번이 뮤테이션 한 건이다', async () => {
    const calls: unknown[] = []
    mockTrpcFetch({
      'model.mutate': (input) => {
        calls.push(input)
        return { data: { seq: 2 } }
      },
    })
    loadModel()
    renderPair()
    const logical = screen.getByLabelText(/^논리명\*?$/) as HTMLInputElement
    await userEvent.clear(logical)
    await userEvent.type(logical, '회원주문번호')
    await userEvent.click(screen.getByRole('button', { name: '물리명 채우기' }))
    await waitFor(() =>
      expect(useEditorStore.getState().model.tables['t2']!.physicalName).toBe('MBR_ORD_NO'),
    )
    expect(calls).toHaveLength(1)
  })

  it('물리명 칸의 화살표는 논리명을 채운다', async () => {
    mockTrpcFetch({ 'model.mutate': () => ({ data: { seq: 2 } }) })
    loadModel({ logicalName: '', physicalName: 'MBR_ORD' })
    renderPair()
    await userEvent.click(screen.getByRole('button', { name: '논리명 채우기' }))
    await waitFor(() =>
      expect(useEditorStore.getState().model.tables['t2']!.logicalName).toBe('회원_주문'),
    )
  })

  it('복원할 수 없으면 사유를 토스트로 알린다', async () => {
    const { toast } = await import('@/lib/toast')
    const spy = vi.spyOn(toast, 'error').mockImplementation(() => '' as never)
    loadModel({ logicalName: '', physicalName: 'MBR_XXX' })
    renderPair()
    await userEvent.click(screen.getByRole('button', { name: '논리명 채우기' }))
    expect(spy).toHaveBeenCalledWith(expect.stringContaining('XXX'))
    expect(useEditorStore.getState().model.tables['t2']!.logicalName).toBe('')
  })

  it('물리명을 커밋할 때 논리명이 비어 있으면 함께 채운다', async () => {
    mockTrpcFetch({ 'model.mutate': () => ({ data: { seq: 2 } }) })
    loadModel({ logicalName: '', physicalName: '' })
    renderPair()
    const input = screen.getByLabelText(/테이블 물리명/) as HTMLInputElement
    await userEvent.type(input, 'MBR_ORD')
    await userEvent.tab()
    await waitFor(() =>
      expect(useEditorStore.getState().model.tables['t2']!.logicalName).toBe('회원_주문'),
    )
  })

  it('논리명이 이미 있으면 물리명 커밋이 그것을 덮지 않는다', async () => {
    mockTrpcFetch({ 'model.mutate': () => ({ data: { seq: 2 } }) })
    loadModel({ logicalName: '기존이름', physicalName: '' })
    renderPair()
    const input = screen.getByLabelText(/테이블 물리명/) as HTMLInputElement
    await userEvent.type(input, 'MBR_ORD')
    await userEvent.tab()
    await waitFor(() =>
      expect(useEditorStore.getState().model.tables['t2']!.physicalName).toBe('MBR_ORD'),
    )
    expect(useEditorStore.getState().model.tables['t2']!.logicalName).toBe('기존이름')
  })

  it('읽기 전용이면 화살표 버튼이 없고 입력이 readOnly 다', () => {
    loadModel()
    useEditorStore.setState({ canEdit: false })
    renderPair(false)
    expect(screen.queryByRole('button', { name: '물리명 채우기' })).not.toBeInTheDocument()
    expect(screen.getByLabelText(/^논리명\*?$/)).toHaveAttribute('readonly')
  })
})

describe('상대 필드 적용 — 덮어쓰기 4경로', () => {
  // 물리명이 손으로 정해져 있고 논리명을 고치는 상황. 경로마다 물리명이 덮이는지 갈린다.
  const setup = () => loadModel({ logicalName: '회원', physicalName: 'MBR_X' })

  it('blur 는 이미 찬 상대를 덮지 않는다', async () => {
    mockTrpcFetch({ 'model.mutate': () => ({ data: { seq: 2 } }) })
    setup()
    renderPair()
    const logical = screen.getByLabelText(/^논리명\*?$/) as HTMLInputElement
    await userEvent.clear(logical)
    await userEvent.type(logical, '회원_주문')
    await userEvent.tab()
    await waitFor(() =>
      expect(useEditorStore.getState().model.tables['t2']!.logicalName).toBe('회원_주문'),
    )
    expect(useEditorStore.getState().model.tables['t2']!.physicalName).toBe('MBR_X')
  })

  it('Enter 는 덮는다', async () => {
    mockTrpcFetch({ 'model.mutate': () => ({ data: { seq: 2 } }) })
    setup()
    renderPair()
    const logical = screen.getByLabelText(/^논리명\*?$/) as HTMLInputElement
    await userEvent.clear(logical)
    await userEvent.type(logical, '회원_주문{Enter}')
    await waitFor(() =>
      expect(useEditorStore.getState().model.tables['t2']!.physicalName).toBe('MBR_ORD'),
    )
  })

  // ⚠️ blur 가 덮어쓰지 않는 근거는 「손으로 정한 값이 스쳐 지나가는 동작에 파괴되면 안 된다」이고,
  // **아무것도 고치지 않은 Enter** 는 정확히 같은 성격이다. 편집이 없으면 아무 일도 없어야 한다.
  // (main 은 `value === current` 로 즉시 빠졌는데, 덮어쓰기 경로에서 patch 가 2키가 되면서
  //  그 가드가 무력해졌다.)
  it('고치지 않은 Enter 는 상대를 덮지 않고 뮤테이션도 내지 않는다', async () => {
    const calls: unknown[] = []
    mockTrpcFetch({
      'model.mutate': (input) => {
        calls.push(input)
        return { data: { seq: 2 } }
      },
    })
    setup()
    renderPair()
    const logical = screen.getByLabelText(/^논리명\*?$/) as HTMLInputElement
    logical.focus()
    await userEvent.keyboard('{Enter}')
    expect(useEditorStore.getState().model.tables['t2']!.physicalName).toBe('MBR_X')
    expect(calls).toHaveLength(0)
  })

  it('화살표 버튼은 덮는다', async () => {
    mockTrpcFetch({ 'model.mutate': () => ({ data: { seq: 2 } }) })
    setup()
    renderPair()
    const logical = screen.getByLabelText(/^논리명\*?$/) as HTMLInputElement
    await userEvent.clear(logical)
    await userEvent.type(logical, '회원_주문') // blur 하지 않는다
    await userEvent.click(screen.getByRole('button', { name: '물리명 채우기' }))
    await waitFor(() =>
      expect(useEditorStore.getState().model.tables['t2']!.physicalName).toBe('MBR_ORD'),
    )
  })

  it('자동완성 확정은 상대 draft 를 바꾸되 커밋하지 않는다', async () => {
    const calls: unknown[] = []
    mockTrpcFetch({
      'model.mutate': (input) => {
        calls.push(input)
        return { data: { seq: 2 } }
      },
    })
    setup()
    renderPair()
    const logical = screen.getByLabelText(/^논리명\*?$/) as HTMLInputElement
    await userEvent.clear(logical)
    await userEvent.type(logical, '회원_주')
    await userEvent.click(await screen.findByRole('option', { name: /주문/ }))
    // 화면(draft)에는 반영된다
    expect((screen.getByLabelText(/테이블 물리명/) as HTMLInputElement).value).toBe('MBR_ORD')
    // 모델은 아직 그대로다
    expect(calls).toHaveLength(0)
    expect(useEditorStore.getState().model.tables['t2']!.physicalName).toBe('MBR_X')
  })

  it('확정 뒤 blur 하면 두 필드가 한 뮤테이션으로 나간다', async () => {
    const calls: unknown[] = []
    mockTrpcFetch({
      'model.mutate': (input) => {
        calls.push(input)
        return { data: { seq: 2 } }
      },
    })
    setup()
    renderPair()
    const logical = screen.getByLabelText(/^논리명\*?$/) as HTMLInputElement
    await userEvent.clear(logical)
    await userEvent.type(logical, '회원_주')
    await userEvent.click(await screen.findByRole('option', { name: /주문/ }))
    await userEvent.tab()
    await waitFor(() => {
      const t = useEditorStore.getState().model.tables['t2']!
      expect(t.logicalName).toBe('회원_주문')
      expect(t.physicalName).toBe('MBR_ORD')
    })
    expect(calls).toHaveLength(1)
  })

  // ⚠️ 위 「고치지 않은 Enter」 가드는 **내 값만** 보면 안 된다 — 자동완성 확정이 상대 draft 만
  // 바꿔 둔 뒤 내 쪽을 원래 값으로 되돌리면, 내 값 기준으로는 "안 고쳤다"인데 상대 draft 는
  // 더럽다. 그때 조기 반환하면 화면에 보이는 물리명이 저장되지 않고 조용히 사라진다.
  it('내 값을 되돌려도 확정으로 바뀐 상대 draft 는 커밋된다', async () => {
    mockTrpcFetch({ 'model.mutate': () => ({ data: { seq: 2 } }) })
    setup()
    renderPair()
    const logical = screen.getByLabelText(/^논리명\*?$/) as HTMLInputElement
    await userEvent.clear(logical)
    await userEvent.type(logical, '회원_주')
    await userEvent.click(await screen.findByRole('option', { name: /주문/ }))
    expect((screen.getByLabelText(/테이블 물리명/) as HTMLInputElement).value).toBe('MBR_ORD')
    // 논리명만 원래 커밋값으로 되돌린다 — 물리명 draft 는 'MBR_ORD' 인 채로 남는다.
    await userEvent.clear(logical)
    await userEvent.type(logical, '회원')
    await userEvent.tab()
    await waitFor(() =>
      expect(useEditorStore.getState().model.tables['t2']!.physicalName).toBe('MBR_ORD'),
    )
    expect(useEditorStore.getState().model.tables['t2']!.logicalName).toBe('회원')
  })

  it('화살표를 눌러도 포커스가 입력란에 남는다', async () => {
    mockTrpcFetch({ 'model.mutate': () => ({ data: { seq: 2 } }) })
    setup()
    renderPair()
    const logical = screen.getByLabelText(/^논리명\*?$/) as HTMLInputElement
    logical.focus()
    await userEvent.click(screen.getByRole('button', { name: '물리명 채우기' }))
    expect(document.activeElement).toBe(logical)
  })

  // ⚠️ 라벨만 맞으면 버튼이 어느 칸에 있든 위 케이스가 전부 통과한다. 방향 혼동은 **배치** 문제라
  // 각 화살표가 자기 칸 안에 있는지를 따로 잠근다(누른 칸의 반대가 채워진다).
  it('화살표는 채우는 대상의 반대 칸에 놓인다', () => {
    setup()
    renderPair()
    const logical = screen.getByLabelText(/^논리명\*?$/)
    const physical = screen.getByLabelText(/테이블 물리명/)
    expect(
      logical.closest('.relative')!.querySelector('[aria-label="물리명 채우기"]'),
    ).not.toBeNull()
    expect(logical.closest('.relative')!.querySelector('[aria-label="논리명 채우기"]')).toBeNull()
    expect(
      physical.closest('.relative')!.querySelector('[aria-label="논리명 채우기"]'),
    ).not.toBeNull()
    expect(physical.closest('.relative')!.querySelector('[aria-label="물리명 채우기"]')).toBeNull()
  })
})

describe('NamePair 자동완성', () => {
  it('논리명 꼬리에 맞는 후보를 목록으로 낸다', async () => {
    loadModel()
    renderPair()
    const logical = screen.getByLabelText(/^논리명\*?$/) as HTMLInputElement
    await userEvent.clear(logical)
    await userEvent.type(logical, '회원_주')
    const list = await screen.findByRole('listbox')
    expect(list).toBeInTheDocument()
    expect(screen.getByRole('option', { name: /주문/ })).toBeInTheDocument()
  })

  it('사전 단어로 딱 떨어지면 목록이 없다', async () => {
    loadModel()
    renderPair()
    const logical = screen.getByLabelText(/^논리명\*?$/) as HTMLInputElement
    await userEvent.clear(logical)
    await userEvent.type(logical, '회원_주문')
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
  })

  it('클릭으로 확정하면 꼬리만 치환되고 커밋은 나가지 않는다', async () => {
    const calls: unknown[] = []
    mockTrpcFetch({
      'model.mutate': (input) => {
        calls.push(input)
        return { data: { seq: 2 } }
      },
    })
    loadModel()
    renderPair()
    const logical = screen.getByLabelText(/^논리명\*?$/) as HTMLInputElement
    await userEvent.clear(logical)
    await userEvent.type(logical, '회원_주')
    await userEvent.click(await screen.findByRole('option', { name: /주문/ }))
    expect(logical.value).toBe('회원_주문')
    expect(calls).toHaveLength(0) // 확정은 커밋이 아니다
    expect(useEditorStore.getState().model.tables['t2']!.logicalName).toBe('회원')
  })

  it('아래 화살표 + Enter 로 확정하고, 그 Enter 는 커밋으로 내려가지 않는다', async () => {
    const calls: unknown[] = []
    mockTrpcFetch({
      'model.mutate': (input) => {
        calls.push(input)
        return { data: { seq: 2 } }
      },
    })
    loadModel()
    renderPair()
    const logical = screen.getByLabelText(/^논리명\*?$/) as HTMLInputElement
    await userEvent.clear(logical)
    await userEvent.type(logical, '회원_주')
    await screen.findByRole('listbox')
    await userEvent.keyboard('{ArrowDown}{Enter}')
    expect(logical.value).toBe('회원_주문')
    expect(calls).toHaveLength(0)
  })

  // ⚠️ 옛 형태는 후반부에 listbox 단정이 아예 없었고, 게다가 '회원주문'은 사전 단어로 딱 떨어져
  // 후보가 0건이라 단정을 넣어도 통과하지 못했다. 용어를 실어 '회원주문'에서도 후보가 남게 한다
  // (core 의 「입력이 사전 단어로 딱 떨어져도 용어 후보는 나온다」와 같은 상황이다).
  it('Esc 로 닫고, 한 글자 더 치면 다시 열린다', async () => {
    loadModel(undefined, [{ id: 'tm1', logicalName: '회원주문번호', physicalName: 'MBR_ORD_NO' }])
    renderPair()
    const logical = screen.getByLabelText(/^논리명\*?$/) as HTMLInputElement
    await userEvent.clear(logical)
    await userEvent.type(logical, '회원_주')
    await screen.findByRole('listbox')
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    // 닫은 뒤 한 글자 더 치면 다시 열린다 — 이 단정이 테스트 이름이 약속한 것이다.
    await userEvent.type(logical, '문')
    expect(logical.value).toBe('회원_주문')
    expect(await screen.findByRole('listbox')).toBeInTheDocument()
  })

  it('목록을 닫는 Esc 는 상위로 전파되지 않는다', async () => {
    const onKeyDown = vi.fn()
    loadModel()
    // 상위 감시자를 끼운 래퍼로 다시 렌더한다(renderPair 와 같은 provider 를 쓴다).
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const trpcClient = createTRPCClient<AppRouter>({ links: [httpBatchLink({ url: '/trpc' })] })
    const table = useEditorStore.getState().model.tables['t2']!
    render(
      <QueryClientProvider client={queryClient}>
        <TRPCProvider trpcClient={trpcClient} queryClient={queryClient}>
          <UIProvider>
            {/* eslint-disable-next-line jsx-a11y/no-static-element-interactions */}
            <div onKeyDown={onKeyDown}>
              <NamePair
                projectId={PROJECT}
                logicalName={table.logicalName}
                physicalName={table.physicalName}
                idPrefix="tbl"
                physicalLabel="테이블 물리명"
                canEdit
                applyNames={(m, patch) => updateTable(m, 't2', patch)}
              />
            </div>
          </UIProvider>
        </TRPCProvider>
      </QueryClientProvider>,
    )
    const logical = screen.getByLabelText(/^논리명\*?$/) as HTMLInputElement
    await userEvent.clear(logical)
    await userEvent.type(logical, '회원_주')
    await screen.findByRole('listbox')
    onKeyDown.mockClear()
    await userEvent.keyboard('{Escape}')
    expect(onKeyDown).not.toHaveBeenCalled()
  })

  it('물리명에서는 약어를 제안한다', async () => {
    loadModel()
    renderPair()
    const physical = screen.getByLabelText(/테이블 물리명/) as HTMLInputElement
    await userEvent.clear(physical)
    await userEvent.type(physical, 'MBR_OR')
    expect(await screen.findByRole('option', { name: /ORD/ })).toBeInTheDocument()
  })

  // ⚠️ 커밋값이 '회원'(사전 단어로 딱 떨어짐)이면 권한과 무관하게 후보가 0건이라 아무것도 잠기지
  // 않는다. 꼬리 '주'가 남는 값을 써야 "권한 때문에 안 열린다"를 본다 — 대조군이 그것을 드러낸다.
  it('읽기 전용이면 목록이 열리지 않는다', async () => {
    loadModel({ logicalName: '회원_주', physicalName: 'MBR' })
    useEditorStore.setState({ canEdit: false })
    renderPair(false)
    const logical = screen.getByLabelText(/^논리명\*?$/) as HTMLInputElement
    await userEvent.click(logical)
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
  })

  it('편집 권한이 있으면 같은 값에서 목록이 열린다', async () => {
    loadModel({ logicalName: '회원_주', physicalName: 'MBR' })
    renderPair()
    await userEvent.click(screen.getByLabelText(/^논리명\*?$/))
    expect(await screen.findByRole('listbox')).toBeInTheDocument()
  })
})

describe('NamePair 미등록 칩', () => {
  it('커밋된 논리명의 미등록 단어를 칩으로 낸다', () => {
    loadModel({ logicalName: '회원쿠폰', physicalName: 'MBR' })
    renderPair()
    expect(screen.getByRole('button', { name: '쿠폰 등록' })).toBeInTheDocument()
  })

  it('타이핑 중에는 칩이 바뀌지 않는다(커밋된 값 기준)', async () => {
    loadModel({ logicalName: '회원', physicalName: 'MBR' })
    renderPair()
    const logical = screen.getByLabelText(/^논리명\*?$/) as HTMLInputElement
    await userEvent.type(logical, '쿠')
    expect(screen.queryByRole('button', { name: '쿠 등록' })).not.toBeInTheDocument()
  })

  it('칩을 누르면 약어 입력이 펼쳐지고 등록하면 단어가 생긴다', async () => {
    mockTrpcFetch({ 'model.mutate': () => ({ data: { seq: 2 } }) })
    loadModel({ logicalName: '회원쿠폰', physicalName: 'MBR_XXX' })
    renderPair()
    await userEvent.click(screen.getByRole('button', { name: '쿠폰 등록' }))
    await userEvent.type(screen.getByLabelText('쿠폰 약어'), 'CPN')
    await userEvent.click(screen.getByRole('button', { name: '단어 등록' }))
    await waitFor(() => {
      const added = Object.values(useEditorStore.getState().model.words).find(
        (w) => w.logicalName === '쿠폰',
      )
      expect(added?.abbreviation).toBe('CPN')
    })
  })

  it('물리명 칩은 논리명을 받아 역방향으로 등록한다', async () => {
    mockTrpcFetch({ 'model.mutate': () => ({ data: { seq: 2 } }) })
    loadModel({ logicalName: '회원', physicalName: 'MBR_CPN' })
    renderPair()
    await userEvent.click(screen.getByRole('button', { name: 'CPN 등록' }))
    await userEvent.type(screen.getByLabelText('CPN 논리명'), '쿠폰')
    await userEvent.click(screen.getByRole('button', { name: '단어 등록' }))
    await waitFor(() => {
      const added = Object.values(useEditorStore.getState().model.words).find(
        (w) => w.abbreviation === 'CPN',
      )
      expect(added?.logicalName).toBe('쿠폰')
    })
  })

  // ⚠️ duplicate 는 **물리명 칩 방향에서만** 도달한다. 논리명 칩은 정의상 사전에 없는 구간이라
  // 그쪽으로는 중복이 생길 수 없다 — 물리명 칩 'CPN' 에 이미 있는 논리명 '회원' 을 넣는 것이
  // 실제로 일어나는 형태다.
  it('물리명 칩에 이미 있는 논리명을 넣으면 등록이 막히고 사유가 보인다', async () => {
    loadModel({ logicalName: '회원', physicalName: 'MBR_CPN' })
    renderPair()
    await userEvent.click(screen.getByRole('button', { name: 'CPN 등록' }))
    const input = screen.getByLabelText('CPN 논리명')
    await userEvent.type(input, '주문') // 사전에 있다(w2)
    expect(screen.getByRole('button', { name: '단어 등록' })).toBeDisabled()
    expect(screen.getByText(/이미 있는 이름/)).toBeInTheDocument()
    await userEvent.clear(input)
    await userEvent.type(input, '쿠폰') // 사전에 없다
    expect(screen.getByRole('button', { name: '단어 등록' })).toBeEnabled()
  })

  it('사전이 채워져 칩이 사라지면 펼친 폼도 닫힌다', async () => {
    loadModel({ logicalName: '회원쿠폰', physicalName: 'MBR' })
    renderPair()
    await userEvent.click(screen.getByRole('button', { name: '쿠폰 등록' }))
    expect(screen.getByLabelText('쿠폰 약어')).toBeInTheDocument()
    const m = useEditorStore.getState().model
    useEditorStore.getState().setLoaded(
      createWord(m, {
        id: 'w9',
        logicalName: '쿠폰',
        abbreviation: 'CPN',
        englishName: null,
        description: null,
        origin: null,
      }),
      2,
      PROJECT,
    )
    grantEditPermission()
    await waitFor(() => expect(screen.queryByLabelText('쿠폰 약어')).not.toBeInTheDocument())
  })

  it('약어가 겹치면 막지 않고 경고만 보여 준다', async () => {
    loadModel({ logicalName: '회원쿠폰', physicalName: 'MBR' })
    renderPair()
    await userEvent.click(screen.getByRole('button', { name: '쿠폰 등록' }))
    await userEvent.type(screen.getByLabelText('쿠폰 약어'), 'MBR') // w1과 겹친다
    expect(screen.getByRole('button', { name: '단어 등록' })).toBeEnabled()
    expect(screen.getByText(/이미 사용 중인 약어/)).toBeInTheDocument()
  })

  it('등록하면 반대편이 비어 있을 때만 함께 채운다', async () => {
    mockTrpcFetch({ 'model.mutate': () => ({ data: { seq: 2 } }) })
    loadModel({ logicalName: '회원쿠폰', physicalName: '' })
    renderPair()
    await userEvent.click(screen.getByRole('button', { name: '쿠폰 등록' }))
    await userEvent.type(screen.getByLabelText('쿠폰 약어'), 'CPN')
    await userEvent.click(screen.getByRole('button', { name: '단어 등록' }))
    await waitFor(() =>
      expect(useEditorStore.getState().model.tables['t2']!.physicalName).toBe('MBR_CPN'),
    )
  })

  it('반대편이 이미 차 있으면 등록이 그것을 덮지 않는다', async () => {
    mockTrpcFetch({ 'model.mutate': () => ({ data: { seq: 2 } }) })
    loadModel({ logicalName: '회원쿠폰', physicalName: '기존물리명' })
    renderPair()
    await userEvent.click(screen.getByRole('button', { name: '쿠폰 등록' }))
    await userEvent.type(screen.getByLabelText('쿠폰 약어'), 'CPN')
    await userEvent.click(screen.getByRole('button', { name: '단어 등록' }))
    await waitFor(() =>
      expect(
        Object.values(useEditorStore.getState().model.words).some((w) => w.logicalName === '쿠폰'),
      ).toBe(true),
    )
    expect(useEditorStore.getState().model.tables['t2']!.physicalName).toBe('기존물리명')
  })

  it('읽기 전용이면 칩이 없다', () => {
    loadModel({ logicalName: '회원쿠폰', physicalName: 'MBR' })
    useEditorStore.setState({ canEdit: false })
    renderPair(false)
    expect(screen.queryByRole('button', { name: '쿠폰 등록' })).not.toBeInTheDocument()
  })
})

describe('NamePair 원격 변경 동기화', () => {
  // ⚠️ M4. 한쪽 prop 만 바뀌어도 draft 객체를 통째로 덮으면 반대쪽의 커밋되지 않은 타이핑이 날아간다.
  it('반대편이 원격으로 바뀌어도 내가 치던 값은 남는다', async () => {
    loadModel()
    renderLivePair()
    const logical = screen.getByLabelText(/^논리명\*?$/) as HTMLInputElement
    await userEvent.clear(logical)
    await userEvent.type(logical, '회원주문번호') // 커밋하지 않는다
    const m = useEditorStore.getState().model
    useEditorStore.setState({ model: updateTable(m, 't2', { physicalName: 'CHANGED_BY_PEER' }) })
    await waitFor(() =>
      expect((screen.getByLabelText(/테이블 물리명/) as HTMLInputElement).value).toBe(
        'CHANGED_BY_PEER',
      ),
    )
    expect(logical.value).toBe('회원주문번호') // 내가 치던 값은 그대로다
  })

  // 치던 중이거나 커밋한 뒤의 갈래는 draft-inputs.test.tsx 가 잠근다.
  it('치는 중이 아닌 필드가 원격으로 바뀌면 그 값으로 맞춰진다', async () => {
    loadModel()
    renderLivePair()
    const logical = screen.getByLabelText(/^논리명\*?$/) as HTMLInputElement
    const m = useEditorStore.getState().model
    useEditorStore.setState({ model: updateTable(m, 't2', { logicalName: '남이바꾼값' }) })
    await waitFor(() => expect(logical.value).toBe('남이바꾼값'))
  })
})

describe('NamePair 접근성·목록 상태', () => {
  // ⚠️ n14. 읽기 전용에서 열 수 없는 combobox 로 노출되면 스크린리더가 "펼칠 수 있다"고 읽는다.
  it('읽기 전용이면 combobox 로 노출되지 않는다', () => {
    loadModel({ logicalName: '회원_주', physicalName: 'MBR' })
    useEditorStore.setState({ canEdit: false })
    renderPair(false)
    const logical = screen.getByLabelText(/^논리명\*?$/)
    expect(logical).not.toHaveAttribute('role', 'combobox')
    expect(logical).not.toHaveAttribute('aria-expanded')
  })

  it('편집 가능하면 combobox 로 노출된다', () => {
    loadModel({ logicalName: '회원_주', physicalName: 'MBR' })
    renderPair()
    expect(screen.getByLabelText(/^논리명\*?$/)).toHaveAttribute('role', 'combobox')
  })

  // ⚠️ m5 의 부수 효과. 용어만 나오는 구간에서는 query 가 '' 로 고정되므로, 활성 인덱스를 query 로만
  // 리셋하면 항목 수가 줄어들 때 인덱스가 범위를 벗어나 Enter 가 아무 일도 하지 않는다.
  it('후보 집합이 줄어들면 활성 인덱스가 범위 안으로 리셋된다', async () => {
    loadModel({ logicalName: '', physicalName: 'X' }, [
      { id: 'tm1', logicalName: '회원주문번호', physicalName: 'MBR_ORD_NO' },
      { id: 'tm2', logicalName: '회원주문', physicalName: 'MBR_ORD' },
    ])
    renderPair()
    const logical = screen.getByLabelText(/^논리명\*?$/) as HTMLInputElement
    await userEvent.type(logical, '회원') // query '' · 용어 후보 2건
    await screen.findByRole('listbox')
    await userEvent.keyboard('{ArrowDown}') // 활성 인덱스 1
    // 입력은 그대로 둔 채 사전만 바꾼다 — query 는 '' 로 고정이고 항목만 1건으로 줄어든다.
    // (타이핑으로 줄이면 도중에 query 가 '주' 로 바뀌어 우연히 리셋되므로 아무것도 잠기지 않는다.)
    useEditorStore.setState({ model: removeTerm(useEditorStore.getState().model, 'tm2') })
    await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(1))
    await userEvent.keyboard('{Enter}')
    expect(logical.value).toBe('회원_주문_번호') // 리셋되지 않으면 items[1] 이 없어 아무 일도 없다
  })
})

/**
 * ⚠️ 버튼 4개의 `preventFocusOnPress` 는 **뮤테이션 수와 무관하다** — 지워도 839건이 전부
 * 통과했다(실측). 실제 효용은 **포커스 유지** 하나뿐이므로 그것을 직접 본다.
 * `fillOther` 가 draft 를 읽는 것은 별개로 「방금 친 값」·「뮤테이션 한 건」이 잠근다.
 */
describe('NamePair 포커스 유지', () => {
  it('화살표를 눌러도 포커스가 입력란에 남는다(논리명 칸)', async () => {
    mockTrpcFetch({ 'model.mutate': () => ({ data: { seq: 2 } }) })
    loadModel()
    renderPair()
    const logical = screen.getByLabelText(/^논리명\*?$/) as HTMLInputElement
    await userEvent.clear(logical)
    await userEvent.type(logical, '회원주문번호')
    await userEvent.click(screen.getByRole('button', { name: '물리명 채우기' }))
    expect(logical).toHaveFocus()
  })

  it('미등록 칩을 눌러도 포커스가 이름 입력란에 남는다', async () => {
    loadModel({ logicalName: '회원쿠폰', physicalName: '' })
    renderPair()
    const logical = screen.getByLabelText(/^논리명\*?$/) as HTMLInputElement
    await userEvent.click(logical)
    await userEvent.click(screen.getByRole('button', { name: '쿠폰 등록' }))
    expect(screen.getByLabelText('쿠폰 약어')).toBeInTheDocument() // 폼은 펼쳐진다
    expect(logical).toHaveFocus()
  })

  it('「단어 등록」을 눌러도 포커스가 이름 입력란에 남는다', async () => {
    mockTrpcFetch({ 'model.mutate': () => ({ data: { seq: 2 } }) })
    loadModel({ logicalName: '회원쿠폰', physicalName: '' })
    renderPair()
    const logical = screen.getByLabelText(/^논리명\*?$/) as HTMLInputElement
    await userEvent.click(logical)
    await userEvent.click(screen.getByRole('button', { name: '쿠폰 등록' }))
    // fireEvent 로 값을 넣어 포커스를 옮기지 않는다 — 「단어 등록」의 preventDefault 만 시험한다.
    fireEvent.change(screen.getByLabelText('쿠폰 약어'), { target: { value: 'CPN' } })
    await userEvent.click(screen.getByRole('button', { name: '단어 등록' }))
    expect(logical).toHaveFocus()
  })
})

describe('NamePair — 떠나는 순간 화면이 바뀔 때', () => {
  it('칸을 떠나자마자 다른 테이블이 골라져 사라져도 친 글을 저장한다', async () => {
    loadModel()
    mockTrpcFetch({ 'model.mutate': () => ({ data: { seq: 2 } }) })
    renderLivePair()
    const input = screen.getByTestId('tbl-logical')
    fireEvent.focus(input)
    fireEvent.change(input, { target: { value: '방금 친 이름' } })
    fireEvent.blur(input)
    cleanup() // 미룬 저장이 돌기 전에 사라진다
    await waitFor(() =>
      expect(useEditorStore.getState().model.tables['t2']!.logicalName).toBe('방금 친 이름'),
    )
  })
})
