import { afterEach, describe, expect, it, vi, onTestFinished } from 'vitest'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createTRPCClient, httpBatchLink } from '@trpc/client'
import { UIProvider } from '@develma/ui'
import { TRPCProvider } from '@/lib/trpc'
import type { AppRouter } from '@erdd/server/src/router.js'
import { buildSampleModel } from '@erdd/core/src/testing/fixtures.js'
import { DEFAULT_NAMING_RULES, createEmptyModel } from '@erdd/core'
import { useEditorStore } from './store.js'
import {
  buildUsageIndex,
  createWord,
  createTerm,
  termUsage,
  unregisteredAbbreviations,
  unregisteredWords,
  wordUsage,
} from './dict-edits.js'
import { updateTable } from './model-edits.js'
import { DictPanel } from './dict-panel.js'
import { EditButton } from '@/components/icon-buttons'
import { mockTrpcFetch } from '@/testing/trpc-mock'
import { grantEditPermission } from '@/testing/editor-store'

// 사용 수가 색인에서 오는지, 무거운 계산이 필요할 때만 도는지 잠그려고 스파이를 단다. 동작은 실제 구현 그대로다.
vi.mock('./dict-edits.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./dict-edits.js')>()
  return {
    ...actual,
    wordUsage: vi.fn(actual.wordUsage),
    termUsage: vi.fn(actual.termUsage),
    buildUsageIndex: vi.fn(actual.buildUsageIndex),
    unregisteredWords: vi.fn(actual.unregisteredWords),
    unregisteredAbbreviations: vi.fn(actual.unregisteredAbbreviations),
  }
})

// 줄이 다시 그려지면 그 안의 편집 단추도 다시 그려진다. 횟수를 세려고 스파이를 단다.
vi.mock('@/components/icon-buttons', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/components/icon-buttons')>()
  return { ...actual, EditButton: vi.fn(actual.EditButton) }
})

const PROJECT_ID = '018f6b0e-0000-7000-8000-0000000000bb'

function renderPanel(open = true) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const trpcClient = createTRPCClient<AppRouter>({ links: [httpBatchLink({ url: '/trpc' })] })
  const w = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <TRPCProvider trpcClient={trpcClient} queryClient={queryClient}>
        <UIProvider>{children}</UIProvider>
      </TRPCProvider>
    </QueryClientProvider>
  )
  render(<DictPanel projectId={PROJECT_ID} open={open} onOpenChange={() => {}} />, { wrapper: w })
}

/** 열림을 바꿔 가며 다시 그릴 때 — 쿼리 클라이언트를 그대로 둔다. */
function renderPanelWithRerender(open: boolean) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const trpcClient = createTRPCClient<AppRouter>({ links: [httpBatchLink({ url: '/trpc' })] })
  const w = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <TRPCProvider trpcClient={trpcClient} queryClient={queryClient}>
        <UIProvider>{children}</UIProvider>
      </TRPCProvider>
    </QueryClientProvider>
  )
  const panel = (o: boolean) => (
    <DictPanel projectId={PROJECT_ID} open={o} onOpenChange={() => {}} />
  )
  const result = render(panel(open), { wrapper: w })
  return { rerender: (o: boolean) => result.rerender(panel(o)) }
}

function loadModelWithDict(grant = true) {
  // buildSampleModel의 t2 테이블 논리명은 "회원", c2/c3/c4 컬럼 논리명은 "회원번호"/"회원명"/"등급코드".
  let m = buildSampleModel()
  m = createWord(m, {
    id: 'w1',
    logicalName: '회원',
    abbreviation: 'MBR',
    englishName: null,
    description: null,
    origin: null,
  })
  m = createTerm(m, {
    id: 'term1',
    logicalName: '등급코드',
    physicalName: 'GRD_CD',
    domainId: null,
    description: null,
    origin: null,
  })
  useEditorStore.getState().setLoaded(m, 1, PROJECT_ID)
  if (grant) grantEditPermission()
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  useEditorStore.getState().reset()
})

