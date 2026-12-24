import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ReactFlowProvider } from '@xyflow/react'
import { createTRPCClient, httpBatchLink } from '@trpc/client'
import { UIProvider } from '@develma/ui'
import { TRPCProvider } from '@/lib/trpc'
import type { AppRouter } from '@erdd/server/src/router.js'
import { mockTrpcFetch } from '@/testing/trpc-mock'
import { grantEditPermission } from '@/testing/editor-store'
import { DEFAULT_NAMING_RULES, computeWarnings, type NamingRules } from '@erdd/core'
import { buildSampleModel } from '@erdd/core/src/testing/fixtures.js'
import { useEditorStore } from './store.js'
import { createDomain } from './domain-edits.js'
import { createCustomField } from './custom-field-edits.js'
import { createTerm } from './dict-edits.js'
import { addTable } from './model-edits.js'
import { EditPanel } from './edit-panel.js'
import { openMenu } from '@/testing/open-menu'

function renderPanel() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const trpcClient = createTRPCClient<AppRouter>({ links: [httpBatchLink({ url: '/trpc' })] })
  const w = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <TRPCProvider trpcClient={trpcClient} queryClient={queryClient}>
        <UIProvider>
          {/* 빈 상태의 「테이블 추가」가 화면 중앙 좌표를 React Flow 로 구한다. */}
          <ReactFlowProvider>{children}</ReactFlowProvider>
        </UIProvider>
      </TRPCProvider>
    </QueryClientProvider>
  )
  render(<EditPanel projectId="018f6b0e-0000-7000-8000-0000000000aa" />, { wrapper: w })
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  useEditorStore.getState().reset()
})

describe('EditPanel', () => {
  it('prompts to select a table when nothing is selected', () => {
    useEditorStore
      .getState()
      .setLoaded(buildSampleModel(), 1, '018f6b0e-0000-7000-8000-0000000000aa')
    renderPanel()
    expect(screen.getByRole('heading', { name: '선택한 테이블이 없습니다' })).toBeInTheDocument()
    expect(screen.getByText(/캔버스나 왼쪽 목록에서 테이블을 고르면/)).toBeInTheDocument()
  })

  it('edits the table physical name and sends a mutation', async () => {
    mockTrpcFetch({ 'model.mutate': () => ({ data: { seq: 2 } }) })
    useEditorStore
      .getState()
      .setLoaded(buildSampleModel(), 1, '018f6b0e-0000-7000-8000-0000000000aa')
    grantEditPermission()
    useEditorStore.getState().select('t2')
    renderPanel()
    const input = screen.getByLabelText(/테이블 물리명/) as HTMLInputElement
    await userEvent.clear(input)
    await userEvent.type(input, 'MEMBER')
    await userEvent.tab() // blur → commit
    await waitFor(() =>
      expect(useEditorStore.getState().model.tables['t2']!.physicalName).toBe('MEMBER'),
    )
  })

  it('adds a column via the add button', async () => {
    mockTrpcFetch({ 'model.mutate': () => ({ data: { seq: 2 } }) })
    useEditorStore
      .getState()
      .setLoaded(buildSampleModel(), 1, '018f6b0e-0000-7000-8000-0000000000aa')
    grantEditPermission()
    useEditorStore.getState().select('t1')
    renderPanel()
    const before = Object.values(useEditorStore.getState().model.columns).filter(
      (c) => c.tableId === 't1',
    ).length
    await userEvent.click(screen.getByRole('button', { name: '컬럼 추가' }))
    await waitFor(() => {
      const after = Object.values(useEditorStore.getState().model.columns).filter(
        (c) => c.tableId === 't1',
      ).length
      expect(after).toBe(before + 1)
    })
  })

  it('assigning a domain to a column locks the type input and shows the domain type', async () => {
    mockTrpcFetch({ 'model.mutate': () => ({ data: { seq: 2 } }) })
    let m = buildSampleModel()
    m = createDomain(m, {
      id: 'd1',
      name: '금액',
      category: null,
      logicalType: 'DECIMAL(15)',
      dialectTypes: { postgresql: null, mysql: null, oracle: null, mssql: null },
      defaultValue: null,
      allowedValues: [],
      description: null,
      origin: null,
    })
    useEditorStore.getState().setLoaded(m, 1, '018f6b0e-0000-7000-8000-0000000000aa')
    grantEditPermission()
    useEditorStore.getState().selectColumn('t1', 'c1', 'replace') // t1은 컬럼 c1 하나뿐
    renderPanel()
    expect(screen.getByLabelText('타입') as HTMLInputElement).toBeEnabled()

    await userEvent.selectOptions(screen.getByLabelText('도메인'), 'd1')

    await waitFor(() => expect(useEditorStore.getState().model.columns['c1']!.domainId).toBe('d1'))
    const typeInput = screen.getByLabelText('타입') as HTMLInputElement
    expect(typeInput).toBeDisabled()
    expect(typeInput.value).toContain('DECIMAL(15)')
  })

  it('빈 물리명 컬럼은 논리명 입력 시 물리명이 자동 생성된다', async () => {
    mockTrpcFetch({ 'model.mutate': () => ({ data: { seq: 2 } }) })
    let m = buildSampleModel()
    m = {
      ...m,
      words: {
        w1: {
          id: 'w1',
          logicalName: '회원',
          abbreviation: 'MBR',
          englishName: null,
          description: null,
          origin: null,
        },
      },
      columns: { ...m.columns, c1: { ...m.columns['c1']!, logicalName: '', physicalName: '' } },
    }
    useEditorStore.getState().setLoaded(m, 1, '018f6b0e-0000-7000-8000-0000000000aa')
    grantEditPermission()
    useEditorStore.getState().selectColumn('t1', 'c1', 'replace') // t1은 컬럼 c1 하나뿐
    renderPanel()
    // selector: 'input' — 「논리명 채우기」 버튼의 aria-label도 /논리명/에 매치해 인덱스가 밀리므로 input만 취한다.
    const logicalInputs = screen.getAllByLabelText(/논리명/, { selector: 'input' }) // [0] 테이블, [1] 컬럼
    await userEvent.type(logicalInputs[1]!, '회원')
    await userEvent.tab()
    await waitFor(() => {
      expect(useEditorStore.getState().model.columns['c1']!.physicalName).toBe('MBR')
    })
  })

  it('물리명이 이미 있으면 논리명 입력이 물리명을 덮지 않는다', async () => {
    mockTrpcFetch({ 'model.mutate': () => ({ data: { seq: 2 } }) })
    let m = buildSampleModel()
    m = {
      ...m,
      words: {
        w1: {
          id: 'w1',
          logicalName: '회원',
          abbreviation: 'MBR',
          englishName: null,
          description: null,
          origin: null,
        },
      },
      columns: {
        ...m.columns,
        c1: { ...m.columns['c1']!, logicalName: '', physicalName: 'KEEP_ME' },
      },
    }
    useEditorStore.getState().setLoaded(m, 1, '018f6b0e-0000-7000-8000-0000000000aa')
    grantEditPermission()
    useEditorStore.getState().selectColumn('t1', 'c1', 'replace')
    renderPanel()
    // selector: 'input' — 「논리명 채우기」 버튼의 aria-label도 /논리명/에 매치해 인덱스가 밀리므로 input만 취한다.
    const logicalInputs = screen.getAllByLabelText(/논리명/, { selector: 'input' })
    await userEvent.type(logicalInputs[1]!, '회원')
    await userEvent.tab()
    await waitFor(() => {
      expect(useEditorStore.getState().model.columns['c1']!.logicalName).toBe('회원')
    })
    expect(useEditorStore.getState().model.columns['c1']!.physicalName).toBe('KEEP_ME')
  })

  it('clearing a domain unlocks the type input and copies the resolved logical type', async () => {
    mockTrpcFetch({ 'model.mutate': () => ({ data: { seq: 2 } }) })
    let m = buildSampleModel()
    m = createDomain(m, {
      id: 'd2',
      name: '상태코드',
      category: null,
      logicalType: 'CHAR(1)',
      dialectTypes: { postgresql: null, mysql: null, oracle: null, mssql: null },
      defaultValue: null,
      allowedValues: ['Y', 'N'],
      description: null,
      origin: null,
    })
    m = { ...m, columns: { ...m.columns, c1: { ...m.columns['c1']!, domainId: 'd2' } } }
    useEditorStore.getState().setLoaded(m, 1, '018f6b0e-0000-7000-8000-0000000000aa')
    grantEditPermission()
    useEditorStore.getState().selectColumn('t1', 'c1', 'replace')
    renderPanel()
    expect(screen.getByLabelText('타입')).toBeDisabled()

    await userEvent.selectOptions(screen.getByLabelText('도메인'), '')

    await waitFor(() => expect(useEditorStore.getState().model.columns['c1']!.domainId).toBeNull())
    expect(useEditorStore.getState().model.columns['c1']!.type).toBe('CHAR(1)')
    const typeInput = screen.getByLabelText('타입') as HTMLInputElement
    expect(typeInput).toBeEnabled()
    expect(typeInput.value).toBe('CHAR(1)')
  })

  it('컬럼 커스텀 항목 체크박스가 모델의 custom 값을 바꾼다', async () => {
    mockTrpcFetch({ 'model.mutate': () => ({ data: { seq: 2 } }) })
    let m = buildSampleModel()
    m = createCustomField(m, {
      id: 'cf1',
      name: '개인정보여부',
      target: 'column',
      type: 'boolean',
      options: [],
      required: false,
      defaultValue: null,
      origin: null,
    })
    useEditorStore.getState().setLoaded(m, 1, '018f6b0e-0000-7000-8000-0000000000aa')
    grantEditPermission()
    useEditorStore.getState().selectColumn('t1', 'c1', 'replace') // t1은 컬럼 c1 하나뿐
    renderPanel()
    await userEvent.click(screen.getByLabelText('개인정보여부'))
    await waitFor(() => {
      expect(useEditorStore.getState().model.columns['c1']!.custom).toEqual({ cf1: 'true' })
    })
  })

  it('테이블 대상 커스텀 항목은 테이블 영역에 기본값과 함께 렌더된다', () => {
    let m = buildSampleModel()
    m = createCustomField(m, {
      id: 'cf2',
      name: '업무구분',
      target: 'table',
      type: 'text',
      options: [],
      required: false,
      defaultValue: '공통',
      origin: null,
    })
    useEditorStore.getState().setLoaded(m, 1, '018f6b0e-0000-7000-8000-0000000000aa')
    useEditorStore.getState().select('t1')
    renderPanel()
    // 미입력이므로 정의 기본값이 라이브 해석돼 보인다
    expect(screen.getByLabelText('업무구분')).toHaveValue('공통')
  })

  it('테이블 폼은 물리명 입력이 논리명 입력보다 앞에 온다', () => {
    useEditorStore
      .getState()
      .setLoaded(buildSampleModel(), 1, '018f6b0e-0000-7000-8000-0000000000aa')
    grantEditPermission()
    useEditorStore.getState().select('t1')
    renderPanel()
    const physical = screen.getByLabelText(/테이블 물리명/)
    const logical = screen.getAllByLabelText(/논리명/, { selector: 'input' })[0]! // [0] 테이블
    // compareDocumentPosition: 4 === FOLLOWING (physical 뒤에 logical이 온다)
    expect(
      physical.compareDocumentPosition(logical) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
  })

  it('빈 논리명 테이블은 물리명 입력 시 논리명이 복원된다', async () => {
    mockTrpcFetch({ 'model.mutate': () => ({ data: { seq: 2 } }) })
    let m = buildSampleModel()
    m = {
      ...m,
      words: {
        w1: {
          id: 'w1',
          logicalName: '회원',
          abbreviation: 'MBR',
          englishName: null,
          description: null,
          origin: null,
        },
      },
      tables: { ...m.tables, t1: { ...m.tables['t1']!, logicalName: '', physicalName: '' } },
    }
    useEditorStore.getState().setLoaded(m, 1, '018f6b0e-0000-7000-8000-0000000000aa')
    grantEditPermission()
    useEditorStore.getState().select('t1')
    renderPanel()
    const physical = screen.getByLabelText(/테이블 물리명/)
    await userEvent.type(physical, 'MBR')
    await userEvent.tab()
    await waitFor(() => {
      expect(useEditorStore.getState().model.tables['t1']!.logicalName).toBe('회원')
    })
  })

  it('논리명이 이미 있으면 물리명 입력이 논리명을 덮지 않는다', async () => {
    mockTrpcFetch({ 'model.mutate': () => ({ data: { seq: 2 } }) })
    let m = buildSampleModel()
    m = {
      ...m,
      words: {
        w1: {
          id: 'w1',
          logicalName: '회원',
          abbreviation: 'MBR',
          englishName: null,
          description: null,
          origin: null,
        },
      },
      tables: { ...m.tables, t1: { ...m.tables['t1']!, logicalName: '유지', physicalName: '' } },
    }
    useEditorStore.getState().setLoaded(m, 1, '018f6b0e-0000-7000-8000-0000000000aa')
    grantEditPermission()
    useEditorStore.getState().select('t1')
    renderPanel()
    await userEvent.type(screen.getByLabelText(/테이블 물리명/), 'MBR')
    await userEvent.tab()
    await waitFor(() => {
      expect(useEditorStore.getState().model.tables['t1']!.physicalName).toBe('MBR')
    })
    expect(useEditorStore.getState().model.tables['t1']!.logicalName).toBe('유지')
  })

  it('사전에 없는 약어면 논리명을 채우지 않는다', async () => {
    mockTrpcFetch({ 'model.mutate': () => ({ data: { seq: 2 } }) })
    let m = buildSampleModel()
    m = {
      ...m,
      tables: { ...m.tables, t1: { ...m.tables['t1']!, logicalName: '', physicalName: '' } },
    } // words가 비어 있다 — buildSampleModel의 기본값
    useEditorStore.getState().setLoaded(m, 1, '018f6b0e-0000-7000-8000-0000000000aa')
    grantEditPermission()
    useEditorStore.getState().select('t1')
    renderPanel()
    await userEvent.type(screen.getByLabelText(/테이블 물리명/), 'XYZ')
    await userEvent.tab()
    await waitFor(() => {
      expect(useEditorStore.getState().model.tables['t1']!.physicalName).toBe('XYZ')
    })
    expect(useEditorStore.getState().model.tables['t1']!.logicalName).toBe('')
  })

  it('「논리명 채우기」 화살표는 값이 있어도 덮어쓴다', async () => {
    mockTrpcFetch({ 'model.mutate': () => ({ data: { seq: 2 } }) })
    let m = buildSampleModel()
    m = {
      ...m,
      words: {
        w1: {
          id: 'w1',
          logicalName: '회원',
          abbreviation: 'MBR',
          englishName: null,
          description: null,
          origin: null,
        },
      },
      tables: {
        ...m.tables,
        t1: { ...m.tables['t1']!, logicalName: '옛이름', physicalName: 'MBR' },
      },
    }
    useEditorStore.getState().setLoaded(m, 1, '018f6b0e-0000-7000-8000-0000000000aa')
    grantEditPermission()
    useEditorStore.getState().select('t1')
    renderPanel()
    // 테이블·컬럼이 같은 이름의 버튼을 가지므로 [0](테이블)으로 좁힌다.
    await userEvent.click(screen.getAllByRole('button', { name: '논리명 채우기' })[0]!)
    await waitFor(() => {
      expect(useEditorStore.getState().model.tables['t1']!.logicalName).toBe('회원')
    })
  })

  it('새 테이블은 물리명 required-empty가 뜨고, 논리명을 넣으면 사라진다', async () => {
    mockTrpcFetch({ 'model.mutate': () => ({ data: { seq: 2 } }) })
    let m = buildSampleModel()
    m = {
      ...m,
      words: {
        w1: {
          id: 'w1',
          logicalName: '회원',
          abbreviation: 'MBR',
          englishName: null,
          description: null,
          origin: null,
        },
      },
    }
    m = addTable(m, { id: 'newt', position: { x: 0, y: 0 } })
    const before = computeWarnings(m).filter(
      (w) => w.kind === 'required-empty' && w.entityId === 'newt',
    )
    expect(before).toHaveLength(1) // 물리명만 비어 있다

    useEditorStore.getState().setLoaded(m, 1, '018f6b0e-0000-7000-8000-0000000000aa')
    grantEditPermission()
    useEditorStore.getState().select('newt')
    renderPanel()
    const logical = screen.getAllByLabelText(/논리명/, { selector: 'input' })[0]!
    await userEvent.clear(logical)
    await userEvent.type(logical, '회원')
    await userEvent.tab()
    await waitFor(() => {
      expect(useEditorStore.getState().model.tables['newt']!.physicalName).toBe('MBR')
    })
    const after = computeWarnings(useEditorStore.getState().model).filter(
      (w) => w.kind === 'required-empty' && w.entityId === 'newt',
    )
    expect(after).toEqual([])
  })

  it('편집 권한이 없으면 입력이 잠기고 편집 버튼이 사라진다', () => {
    useEditorStore
      .getState()
      .setLoaded(buildSampleModel(), 1, '018f6b0e-0000-7000-8000-0000000000aa')
    useEditorStore.getState().selectColumn('t1', 'c1', 'replace')
    // grantEditPermission을 부르지 않는다 — Viewer 상태.
    renderPanel()

    expect(screen.queryByRole('button', { name: '컬럼 삭제' })).toBeNull()
    expect(screen.queryByRole('button', { name: '물리명 채우기' })).toBeNull()
    expect(screen.queryByRole('button', { name: '용어 등록' })).toBeNull()
    expect(screen.queryByRole('button', { name: '논리명 채우기' })).toBeNull()
    expect(screen.queryByRole('button', { name: '컬럼 추가' })).toBeNull()
    expect(screen.queryByRole('button', { name: '위로' })).toBeNull()
    expect(screen.queryByRole('button', { name: '아래로' })).toBeNull()

    // 값은 그대로 보인다 (t1: 논리명 회원등급, 컬럼 c1 논리명 등급코드).
    const tableLogical = screen.getByDisplayValue('회원등급')
    expect(tableLogical).toHaveAttribute('readonly')
    const columnLogical = screen.getByDisplayValue('등급코드')
    expect(columnLogical).toHaveAttribute('readonly')

    expect(screen.getByLabelText('소속 그룹')).toBeDisabled()
    expect(screen.getByLabelText('도메인')).toBeDisabled()
    expect(screen.getByRole('button', { name: 'PK' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'NN' })).toBeDisabled()
    // 읽기 전용에는 더보기(위로·아래로·컬럼 삭제) 버튼 자체가 없다.
    expect(screen.queryByRole('button', { name: /더보기$/ })).toBeNull()
  })

  it('컬럼 행은 물리명 입력이 논리명 입력보다 앞에 온다', () => {
    useEditorStore
      .getState()
      .setLoaded(buildSampleModel(), 1, '018f6b0e-0000-7000-8000-0000000000aa')
    grantEditPermission()
    useEditorStore.getState().selectColumn('t1', 'c1', 'replace') // t1은 컬럼 c1 하나뿐
    renderPanel()
    // selector: 'input' — 「논리명 채우기」 버튼의 aria-label도 정규식에 매치해
    // 인덱스가 밀리므로 input만 취한다(기존 두 테스트와 같은 이유).
    const physicals = screen.getAllByLabelText(/물리명/, { selector: 'input' })
    const logicals = screen.getAllByLabelText(/논리명/, { selector: 'input' })
    // [0]은 테이블 폼, [1]이 컬럼 행
    const colPhysical = physicals[1]!
    const colLogical = logicals[1]!
    expect(
      colPhysical.compareDocumentPosition(colLogical) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
  })

  it('빈 논리명 컬럼은 물리명 입력 시 논리명이 복원된다', async () => {
    mockTrpcFetch({ 'model.mutate': () => ({ data: { seq: 2 } }) })
    let m = buildSampleModel()
    m = {
      ...m,
      words: {
        w1: {
          id: 'w1',
          logicalName: '회원',
          abbreviation: 'MBR',
          englishName: null,
          description: null,
          origin: null,
        },
      },
      columns: { ...m.columns, c1: { ...m.columns['c1']!, logicalName: '', physicalName: '' } },
    }
    useEditorStore.getState().setLoaded(m, 1, '018f6b0e-0000-7000-8000-0000000000aa')
    grantEditPermission()
    useEditorStore.getState().selectColumn('t1', 'c1', 'replace')
    renderPanel()
    const colPhysical = screen.getAllByLabelText(/물리명/, { selector: 'input' })[1]!
    await userEvent.type(colPhysical, 'MBR')
    await userEvent.tab()
    await waitFor(() => {
      expect(useEditorStore.getState().model.columns['c1']!.logicalName).toBe('회원')
    })
  })

  it('컬럼의 논리명이 이미 있으면 물리명 입력이 덮지 않는다', async () => {
    mockTrpcFetch({ 'model.mutate': () => ({ data: { seq: 2 } }) })
    let m = buildSampleModel()
    m = {
      ...m,
      words: {
        w1: {
          id: 'w1',
          logicalName: '회원',
          abbreviation: 'MBR',
          englishName: null,
          description: null,
          origin: null,
        },
      },
      columns: { ...m.columns, c1: { ...m.columns['c1']!, logicalName: '유지', physicalName: '' } },
    }
    useEditorStore.getState().setLoaded(m, 1, '018f6b0e-0000-7000-8000-0000000000aa')
    grantEditPermission()
    useEditorStore.getState().selectColumn('t1', 'c1', 'replace')
    renderPanel()
    await userEvent.type(screen.getAllByLabelText(/물리명/, { selector: 'input' })[1]!, 'MBR')
    await userEvent.tab()
    await waitFor(() => {
      expect(useEditorStore.getState().model.columns['c1']!.physicalName).toBe('MBR')
    })
    expect(useEditorStore.getState().model.columns['c1']!.logicalName).toBe('유지')
  })

  it('컬럼의 「논리명 채우기」 화살표는 값이 있어도 덮어쓴다', async () => {
    mockTrpcFetch({ 'model.mutate': () => ({ data: { seq: 2 } }) })
    let m = buildSampleModel()
    m = {
      ...m,
      words: {
        w1: {
          id: 'w1',
          logicalName: '회원',
          abbreviation: 'MBR',
          englishName: null,
          description: null,
          origin: null,
        },
      },
      columns: {
        ...m.columns,
        c1: { ...m.columns['c1']!, logicalName: '옛이름', physicalName: 'MBR' },
      },
    }
    useEditorStore.getState().setLoaded(m, 1, '018f6b0e-0000-7000-8000-0000000000aa')
    grantEditPermission()
    useEditorStore.getState().selectColumn('t1', 'c1', 'replace')
    renderPanel()
    const card = screen
      .getByLabelText(/^논리명\*?$/, { selector: '[data-testid="col-c1-logical"]' })
      .closest('li')!
    await userEvent.click(within(card).getByRole('button', { name: '논리명 채우기' }))
    await waitFor(() => {
      expect(useEditorStore.getState().model.columns['c1']!.logicalName).toBe('회원')
    })
  })

  it('선택된 컬럼 행에 aria-selected가 붙는다', () => {
    useEditorStore
      .getState()
      .setLoaded(buildSampleModel(), 1, '018f6b0e-0000-7000-8000-0000000000aa')
    grantEditPermission()
    useEditorStore.getState().selectColumn('t2', 'c3', 'replace')
    renderPanel()
    const rows = screen.getAllByRole('listitem')
    const selected = rows.filter((r) => r.getAttribute('aria-selected') === 'true')
    expect(selected).toHaveLength(1)
  })

  it('2개 이상 선택하면 일괄 작업 패널로 전환된다', () => {
    // 상세 편집은 다중 선택에서 의미가 모호하다. 주 선택 하나를 계속 편집하게 두면
    // 화면에 2개가 하이라이트된 채 한 개만 바뀌어 무엇이 편집되는지 알 수 없다.
    // BulkPanel이 main의 「N개 선택됨」 안내를 대신한다(개수 + 목록 + 그룹 이동 + 삭제).
    useEditorStore
      .getState()
      .setLoaded(buildSampleModel(), 1, '018f6b0e-0000-7000-8000-0000000000aa')
    grantEditPermission()
    useEditorStore.getState().selectTables(['t1', 't2'])
    renderPanel()

    expect(screen.getByText('2개 테이블 선택됨')).toBeInTheDocument()
    expect(screen.queryByLabelText(/테이블 물리명/)).toBeNull()
  })

  it('1개만 선택하면 기존 상세 편집 패널 그대로다', () => {
    useEditorStore
      .getState()
      .setLoaded(buildSampleModel(), 1, '018f6b0e-0000-7000-8000-0000000000aa')
    grantEditPermission()
    useEditorStore.getState().selectTables(['t2'])
    renderPanel()

    expect(screen.getByLabelText(/테이블 물리명/)).toBeInTheDocument()
    expect(screen.queryByText(/테이블 선택됨/)).toBeNull()
  })

  it('선택된 컬럼 행으로 스크롤한다', () => {
    const scrollIntoView = vi
      .spyOn(Element.prototype, 'scrollIntoView')
      .mockImplementation(() => {})
    try {
      useEditorStore
        .getState()
        .setLoaded(buildSampleModel(), 1, '018f6b0e-0000-7000-8000-0000000000aa')
      grantEditPermission()
      useEditorStore.getState().selectColumn('t2', 'c3', 'replace')
      renderPanel()
      expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' })
    } finally {
      scrollIntoView.mockRestore()
    }
  })

  it('이미 있는 용어와 논리명이 같으면 용어 등록이 비활성이다', async () => {
    let m = buildSampleModel()
    m = createTerm(m, {
      id: 'tm1',
      logicalName: '회원명',
      physicalName: 'MBR_NM',
      domainId: null,
      description: null,
      origin: null,
    })
    useEditorStore.getState().setLoaded(m, 1, '018f6b0e-0000-7000-8000-0000000000aa')
    grantEditPermission()
    useEditorStore.getState().selectColumn('t2', 'c3', 'replace')
    renderPanel()
    const card = screen
      .getByLabelText(/^논리명\*?$/, { selector: '[data-testid="col-c3-logical"]' })
      .closest('li')!
    expect(within(card).getByRole('button', { name: '용어 등록' })).toBeDisabled()
  })

  it('용어를 등록하면 토스트로 알린다', async () => {
    const { toast } = await import('@/lib/toast')
    const spy = vi.spyOn(toast, 'success').mockImplementation(() => '' as never)
    mockTrpcFetch({ 'model.mutate': () => ({ data: { seq: 2 } }) })
    useEditorStore
      .getState()
      .setLoaded(buildSampleModel(), 1, '018f6b0e-0000-7000-8000-0000000000aa')
    grantEditPermission()
    useEditorStore.getState().selectColumn('t2', 'c3', 'replace')
    renderPanel()
    const card = screen
      .getByLabelText(/^논리명\*?$/, { selector: '[data-testid="col-c3-logical"]' })
      .closest('li')!
    await userEvent.click(within(card).getByRole('button', { name: '용어 등록' }))
    await waitFor(() => expect(spy).toHaveBeenCalled())
  })
})

const PROJECT = '018f6b0e-0000-7000-8000-0000000000aa'

/** 도메인 d1 을 단 용어 하나를 실은 모델. c1(t1 의 유일 컬럼)은 이름을 비워 둔다. */
function loadForDomainRule(over: {
  logicalName?: string
  physicalName?: string
  domainId?: string | null
}) {
  let m = buildSampleModel()
  m = createDomain(m, {
    id: 'd1',
    name: '금액',
    category: null,
    logicalType: 'DECIMAL(15)',
    dialectTypes: { postgresql: null, mysql: null, oracle: null, mssql: null },
    defaultValue: null,
    allowedValues: [],
    description: null,
    origin: null,
  })
  m = createDomain(m, {
    id: 'd2',
    name: '수량',
    category: null,
    logicalType: 'INT',
    dialectTypes: { postgresql: null, mysql: null, oracle: null, mssql: null },
    defaultValue: null,
    allowedValues: [],
    description: null,
    origin: null,
  })
  m = createTerm(m, {
    id: 'tm1',
    logicalName: '결제금액',
    physicalName: 'PAY_AMT',
    domainId: 'd1',
    description: null,
    origin: null,
  })
  m = {
    ...m,
    columns: {
      ...m.columns,
      c1: {
        ...m.columns['c1']!,
        logicalName: '',
        physicalName: '',
        domainId: null,
        ...over,
      },
    },
  }
  useEditorStore.getState().setLoaded(m, 1, PROJECT)
  grantEditPermission()
  // 상세 폼은 펼친(=선택된) 컬럼에만 있다.
  useEditorStore.getState().selectColumn('t1', 'c1', 'replace')
}

describe('EditPanel 용어 등록', () => {
  /** t2 의 컬럼 c3(회원명/MBR_NM) 카드를 집는다. */
  function c3Card() {
    return screen
      .getByLabelText(/^논리명\*?$/, { selector: '[data-testid="col-c3-logical"]' })
      .closest('li')!
  }

  // ⚠️ 카드의 버튼마다 「치고 blur 없이 누르기」에서 방금 친 값을 읽어야 한다 — 한 버튼만 고치면
  // 같은 카드의 다른 버튼(여기서는 용어 등록)에 같은 결함이 남는다.
  it('치고 blur 없이 용어 등록을 누르면 방금 친 이름으로 등록된다', async () => {
    mockTrpcFetch({ 'model.mutate': () => ({ data: { seq: 2 } }) })
    useEditorStore.getState().setLoaded(buildSampleModel(), 1, PROJECT)
    grantEditPermission()
    useEditorStore.getState().selectColumn('t2', 'c3', 'replace')
    renderPanel()
    const input = screen.getByLabelText(/^논리명\*?$/, {
      selector: '[data-testid="col-c3-logical"]',
    })
    const card = input.closest('li')!
    await userEvent.clear(input)
    await userEvent.type(input, '주문번호') // blur 하지 않는다
    await userEvent.click(within(card).getByRole('button', { name: '용어 등록' }))
    await waitFor(() => {
      const t = Object.values(useEditorStore.getState().model.terms)[0]
      expect(t?.logicalName).toBe('주문번호') // 옛 값이면 '회원명' 이 된다
    })
  })

  it('용어 등록 한 번이 뮤테이션 한 건이다', async () => {
    const calls: unknown[] = []
    mockTrpcFetch({
      'model.mutate': (input) => {
        calls.push(input)
        return { data: { seq: 2 } }
      },
    })
    useEditorStore.getState().setLoaded(buildSampleModel(), 1, PROJECT)
    grantEditPermission()
    useEditorStore.getState().selectColumn('t2', 'c3', 'replace')
    renderPanel()
    const input = screen.getByLabelText(/^논리명\*?$/, {
      selector: '[data-testid="col-c3-logical"]',
    })
    const card = input.closest('li')!
    await userEvent.clear(input)
    await userEvent.type(input, '주문번호')
    await userEvent.click(within(card).getByRole('button', { name: '용어 등록' }))
    await waitFor(() =>
      expect(Object.values(useEditorStore.getState().model.terms)).toHaveLength(1),
    )
    // 컬럼 이름 확정과 용어 등록이 한 producer 다 — 어긋난 상태로 Revision 2건이 되면 안 된다.
    expect(calls).toHaveLength(1)
    expect(useEditorStore.getState().model.columns['c3']!.logicalName).toBe('주문번호')
  })

  it('방금 친 논리명이 기존 용어와 겹치면 용어 등록이 잠긴다', async () => {
    let m = buildSampleModel()
    m = createTerm(m, {
      id: 'tm1',
      logicalName: '주문번호',
      physicalName: 'ORD_NO',
      domainId: null,
      description: null,
      origin: null,
    })
    useEditorStore.getState().setLoaded(m, 1, PROJECT)
    grantEditPermission()
    useEditorStore.getState().selectColumn('t2', 'c3', 'replace')
    renderPanel()
    const input = screen.getByLabelText(/^논리명\*?$/, {
      selector: '[data-testid="col-c3-logical"]',
    })
    expect(within(c3Card()).getByRole('button', { name: '용어 등록' })).toBeEnabled()
    await userEvent.clear(input)
    await userEvent.type(input, '주문번호') // blur 없이 — 판정도 draft 기준이어야 한다
    expect(within(c3Card()).getByRole('button', { name: '용어 등록' })).toBeDisabled()
  })

  // ⚠️ F2. 다른 버튼 4개와 같은 형태의 포커스 케이스. 이 줄만 잠금이 없어 지워도 전건이 통과했다.
  it('용어 등록을 눌러도 포커스가 이름 입력란에 남는다', async () => {
    mockTrpcFetch({ 'model.mutate': () => ({ data: { seq: 2 } }) })
    useEditorStore.getState().setLoaded(buildSampleModel(), 1, PROJECT)
    grantEditPermission()
    useEditorStore.getState().selectColumn('t2', 'c3', 'replace')
    renderPanel()
    const input = screen.getByLabelText(/^논리명\*?$/, {
      selector: '[data-testid="col-c3-logical"]',
    })
    await userEvent.click(input)
    await userEvent.click(within(c3Card()).getByRole('button', { name: '용어 등록' }))
    expect(input).toHaveFocus()
  })

  // ⚠️ m7. useModelMutation 의 계약이 "완료 토스트는 applied 일 때만"이라고 못 박고 있다.
  it('용어 등록이 거절되면 성공 토스트가 뜨지 않는다', async () => {
    const { toast } = await import('@/lib/toast')
    const success = vi.spyOn(toast, 'success').mockImplementation(() => '' as never)
    const failure = vi.spyOn(toast, 'error').mockImplementation(() => '' as never)
    mockTrpcFetch({
      'model.mutate': () => ({ error: { code: -32003, message: '편집 권한이 없습니다' } }),
    })
    useEditorStore.getState().setLoaded(buildSampleModel(), 1, PROJECT)
    grantEditPermission()
    useEditorStore.getState().selectColumn('t2', 'c3', 'replace')
    renderPanel()
    // vi.spyOn 은 이미 spy 된 함수를 다시 감싸면 같은 spy 를 돌려주므로 앞선 케이스의 호출이 남는다.
    success.mockClear()
    failure.mockClear()
    await userEvent.click(within(c3Card()).getByRole('button', { name: '용어 등록' }))
    await waitFor(() => expect(failure).toHaveBeenCalled())
    expect(success).not.toHaveBeenCalled()
  })
})

describe('EditPanel 컬럼 도메인 자동 지정', () => {
  const logicalInput = () =>
    screen.getByLabelText(/^논리명\*?$/, { selector: '[data-testid="col-c1-logical"]' })

  it('논리명이 용어와 일치하고 물리명이 비어 있으면 그 용어의 도메인이 채워진다', async () => {
    mockTrpcFetch({ 'model.mutate': () => ({ data: { seq: 2 } }) })
    loadForDomainRule({})
    renderPanel()
    await userEvent.type(logicalInput(), '결제금액')
    await userEvent.tab()
    await waitFor(() => expect(useEditorStore.getState().model.columns['c1']!.domainId).toBe('d1'))
  })

  it('컬럼에 도메인이 이미 있으면 덮지 않는다', async () => {
    mockTrpcFetch({ 'model.mutate': () => ({ data: { seq: 2 } }) })
    loadForDomainRule({ domainId: 'd2' })
    renderPanel()
    await userEvent.type(logicalInput(), '결제금액')
    await userEvent.tab()
    await waitFor(() =>
      expect(useEditorStore.getState().model.columns['c1']!.logicalName).toBe('결제금액'),
    )
    expect(useEditorStore.getState().model.columns['c1']!.domainId).toBe('d2')
  })

  it('용어와 일치하지 않으면 도메인이 그대로 null 이다', async () => {
    mockTrpcFetch({ 'model.mutate': () => ({ data: { seq: 2 } }) })
    loadForDomainRule({})
    renderPanel()
    await userEvent.type(logicalInput(), '아무이름')
    await userEvent.tab()
    await waitFor(() =>
      expect(useEditorStore.getState().model.columns['c1']!.logicalName).toBe('아무이름'),
    )
    expect(useEditorStore.getState().model.columns['c1']!.domainId).toBeNull()
  })

  // ⚠️ 이 규칙은 **물리명 빈칸 가드 안**에 있다. 가드를 없애 「항상」으로 넓히는 것은 제품 동작
  // 변경이라 사용자와 정해야 한다(naming.md 「알려진 한계」 의 「컬럼 도메인 자동 지정은 「물리명이 빌 때만」이다」).
  it('물리명이 이미 있으면 도메인을 채우지 않는다', async () => {
    mockTrpcFetch({ 'model.mutate': () => ({ data: { seq: 2 } }) })
    loadForDomainRule({ physicalName: 'KEEP_ME' })
    renderPanel()
    await userEvent.type(logicalInput(), '결제금액')
    await userEvent.tab()
    await waitFor(() =>
      expect(useEditorStore.getState().model.columns['c1']!.logicalName).toBe('결제금액'),
    )
    expect(useEditorStore.getState().model.columns['c1']!.domainId).toBeNull()
  })
})

describe('EditPanel — 테이블 물리명 미리보기', () => {
  const PID = '018f6b0e-0000-7000-8000-0000000000aa'
  /** 모델과 명명 규칙을 store 에 얹는다. namingRules 는 setLoaded 가 건드리지 않는다. */
  function load(m: ReturnType<typeof buildSampleModel>, rules: NamingRules) {
    useEditorStore.getState().setLoaded(m, 1, PID)
    useEditorStore.setState({ namingRules: rules })
    grantEditPermission()
  }
  function withAlias() {
    const m = buildSampleModel()
    m.tableGroups['g1'] = { ...m.tableGroups['g1']!, alias: 'MBR' }
    return m
  }

  it('템플릿이 있으면 조합 결과를 보여 준다', async () => {
    load(withAlias(), { ...DEFAULT_NAMING_RULES, tablePhysicalTemplate: 'TB_{그룹별칭}_{물리명}' })
    useEditorStore.getState().selectTables(['t2']) // t2 = MBR
    renderPanel()
    expect(await screen.findByText('물리 → TB_MBR_MBR')).toBeInTheDocument()
  })

  it('템플릿이 없으면 미리보기를 렌더하지 않는다', async () => {
    load(buildSampleModel(), DEFAULT_NAMING_RULES)
    useEditorStore.getState().selectTables(['t2'])
    renderPanel()
    await screen.findByLabelText(/테이블 물리명/)
    expect(screen.queryByText(/^(물리|논리) → /)).not.toBeInTheDocument()
  })

  // ⚠️ 컬럼에는 템플릿이 없다(범위 밖). NamePair 안에 넣으면 여기가 빨개진다.
  it('컬럼 물리명에는 미리보기가 없다', async () => {
    load(withAlias(), { ...DEFAULT_NAMING_RULES, tablePhysicalTemplate: 'TB_{그룹별칭}_{물리명}' })
    useEditorStore.getState().selectColumn('t2', 'c3', 'replace')
    renderPanel()
    // 컬럼마다 NamePair 가 있어 '물리명' 라벨은 여럿이다 — 존재만 확인한다.
    expect(await screen.findAllByLabelText(/^물리명\*?$/)).not.toHaveLength(0)
    expect(screen.getAllByText(/^(물리|논리) → /)).toHaveLength(1) // 테이블 것 하나뿐
  })

  it('논리 템플릿이 있으면 조합된 논리명을 보여 준다', async () => {
    const m = withAlias()
    m.tableGroups['g1'] = { ...m.tableGroups['g1']!, name: 'SALES' }
    load(m, { ...DEFAULT_NAMING_RULES, tableLogicalTemplate: '{그룹명}_{논리명}' })
    useEditorStore.getState().selectTables(['t2'])
    renderPanel()
    expect(await screen.findByText('논리 → SALES_회원')).toBeInTheDocument()
  })

  it('두 템플릿이 다 있으면 두 줄이 다 뜬다', async () => {
    const m = withAlias()
    m.tableGroups['g1'] = { ...m.tableGroups['g1']!, name: 'SALES' }
    load(m, {
      ...DEFAULT_NAMING_RULES,
      tablePhysicalTemplate: 'TB_{그룹별칭}_{물리명}',
      tableLogicalTemplate: '{그룹명}_{논리명}',
    })
    useEditorStore.getState().selectTables(['t2'])
    renderPanel()
    expect(await screen.findByText('물리 → TB_MBR_MBR')).toBeInTheDocument()
    expect(screen.getByText('논리 → SALES_회원')).toBeInTheDocument()
  })

  it('물리 템플릿만 있으면 논리 줄은 없다', async () => {
    load(withAlias(), { ...DEFAULT_NAMING_RULES, tablePhysicalTemplate: 'TB_{그룹별칭}_{물리명}' })
    useEditorStore.getState().selectTables(['t2'])
    renderPanel()
    await screen.findByText('물리 → TB_MBR_MBR')
    expect(screen.queryByText(/^논리 → /)).not.toBeInTheDocument()
  })
})

describe('EditPanel — 컬럼 압축 행', () => {
  const PROJECT = '018f6b0e-0000-7000-8000-0000000000aa'
  // t2 의 컬럼: c2 회원번호/MBR_NO(PK, order 0), c3 회원명/MBR_NM(order 1), c4 등급코드/GRD_CD(FK, order 2).
  function load(opts: { edit?: boolean } = {}) {
    useEditorStore.getState().setLoaded(buildSampleModel(), 1, PROJECT)
    if (opts.edit !== false) grantEditPermission()
    useEditorStore.getState().setViewMode('physical')
  }
  /** 컬럼 행의 펼침 버튼. 접근 이름에 이름이 들어 있다(같은 이름이 든 더보기 트리거는 메뉴 버튼이라 뺀다). */
  const rowButton = (name: string) => {
    const found = screen
      .getAllByRole('button', { name: new RegExp(name) })
      .filter((b) => !b.hasAttribute('aria-haspopup'))
    expect(found).toHaveLength(1)
    return found[0]!
  }
  const rowOf = (name: string) => rowButton(name).closest('li')!

  it('펼침은 store 의 컬럼 선택이다 — 캔버스에서 고른 컬럼만 상세 폼을 연다', () => {
    load()
    useEditorStore.getState().selectColumn('t2', 'c3', 'replace')
    renderPanel()

    expect(rowButton('MBR_NM')).toHaveAttribute('aria-expanded', 'true')
    expect(rowButton('MBR_NO')).toHaveAttribute('aria-expanded', 'false')
    expect(document.querySelector('[data-testid="col-c3-logical"]')).not.toBeNull()
    expect(document.querySelector('[data-testid="col-c2-logical"]')).toBeNull()
    expect(document.querySelector('[data-testid="col-c4-logical"]')).toBeNull()
  })

  it('테이블만 고르면 컬럼이 전부 접힌 압축 행이다', () => {
    load()
    useEditorStore.getState().select('t2')
    renderPanel()

    for (const n of ['MBR_NO', 'MBR_NM', 'GRD_CD'])
      expect(rowButton(n)).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByLabelText('타입')).toBeNull()
  })

  it('행 클릭은 캔버스 컬럼 클릭과 같은 선택 규약이다(replace · Cmd 토글 · Shift 범위)', async () => {
    load()
    useEditorStore.getState().select('t2')
    renderPanel()
    const user = userEvent.setup()

    await user.click(rowButton('MBR_NO'))
    expect(useEditorStore.getState().selectedColumnIds).toEqual(['c2'])
    expect(rowButton('MBR_NO')).toHaveAttribute('aria-expanded', 'true')

    await user.keyboard('{Meta>}')
    await user.click(rowButton('GRD_CD'))
    await user.keyboard('{/Meta}')
    expect(useEditorStore.getState().selectedColumnIds).toEqual(['c2', 'c4'])

    await user.click(rowButton('MBR_NO'))
    expect(useEditorStore.getState().selectedColumnIds).toEqual(['c2'])
    await user.keyboard('{Shift>}')
    await user.click(rowButton('GRD_CD'))
    await user.keyboard('{/Shift}')
    expect(useEditorStore.getState().selectedColumnIds).toEqual(['c2', 'c3', 'c4'])
    // 테이블 선택은 그대로다.
    expect(useEditorStore.getState().selectedTableIds).toEqual(['t2'])
  })

  it('「컬럼 추가」로 만든 컬럼은 바로 선택되어 펼쳐진다', async () => {
    mockTrpcFetch({ 'model.mutate': () => ({ data: { seq: 2 } }) })
    load()
    useEditorStore.getState().select('t2')
    renderPanel()

    await userEvent.click(screen.getByRole('button', { name: '컬럼 추가' }))
    const [id] = useEditorStore.getState().selectedColumnIds
    expect(id).toBeDefined()
    expect(useEditorStore.getState().model.columns[id!]?.tableId).toBe('t2')
    expect(document.querySelector(`[data-testid="col-${id}-logical"]`)).not.toBeNull()
  })

  it('행 표시 칸 — PK 는 기본 키, 관계의 자식 쪽은 외래 키 아이콘이다', () => {
    load()
    // c4(등급코드)에는 사전·구분자 경고가 붙어 경고 아이콘이 FK 보다 앞선다 — 경고가 없는 모양으로 바꾼다.
    const m = useEditorStore.getState().model
    const word = (id: string, logicalName: string, abbreviation: string) => ({
      id,
      logicalName,
      abbreviation,
      englishName: null,
      description: null,
      origin: null,
    })
    useEditorStore.getState().setLoaded(
      {
        ...m,
        words: { ...m.words, wg: word('wg', '등급', 'GRD'), wc: word('wc', '코드', 'CD') },
        // 논리명 구분자 규칙도 맞춘다(「단어 구분자가 없습니다」 경고).
        columns: { ...m.columns, c4: { ...m.columns['c4']!, logicalName: '등급_코드' } },
      },
      1,
      PROJECT,
    )
    useEditorStore.getState().select('t2')
    renderPanel()

    expect(within(rowOf('MBR_NO')).getByLabelText('기본 키')).toHaveClass('text-key-strong')
    expect(within(rowOf('GRD_CD')).getByLabelText('외래 키')).toHaveClass('text-ui-accent-text')
    expect(within(rowOf('MBR_NM')).queryByLabelText(/기본 키|외래 키/)).toBeNull()
  })

  it('부모 쪽 PK 컬럼에는 외래 키 아이콘이 없다', () => {
    load()
    useEditorStore.getState().select('t1')
    renderPanel()

    expect(within(rowOf('GRD_CD')).getByLabelText('기본 키')).toBeInTheDocument()
    expect(screen.queryByLabelText('외래 키')).toBeNull()
  })

  it('이름은 표시 모드를 따른다', () => {
    load()
    useEditorStore.getState().setViewMode('logical')
    useEditorStore.getState().select('t2')
    renderPanel()

    expect(rowButton('회원명')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /MBR_NM/ })).toBeNull()
  })

  it('더보기 메뉴의 위로·아래로가 순서를 바꾸고, 끝에서는 비활성이다', async () => {
    mockTrpcFetch({ 'model.mutate': () => ({ data: { seq: 2 } }) })
    load()
    useEditorStore.getState().select('t2')
    renderPanel()
    const order = () =>
      Object.values(useEditorStore.getState().model.columns)
        .filter((c) => c.tableId === 't2')
        .sort((a, b) => a.order - b.order)
        .map((c) => c.id)

    await openMenu(within(rowOf('MBR_NO')).getByRole('button', { name: /더보기$/ }))
    expect(screen.getByRole('menuitem', { name: '위로' })).toHaveAttribute('data-disabled')
    expect(screen.getByRole('menuitem', { name: '아래로' })).not.toHaveAttribute('data-disabled')
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())

    await openMenu(within(rowOf('GRD_CD')).getByRole('button', { name: /더보기$/ }))
    expect(screen.getByRole('menuitem', { name: '아래로' })).toHaveAttribute('data-disabled')
    await userEvent.click(screen.getByRole('menuitem', { name: '위로' }))
    await waitFor(() => expect(order()).toEqual(['c2', 'c4', 'c3']))
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())

    await openMenu(within(rowOf('MBR_NO')).getByRole('button', { name: /더보기$/ }))
    await userEvent.click(screen.getByRole('menuitem', { name: '아래로' }))
    await waitFor(() => expect(order()).toEqual(['c4', 'c2', 'c3']))
  })

  it('더보기 트리거의 접근 이름은 행이 보이는 이름으로 컬럼마다 다르다', () => {
    load()
    useEditorStore.getState().select('t2')
    renderPanel()

    const names = screen
      .getAllByRole('button', { name: /더보기$/ })
      .map((b) => b.getAttribute('aria-label'))
    expect(names).toEqual(['MBR_NO 더보기', 'MBR_NM 더보기', 'GRD_CD 더보기'])
    cleanup()
    useEditorStore.getState().setViewMode('logical')
    renderPanel()
    expect(screen.getByRole('button', { name: '회원명 더보기' })).toBeInTheDocument()
  })

  it('더보기 메뉴의 「컬럼 삭제」가 그 컬럼을 지운다', async () => {
    mockTrpcFetch({ 'model.mutate': () => ({ data: { seq: 2 } }) })
    load()
    useEditorStore.getState().select('t2')
    renderPanel()

    await openMenu(within(rowOf('MBR_NM')).getByRole('button', { name: /더보기$/ }))
    const del = screen.getByRole('menuitem', { name: '컬럼 삭제' })
    await userEvent.click(del)
    await waitFor(() => expect(useEditorStore.getState().model.columns['c3']).toBeUndefined())
    expect(useEditorStore.getState().model.columns['c2']).toBeDefined()
  })

  it('읽기 전용이면 더보기 버튼이 없고, 행은 펼칠 수 있다', async () => {
    load({ edit: false })
    useEditorStore.getState().select('t2')
    renderPanel()

    expect(screen.queryByRole('button', { name: /더보기$/ })).toBeNull()
    await userEvent.click(rowButton('MBR_NM'))
    expect(useEditorStore.getState().selectedColumnIds).toEqual(['c3'])
    expect(screen.getByDisplayValue('회원명')).toHaveAttribute('readonly')
  })

  it('PK·NN 은 aria-pressed 토글 버튼이고 누르면 컬럼이 바뀐다', async () => {
    mockTrpcFetch({ 'model.mutate': () => ({ data: { seq: 2 } }) })
    load()
    useEditorStore.getState().selectColumn('t2', 'c3', 'replace')
    renderPanel()

    const pk = screen.getByRole('button', { name: 'PK' })
    const nn = screen.getByRole('button', { name: 'NN' })
    expect(pk).toHaveAttribute('aria-pressed', 'false')
    expect(nn).toHaveAttribute('aria-pressed', 'true')

    await userEvent.click(pk)
    await waitFor(() => expect(useEditorStore.getState().model.columns['c3']!.isPk).toBe(true))
    await userEvent.click(nn)
    await waitFor(() => expect(useEditorStore.getState().model.columns['c3']!.nullable).toBe(true))
  })
})