describe('DictPanel', () => {
  it('찾는 글자를 쳐도 그대로 남는 줄은 다시 그리지 않는다', async () => {
    let m = createEmptyModel()
    for (let i = 0; i < 20; i++)
      m = createWord(m, {
        id: `w${i}`,
        logicalName: `단어${i}`,
        abbreviation: `WD${i}`,
        englishName: null,
        description: null,
        origin: null,
      })
    useEditorStore.getState().setLoaded(m, 1, PROJECT_ID)
    grantEditPermission()
    renderPanel()
    vi.mocked(EditButton).mockClear()
    await userEvent.type(screen.getByLabelText('단어 검색'), 'WD')
    expect(screen.getAllByRole('button', { name: /편집$/ })).toHaveLength(20)
    expect(EditButton).not.toHaveBeenCalled()
  })

  it('단어 탭: 목록과 사용처 개수를 보여준다', async () => {
    loadModelWithDict()
    renderPanel()
    expect(screen.getByText('회원')).toBeInTheDocument()
    expect(screen.getByText('MBR')).toBeInTheDocument()
    expect(screen.getByText(/사용처 \d+개/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '단어 추가' })).toBeInTheDocument()
  })

  it('용어 탭으로 전환하면 용어 목록을 보여준다', async () => {
    loadModelWithDict()
    renderPanel()
    await userEvent.click(screen.getByRole('radio', { name: /^용어/ }))
    expect(screen.getByText('등급코드')).toBeInTheDocument()
    expect(screen.getByText('GRD_CD')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '용어 추가' })).toBeInTheDocument()
  })

  it('미등록 단어 탭은 사전에 없는 단어 후보를 보여준다', async () => {
    loadModelWithDict()
    renderPanel()
    await userEvent.click(screen.getByRole('radio', { name: /^미등록 항목/ }))
    // c1 "등급코드"(용어로 정확히 매치되지 않는 t1측 컬럼), c3 "회원명" 등에서 미분해 조각이 남는다.
    expect(screen.getByText('명')).toBeInTheDocument()
  })

  it('삭제는 가드 없이 즉시 반영된다(사용 중이어도 버튼이 활성 상태)', async () => {
    loadModelWithDict()
    renderPanel()
    expect(screen.getByRole('button', { name: '회원 삭제' })).toBeEnabled()
  })

  it('가져오기 탭에 양식 다운로드와 파일 선택이 있다', async () => {
    loadModelWithDict()
    renderPanel()
    await userEvent.click(screen.getByRole('radio', { name: '가져오기' }))
    expect(screen.getByRole('button', { name: /양식 다운로드/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Excel 파일 선택' })).toBeInTheDocument()
  })

  it('단어 편집 폼에 영문명 입력란이 있다', async () => {
    loadModelWithDict()
    renderPanel()
    await userEvent.click(screen.getByRole('button', { name: '단어 추가' }))
    expect(screen.getByLabelText('영문명')).toBeInTheDocument()
  })

  it('편집 권한이 없으면 사전을 열람만 할 수 있다', async () => {
    loadModelWithDict(false)
    // grantEditPermission을 부르지 않는다 — Viewer 상태.
    renderPanel()

    // 목록은 그대로 보인다.
    expect(screen.getByText('단어·용어 사전')).toBeInTheDocument()
    expect(screen.getByText('회원')).toBeInTheDocument()
    // 단어 탭의 편집 액션은 없다.
    expect(screen.queryByRole('button', { name: '단어 추가' })).toBeNull()
    expect(screen.queryByRole('button', { name: '회원 편집' })).toBeNull()
    expect(screen.queryByRole('button', { name: '회원 삭제' })).toBeNull()

    // 용어 탭도 마찬가지다.
    await userEvent.click(screen.getByRole('radio', { name: /^용어/ }))
    expect(screen.getByText('등급코드')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '용어 추가' })).toBeNull()
    expect(screen.queryByRole('button', { name: '등급코드 편집' })).toBeNull()
    expect(screen.queryByRole('button', { name: '등급코드 삭제' })).toBeNull()

    // 미등록 항목 탭은 후보는 보이되 등록 입력·버튼은 없다.
    await userEvent.click(screen.getByRole('radio', { name: /^미등록 항목/ }))
    expect(screen.getByText('명')).toBeInTheDocument()
    expect(screen.queryByLabelText('명 약어')).toBeNull()
    expect(screen.queryByRole('button', { name: '일괄 등록' })).toBeNull()

    // 가져오기 탭은 양식 다운로드만 남고 업로드는 숨는다.
    await userEvent.click(screen.getByRole('radio', { name: '가져오기' }))
    expect(screen.getByRole('button', { name: /양식 다운로드/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Excel 파일 선택' })).toBeNull()
  })
  it('사용 수는 모델을 한 번 훑은 색인에서 읽는다 — 행마다 wordUsage·termUsage 를 부르지 않는다', async () => {
    loadModelWithDict()
    vi.mocked(wordUsage).mockClear()
    vi.mocked(termUsage).mockClear()
    renderPanel()
    expect(screen.getByText(/사용처 \d+개/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('radio', { name: /^용어/ }))
    expect(screen.getByText('GRD_CD')).toBeInTheDocument()
    expect(wordUsage).not.toHaveBeenCalled()
    expect(termUsage).not.toHaveBeenCalled()
  })

  it('단어는 50건씩 나뉘고 약어로도 찾으며, 탭 제목에 건수가 붙는다', async () => {
    let m = createEmptyModel()
    for (let i = 0; i < 60; i++) {
      const n = String(i).padStart(2, '0')
      m = createWord(m, {
        id: `w${i}`,
        logicalName: `단어${n}`,
        abbreviation: `AB${n}`,
        englishName: null,
        description: null,
        origin: null,
      })
    }
    useEditorStore.getState().setLoaded(m, 1, PROJECT_ID)
    grantEditPermission()
    renderPanel()
    expect(screen.getByRole('radio', { name: '단어 (60)' })).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByText('단어49')).toBeInTheDocument()
    expect(screen.queryByText('단어50')).toBeNull()
    const list = screen.getByText('단어49').closest('ul')!.parentElement! // 스크롤하는 것은 목록을 감싼 상자다
    list.scrollTop = 400 // 끝까지 내려 「다음」을 누른다
    await userEvent.click(screen.getByRole('button', { name: '다음' }))
    expect(screen.getByText('단어50')).toBeInTheDocument()
    expect(list.scrollTop).toBe(0)
    await userEvent.type(screen.getByRole('searchbox', { name: '단어 검색' }), 'ab05')
    expect(screen.getByText('단어05')).toBeInTheDocument()
    expect(screen.getByText('AB05')).toBeInTheDocument()
    expect(screen.queryByText('단어06')).toBeNull()
  })
  it('단어는 영문명으로, 용어는 물리명으로도 찾는다', async () => {
    let m = createEmptyModel()
    m = createWord(m, {
      id: 'w1',
      logicalName: '회원',
      abbreviation: 'MBR',
      englishName: 'Member',
      description: null,
      origin: null,
    })
    m = createWord(m, {
      id: 'w2',
      logicalName: '주문',
      abbreviation: 'ORD',
      englishName: 'Order',
      description: null,
      origin: null,
    })
    m = createTerm(m, {
      id: 't1',
      logicalName: '회원번호',
      physicalName: 'MBR_NO',
      domainId: null,
      description: null,
      origin: null,
    })
    m = createTerm(m, {
      id: 't2',
      logicalName: '주문일자',
      physicalName: 'ORD_DT',
      domainId: null,
      description: null,
      origin: null,
    })
    useEditorStore.getState().setLoaded(m, 1, PROJECT_ID)
    grantEditPermission()
    renderPanel()
    await userEvent.type(screen.getByRole('searchbox', { name: '단어 검색' }), 'membe')
    expect(screen.getByText('회원')).toBeInTheDocument()
    expect(screen.queryByText('주문')).toBeNull()
    await userEvent.click(screen.getByRole('radio', { name: /^용어/ }))
    await userEvent.type(screen.getByRole('searchbox', { name: '용어 검색' }), 'ord_d')
    expect(screen.getByText('주문일자')).toBeInTheDocument()
    expect(screen.queryByText('회원번호')).toBeNull()
  })

  it('용어 목록도 쪽을 넘기면 맨 위부터 보인다', async () => {
    let m = createEmptyModel()
    for (let i = 0; i < 60; i++) {
      const n = String(i).padStart(2, '0')
      m = createTerm(m, {
        id: `t${i}`,
        logicalName: `용어${n}`,
        physicalName: `TRM_${n}`,
        domainId: null,
        description: null,
        origin: null,
      })
    }
    useEditorStore.getState().setLoaded(m, 1, PROJECT_ID)
    grantEditPermission()
    renderPanel()
    await userEvent.click(screen.getByRole('radio', { name: '용어 (60)' }))
    const list = screen.getByText('용어49').closest('ul')!.parentElement! // 스크롤하는 것은 목록을 감싼 상자다
    list.scrollTop = 400
    await userEvent.click(screen.getByRole('button', { name: '다음' }))
    expect(screen.getByText('용어50')).toBeInTheDocument()
    expect(list.scrollTop).toBe(0)
  })

  it('닫혀 있으면 모델이 바뀌어도 미등록·사용처 계산을 돌리지 않는다 — 패널은 늘 마운트돼 있다', async () => {
    loadModelWithDict()
    vi.mocked(unregisteredWords).mockClear()
    vi.mocked(unregisteredAbbreviations).mockClear()
    vi.mocked(buildUsageIndex).mockClear()
    renderPanel(false)
    act(() => {
      const m = useEditorStore.getState().model
      useEditorStore.getState().setLoaded(
        createWord(m, {
          id: 'w9',
          logicalName: '번호',
          abbreviation: 'NO',
          englishName: null,
          description: null,
          origin: null,
        }),
        2,
        PROJECT_ID,
      )
    })
    expect(useEditorStore.getState().model.words.w9).toBeDefined()
    expect(unregisteredWords).not.toHaveBeenCalled()
    expect(unregisteredAbbreviations).not.toHaveBeenCalled()
    expect(buildUsageIndex).not.toHaveBeenCalled()
  })

  it('닫히는 애니메이션 동안 미등록 건수·사용처를 그대로 보이고, 닫힌 동안 모델이 바뀌어도 다시 계산하지 않는다', async () => {
    // jsdom 에는 `getAnimations` 가 없어 react-aria 가 닫자마자 내용을 걷는다. 끝나지 않는 애니메이션을 돌려줘
    // 내용이 남아 있는 동안(브라우저의 페이드아웃)의 화면을 본다.
    const proto = Element.prototype as { getAnimations?: () => unknown[] }
    proto.getAnimations = () => [{ playState: 'running', finished: new Promise(() => {}) }]
    vi.stubGlobal('CSSTransition', class {})
    onTestFinished(() => {
      delete proto.getAnimations
    })
    loadModelWithDict()
    const { rerender } = renderPanelWithRerender(true)
    const unregisteredTab = screen.getByRole('radio', { name: /^미등록 항목 \(\d+\)$/ })
    const unregisteredTitle = unregisteredTab.textContent
    expect(screen.getByText(/사용처 \d+개/)).toBeInTheDocument()
    vi.mocked(unregisteredWords).mockClear()
    vi.mocked(unregisteredAbbreviations).mockClear()
    vi.mocked(buildUsageIndex).mockClear()

    rerender(false)
    act(() => {
      const m = useEditorStore.getState().model
      useEditorStore.getState().setLoaded(
        createWord(m, {
          id: 'w9',
          logicalName: '번호',
          abbreviation: 'NO',
          englishName: null,
          description: null,
          origin: null,
        }),
        2,
        PROJECT_ID,
      )
    })
    expect(screen.getByRole('dialog', { hidden: true })).toBeInTheDocument()
    expect(
      screen.getByRole('radio', { name: unregisteredTitle!, hidden: true }),
    ).toBeInTheDocument()
    expect(screen.getByText(/사용처 \d+개/)).toBeInTheDocument()
    expect(unregisteredWords).not.toHaveBeenCalled()
    expect(unregisteredAbbreviations).not.toHaveBeenCalled()
    expect(buildUsageIndex).not.toHaveBeenCalled()
  })

  it('닫힌 동안 모델이 바뀌었으면 다시 열 때 최신 모델로 미등록 건수와 사용처를 다시 계산한다', async () => {
    loadModelWithDict()
    const { rerender } = renderPanelWithRerender(true)
    const before = Number(
      /\((\d+)\)/.exec(screen.getByRole('radio', { name: /^미등록 항목/ }).textContent!)![1],
    )
    expect(screen.queryByText('NO')).toBeNull()
    rerender(false)
    act(() => {
      // 픽스처의 「회원번호」(MBR_NO) 컬럼이 쓰는 미등록 단어 「번호」/약어 「NO」를 등록한다 — 두 방향에서
      // 하나씩, 미등록이 둘 줄고 새 단어에 사용처가 생긴다.
      const m = useEditorStore.getState().model
      useEditorStore.getState().setLoaded(
        createWord(m, {
          id: 'w9',
          logicalName: '번호',
          abbreviation: 'NO',
          englishName: null,
          description: null,
          origin: null,
        }),
        2,
        PROJECT_ID,
      )
    })
    rerender(true)
    expect(before).toBeGreaterThan(2)
    expect(screen.getByRole('radio', { name: /^미등록 항목/ })).toHaveTextContent(
      `미등록 항목 (${before - 2})`,
    )
    const row = screen.getByText('NO').closest('li')!
    expect(row).toHaveTextContent(/사용처 [1-9]\d*개/)
  })

  it('단어↔용어 탭을 오가도 사용처 색인을 다시 만들지 않는다', async () => {
    loadModelWithDict()
    vi.mocked(buildUsageIndex).mockClear()
    renderPanel()
    expect(buildUsageIndex).toHaveBeenCalledTimes(1)
    await userEvent.click(screen.getByRole('radio', { name: /^용어/ }))
    expect(screen.getByText('GRD_CD')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('radio', { name: /^단어/ }))
    expect(screen.getByText('MBR')).toBeInTheDocument()
    expect(buildUsageIndex).toHaveBeenCalledTimes(1)
  })
})

/**
 * loadModelWithDict의 term1은 '등급코드'/GRD_CD이고, 픽스처의 c1·c4가 논리명 '등급코드' ·
 * 물리명 'GRD_CD'로 이미 용어와 일치한다. 물리명을 바꾸면 두 컬럼이 전파 대상이 된다.
 * (논리명 '등급코드'인 테이블은 없으므로 대상은 컬럼 2개다.)
 */
async function openTermEdit() {
  await userEvent.click(screen.getByRole('radio', { name: /^용어/ }))
  await userEvent.click(screen.getByRole('button', { name: '등급코드 편집' }))
}

async function typePhysicalName(value: string) {
  // FieldLabel의 필수 표기(별표+sr-only "(필수)")가 붙어 정확일치 조회가 깨진다 — 정규식으로 조회한다.
  const physical = screen.getByLabelText(/^물리명/)
  await userEvent.clear(physical)
  await userEvent.type(physical, value)
}

describe('DictPanel 용어 전파', () => {
  it('사용처가 있고 바뀐 값이 있으면 확인 단계를 보여준다', async () => {
    loadModelWithDict()
    renderPanel()
    await openTermEdit()
    await typePhysicalName('GRADE_CD')
    await userEvent.click(screen.getByRole('button', { name: '저장' }))

    expect(await screen.findByText(/사용처 \d+곳도 변경할까요/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /사용처 2곳도 변경/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '용어만 변경' })).toBeInTheDocument()
    // 무엇이 바뀌는지 대상별로 보여준다
    expect(screen.getAllByText(/GRD_CD → GRADE_CD/)).toHaveLength(2)
  })

  it('전파 대상 수를 천 단위로 보인다', async () => {
    loadModelWithDict()
    const m = useEditorStore.getState().model
    const base = Object.values(m.columns).find((c) => c.logicalName === '등급코드')!
    const columns = { ...m.columns }
    for (let i = 0; i < 1000; i++) columns[`cx${i}`] = { ...base, id: `cx${i}` }
    useEditorStore.getState().setLoaded({ ...m, columns }, 2, PROJECT_ID)
    renderPanel()
    await openTermEdit()
    await typePhysicalName('GRADE_CD')
    await userEvent.click(screen.getByRole('button', { name: '저장' }))
    expect(await screen.findByText(/용어의 사용처 1,002곳도 변경할까요/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '사용처 1,002곳도 변경' })).toBeInTheDocument()
  })

  it('확인 목록의 도메인은 UUID가 아니라 이름으로 보여준다', async () => {
    // loadModelWithDict의 term1은 '등급코드'(도메인 없음), c1·c4가 그 용어를 쓴다.
    loadModelWithDict()
    const m = useEditorStore.getState().model
    const withDomains = {
      ...m,
      domains: {
        dom1: {
          id: 'dom1',
          name: '코드값',
          category: null,
          logicalType: 'CHAR(2)',
          dialectTypes: { postgresql: null, mysql: null, oracle: null, mssql: null },
          defaultValue: null,
          allowedValues: [],
          description: null,
          origin: null,
        },
      },
    }
    useEditorStore.getState().setLoaded(withDomains, 1, PROJECT_ID)

    renderPanel()
    await openTermEdit()
    // 용어에 도메인을 지정하면 사용처 컬럼(도메인 없음 → dom1)이 전파 대상이 된다.
    // 선택 항목에는 아무 표기도 붙지 않는다 — 별표도 「(선택)」도 없이 정확히 "도메인"이다.
    await userEvent.selectOptions(screen.getByLabelText('도메인'), 'dom1')
    await userEvent.click(screen.getByRole('button', { name: '저장' }))

    expect(await screen.findByText(/사용처 \d+곳도 변경할까요/)).toBeInTheDocument()
    // 이름으로 보여야 한다 — UUID가 새어나오면 실패
    expect(screen.getAllByText(/없음 → 코드값/).length).toBeGreaterThan(0)
    expect(screen.queryByText(/dom1/)).not.toBeInTheDocument()
  })

  it('바뀐 값이 없으면 확인 없이 저장된다', async () => {
    loadModelWithDict()
    mockTrpcFetch({ 'model.mutate': () => ({ data: { seq: 2 } }) })
    renderPanel()
    await openTermEdit()
    await userEvent.type(screen.getByLabelText('설명'), '설명만 수정')
    await userEvent.click(screen.getByRole('button', { name: '저장' }))

    expect(screen.queryByText(/사용처 \d+곳도 변경할까요/)).not.toBeInTheDocument()
    // 확인 없이 '저장까지' 됐는지 확인 — 다이얼로그 부재만 보면 onSave가 즉시 리턴해도 통과한다.
    await waitFor(() =>
      expect(useEditorStore.getState().model.terms.term1!.description).toBe('설명만 수정'),
    )
  })

  it('「용어만 변경」 을 고르면 용어만 바뀌고 사용처는 그대로다', async () => {
    loadModelWithDict()
    // 스토어는 seq 1로 로드된다. 낙관적 갱신이 롤백되지 않으려면 mutation이 성공해야 하고,
    // 반환 seq는 정확히 seqBefore+1(=2)이어야 한다 — 다른 값이면 use-model의 resync 경로가
    // 발동해 model.get을 부르고 낙관적 상태를 덮어쓴다.
    const fetchMock = mockTrpcFetch({ 'model.mutate': () => ({ data: { seq: 2 } }) })
    renderPanel()
    await openTermEdit()
    await typePhysicalName('GRADE_CD')
    await userEvent.click(screen.getByRole('button', { name: '저장' }))
    await userEvent.click(await screen.findByRole('button', { name: '용어만 변경' }))

    await waitFor(() =>
      expect(useEditorStore.getState().model.terms.term1!.physicalName).toBe('GRADE_CD'),
    )
    const m = useEditorStore.getState().model
    expect(m.columns.c1!.physicalName).toBe('GRD_CD') // 사용처는 그대로
    expect(m.columns.c4!.physicalName).toBe('GRD_CD')
    expect(fetchMock).toHaveBeenCalledTimes(1) // 유지도 Revision 1건이다
  })

  it('반영을 고르면 용어와 사용처가 한 번의 mutation으로 함께 바뀐다', async () => {
    loadModelWithDict()
    const fetchMock = mockTrpcFetch({ 'model.mutate': () => ({ data: { seq: 2 } }) })
    renderPanel()
    await openTermEdit()
    await typePhysicalName('GRADE_CD')
    await userEvent.click(screen.getByRole('button', { name: '저장' }))
    await userEvent.click(await screen.findByRole('button', { name: /사용처 2곳도 변경/ }))

    await waitFor(() =>
      expect(useEditorStore.getState().model.columns.c1!.physicalName).toBe('GRADE_CD'),
    )
    const m = useEditorStore.getState().model
    expect(m.terms.term1!.physicalName).toBe('GRADE_CD')
    expect(m.columns.c4!.physicalName).toBe('GRADE_CD')
    // Revision 1건 — model.mutate가 정확히 한 번만 나간다
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})

describe('DictPanel 다이얼로그 순서·역방향 등록', () => {
  it('단어 다이얼로그는 약어가 논리명보다 앞에 온다', async () => {
    useEditorStore.getState().setLoaded(buildSampleModel(), 1, PROJECT_ID)
    grantEditPermission()
    renderPanel()
    // 실측: 탭은 role="tab"이 아니라 일반 버튼이다.
    await userEvent.click(screen.getByRole('button', { name: /단어 추가/ }))
    const abbr = screen.getByLabelText(/약어/)
    const logical = screen.getByLabelText(/논리명/)
    expect(abbr.compareDocumentPosition(logical) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('용어 다이얼로그는 물리명이 논리명보다 앞에 온다', async () => {
    useEditorStore.getState().setLoaded(buildSampleModel(), 1, PROJECT_ID)
    grantEditPermission()
    renderPanel()
    // 탭 이름은 정확히 "용어"다 — 이름 없이 role="tab" 으로만 찾으면 이 파일 구조에서는 맞지 않는다.
    await userEvent.click(screen.getByRole('radio', { name: /^용어/ }))
    await userEvent.click(screen.getByRole('button', { name: /용어 추가/ }))
    const physical = screen.getByLabelText(/물리명/)
    const logical = screen.getByLabelText(/논리명/)
    expect(
      physical.compareDocumentPosition(logical) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
  })

  it('미등록 약어에 논리명을 입력해 일괄 등록하면 단어가 생긴다', async () => {
    mockTrpcFetch({ 'model.mutate': () => ({ data: { seq: 2 } }) })
    useEditorStore.getState().setLoaded(buildSampleModel(), 1, PROJECT_ID)
    grantEditPermission()
    renderPanel()
    await userEvent.click(screen.getByRole('radio', { name: /^미등록 항목/ }))
    await userEvent.click(screen.getByRole('radio', { name: /물리명 → 논리명/ }))
    const input = screen.getByLabelText('GRD 논리명')
    await userEvent.type(input, '등급')
    await userEvent.click(screen.getByRole('button', { name: '일괄 등록' }))
    await waitFor(() => {
      const words = Object.values(useEditorStore.getState().model.words)
      expect(words.some((w) => w.abbreviation === 'GRD' && w.logicalName === '등급')).toBe(true)
    })
  })

  it('논리명을 입력하지 않은 약어는 등록되지 않는다', async () => {
    mockTrpcFetch({ 'model.mutate': () => ({ data: { seq: 2 } }) })
    useEditorStore.getState().setLoaded(buildSampleModel(), 1, PROJECT_ID)
    grantEditPermission()
    renderPanel()
    await userEvent.click(screen.getByRole('radio', { name: /^미등록 항목/ }))
    await userEvent.click(screen.getByRole('radio', { name: /물리명 → 논리명/ }))
    await userEvent.type(screen.getByLabelText('GRD 논리명'), '등급')
    await userEvent.click(screen.getByRole('button', { name: '일괄 등록' }))
    await waitFor(() => {
      expect(Object.values(useEditorStore.getState().model.words)).toHaveLength(1)
    })
  })
  it('미등록 항목이 방향별 하위 탭으로 갈린다', async () => {
    // 논리명에 미등록 단어('쿠폰'), 물리명에 미등록 약어('XXX')가 각각 있는 모델
    let m = buildSampleModel()
    m = updateTable(m, 't2', { logicalName: '회원쿠폰', physicalName: 'MBR_XXX' })
    m = createWord(m, {
      id: 'w1',
      logicalName: '회원',
      abbreviation: 'MBR',
      englishName: null,
      description: null,
      origin: null,
    })
    useEditorStore.getState().setLoaded(m, 1, PROJECT_ID)
    grantEditPermission()
    renderPanel()
    await userEvent.click(screen.getByRole('radio', { name: /^미등록 항목/ }))

    // 기본 탭 — 논리명 → 약어
    expect(screen.getByLabelText('쿠폰 약어')).toBeInTheDocument()
    expect(screen.queryByLabelText('XXX 논리명')).not.toBeInTheDocument()

    // 반대 탭
    await userEvent.click(screen.getByRole('radio', { name: /물리명 → 논리명/ }))
    expect(screen.getByLabelText('XXX 논리명')).toBeInTheDocument()
    expect(screen.queryByLabelText('쿠폰 약어')).not.toBeInTheDocument()
  })

  it('하위 탭에 각 방향의 건수가 붙는다', async () => {
    let m = buildSampleModel()
    m = updateTable(m, 't2', { logicalName: '회원쿠폰', physicalName: 'MBR_XXX' })
    m = createWord(m, {
      id: 'w1',
      logicalName: '회원',
      abbreviation: 'MBR',
      englishName: null,
      description: null,
      origin: null,
    })
    useEditorStore.getState().setLoaded(m, 1, PROJECT_ID)
    grantEditPermission()
    renderPanel()
    await userEvent.click(screen.getByRole('radio', { name: /^미등록 항목/ }))
    // 건수는 모델 전체 기준이라 픽스처의 다른 테이블·컬럼도 후보를 낸다 — 정확한 수가 아니라
    // "괄호 안에 수가 붙는다"를 본다.
    expect(screen.getByRole('radio', { name: /논리명 → 약어 \(\d+\)/ })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: /물리명 → 논리명 \(\d+\)/ })).toBeInTheDocument()
  })
  // ⚠️ 정방향은 rules 가 결과에 영향을 주지 않아 관측 차이가 0이지만, 역방향은 restoreLogicalName 이
  // rules.separator 로 분기하므로 store 규칙이 필수다 — 실측: 'MBRXXX' 가 '_' 규칙에서는 통째로
  // 미등록 약어가 되고 '' 규칙에서는 'MBR' 이 떼여 'XXX' 만 남는다.
  it('통합 섹션이 store 명명 규칙을 받는다', async () => {
    let m = buildSampleModel()
    m = updateTable(m, 't2', { physicalName: 'MBRXXX' })
    m = createWord(m, {
      id: 'w1',
      logicalName: '회원',
      abbreviation: 'MBR',
      englishName: null,
      description: null,
      origin: null,
    })
    useEditorStore.getState().setLoaded(m, 1, PROJECT_ID)
    useEditorStore.setState({
      namingRules: {
        case: 'UPPER_SNAKE',
        separator: '',
        logicalSeparator: '_',
        maxLengthBytes: 30,
        tablePhysicalTemplate: '',
        tableLogicalTemplate: '',
      },
    })
    grantEditPermission()
    renderPanel()
    await userEvent.click(screen.getByRole('radio', { name: /^미등록 항목/ }))
    await userEvent.click(screen.getByRole('radio', { name: /물리명 → 논리명/ }))
    expect(screen.getByLabelText('XXX 논리명')).toBeInTheDocument()
    expect(screen.queryByLabelText('MBRXXX 논리명')).not.toBeInTheDocument()
  })

  // ⚠️ m9. 역방향은 사용자가 논리명을 **직접 친다** — 「미등록 목록에서 오므로 정의상 중복이 아니다」는
  // 정방향에만 성립한다. 겹치면 decomposeByWords 가 하나만 쓰고 나머지는 유령이 된다.
  it('역방향에서 같은 논리명을 두 번 넣으면 하나만 등록되고 사유가 보인다', async () => {
    mockTrpcFetch({ 'model.mutate': () => ({ data: { seq: 2 } }) })
    useEditorStore.getState().setLoaded(buildSampleModel(), 1, PROJECT_ID)
    grantEditPermission()
    renderPanel()
    await userEvent.click(screen.getByRole('radio', { name: /^미등록 항목/ }))
    await userEvent.click(screen.getByRole('radio', { name: /물리명 → 논리명/ }))
    await userEvent.type(screen.getByLabelText('GRD 논리명'), '등급')
    await userEvent.type(screen.getByLabelText('CD 논리명'), '등급') // 같은 논리명
    expect(screen.getByText('위 항목과 중복됩니다')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: '일괄 등록' }))
    await waitFor(() => {
      const added = Object.values(useEditorStore.getState().model.words).filter(
        (w) => w.logicalName === '등급',
      )
      expect(added).toHaveLength(1)
    })
  })

  it('역방향에서 사전에 이미 있는 논리명을 넣으면 등록되지 않고 사유가 보인다', async () => {
    mockTrpcFetch({ 'model.mutate': () => ({ data: { seq: 2 } }) })
    let m = buildSampleModel()
    m = createWord(m, {
      id: 'w1',
      logicalName: '등급',
      abbreviation: 'GRADE',
      englishName: null,
      description: null,
      origin: null,
    })
    useEditorStore.getState().setLoaded(m, 1, PROJECT_ID)
    grantEditPermission()
    renderPanel()
    await userEvent.click(screen.getByRole('radio', { name: /^미등록 항목/ }))
    await userEvent.click(screen.getByRole('radio', { name: /물리명 → 논리명/ }))
    await userEvent.type(screen.getByLabelText('GRD 논리명'), '등급')
    expect(screen.getByText('사전에 이미 있습니다')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: '일괄 등록' }))
    await waitFor(() => {
      const added = Object.values(useEditorStore.getState().model.words).filter(
        (w) => w.logicalName === '등급',
      )
      expect(added).toHaveLength(1) // 원래 있던 하나뿐이다
    })
  })
})

describe('DictPanel 사용처 계산의 명명 규칙', () => {
  /**
   * ⚠️ `wordUsage` 에 `DEFAULT_NAMING_RULES` 를 하드코딩해도 아무것도 빨개지지 않는다(실측).
   * 사용처는 **store 규칙**으로 분해해야 한다.
   *
   * 픽스처가 두 규칙에서 실제로 갈리는 것을 `dict-edits.test.ts` 의
   * 「usesWord 의 용어 완전일치 판정」이 직접 확인한다 — 논리명 `회원_번호` 는
   * `'_'` 규칙에서 용어 `회원번호` 로 끝나 단어를 쓰지 않고(0개), `''` 규칙에서는
   * 용어에 닿지 못해 분해로 내려가 `회원` 을 쓴다(1개).
   */
  const load = (logicalSeparator: '_' | '') => {
    let m = createEmptyModel()
    m = createWord(m, {
      id: 'w1',
      logicalName: '회원',
      abbreviation: 'MBR',
      englishName: null,
      description: null,
      origin: null,
    })
    m = createTerm(m, {
      id: 'tm1',
      logicalName: '회원번호',
      physicalName: 'MBR_NO',
      domainId: null,
      description: null,
      origin: null,
    })
    m.tables['t1'] = {
      id: 't1',
      logicalName: '회원_번호',
      physicalName: 'MBR_NO',
      comment: null,
      groupId: null,
      position: { x: 0, y: 0 },
      groupPosition: null,
      custom: {},
    }
    useEditorStore.getState().setLoaded(m, 1, PROJECT_ID)
    useEditorStore.setState({ namingRules: { ...DEFAULT_NAMING_RULES, logicalSeparator } })
    grantEditPermission()
  }

  it('구분자를 끈 프로젝트에서는 용어에 닿지 못해 단어 사용처가 잡힌다', async () => {
    load('')
    renderPanel()
    expect(await screen.findByText('사용처 1개')).toBeInTheDocument()
  })

  it('구분자가 켜진 프로젝트에서는 같은 모델이 용어로 끝나 사용처가 없다', async () => {
    load('_')
    renderPanel()
    // 사용처가 0이면 그 배지 자체가 렌더되지 않는다(`usage.length > 0` 가드).
    expect(await screen.findByText('회원')).toBeInTheDocument() // 목록은 떴다
    expect(screen.queryByText(/사용처 \d+개/)).not.toBeInTheDocument()
  })
})

describe('DictPanel 의 높이', () => {
  // jsdom 은 배치를 하지 않는다 — 목록 구역의 높이를 정해 두고, 찾는 동안 그 높이를 지키는지만 본다.
  it.each([
    ['단어', '단어 검색'],
    ['용어', '용어 검색'],
  ])('%s를 찾는 동안 결과가 줄어도 줄지 않고, 지우면 풀린다', async (section, label) => {
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(321)
    loadModelWithDict()
    renderPanel()
    await userEvent.click(screen.getByRole('radio', { name: new RegExp(`^${section}`) }))
    const input = screen.getByLabelText(label)
    const held = () => document.querySelector<HTMLElement>('[style*="min-height"]')
    expect(held()).toBeNull()
    await userEvent.type(input, '없는말')
    expect(held()?.style.minHeight).toBe('321px')
    expect(held()).toHaveTextContent('검색 결과가 없습니다')
    await userEvent.clear(input)
    expect(held()).toBeNull()
  })
})