describe('EditPanel — 빈 상태', () => {
  const PROJECT = '018f6b0e-0000-7000-8000-0000000000aa'
  const shortcutLabels = () =>
    within(screen.getByLabelText('단축키'))
      .getAllByRole('term')
      .map((t) => t.textContent)

  it('편집 가능하면 「테이블 추가」와 편집 단축키를 보인다', () => {
    useEditorStore.getState().setLoaded(buildSampleModel(), 1, PROJECT)
    grantEditPermission()
    renderPanel()

    expect(screen.getByRole('button', { name: '테이블 추가' })).toBeInTheDocument()
    expect(shortcutLabels()).toEqual([
      '복사',
      '잘라내기',
      '붙여넣기',
      '선택 삭제',
      '실행 취소',
      '다시 실행',
    ])
    expect(screen.queryByText('읽기 전용으로 열려 있습니다')).toBeNull()
  })

  it('「테이블 추가」는 하단 바와 같이 테이블을 만들고 고른다', async () => {
    mockTrpcFetch({ 'model.mutate': () => ({ data: { seq: 2 } }) })
    useEditorStore.getState().setLoaded(buildSampleModel(), 1, PROJECT)
    grantEditPermission()
    useEditorStore.getState().enterGroupView('g1')
    renderPanel()

    await userEvent.click(screen.getByRole('button', { name: '테이블 추가' }))
    const [id] = useEditorStore.getState().selectedTableIds
    expect(id).toBeDefined()
    expect(useEditorStore.getState().model.tables[id!]).toBeDefined()
    // 그룹 뷰에서는 활성 그룹에 배정된다 — 하단 바와 같은 함수(useAddTable)라서다.
    expect(useEditorStore.getState().model.tables[id!]!.groupId).toBe('g1')
  })

  it('읽기 전용이면 안내를 앞세우고 버튼·편집 단축키를 뺀다', () => {
    useEditorStore.getState().setLoaded(buildSampleModel(), 1, PROJECT)
    // grantEditPermission 을 부르지 않는다 — Viewer 상태.
    renderPanel()

    const notice = screen.getByText('읽기 전용으로 열려 있습니다')
    const heading = screen.getByRole('heading', { name: '선택한 테이블이 없습니다' })
    expect(notice.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.queryByRole('button', { name: '테이블 추가' })).toBeNull()
    expect(shortcutLabels()).toEqual(['복사'])
  })
})
