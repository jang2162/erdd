import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ReactFlowProvider } from '@xyflow/react'
import { TableNode } from './table-node.js'

afterEach(() => {
  cleanup()
})

// TableNode는 좌/우 연결 Handle을 렌더하므로 React Flow 컨텍스트가 필요하다.
function renderNode(data: Parameters<typeof TableNode>[0]['data']) {
  return render(
    <ReactFlowProvider>
      <TableNode data={data} />
    </ReactFlowProvider>,
  )
}

const DATA = {
  table: {
    id: 't1',
    logicalName: '회원',
    physicalName: 'MBR',
    comment: null,
    groupId: null,
    position: { x: 0, y: 0 },
    groupPosition: null,
    custom: {},
  },
  columns: [
    {
      id: 'c1',
      tableId: 't1',
      logicalName: '회원번호',
      physicalName: 'MBR_NO',
      type: 'BIGINT',
      isPk: true,
      autoIncrement: true,
      nullable: false,
      defaultValue: null,
      order: 0,
      comment: null,
      domainId: null,
      custom: {},
    },
    {
      id: 'c2',
      tableId: 't1',
      logicalName: '회원명',
      physicalName: 'MBR_NM',
      type: 'VARCHAR(100)',
      isPk: false,
      autoIncrement: false,
      nullable: true,
      defaultValue: null,
      order: 1,
      comment: null,
      domainId: null,
      custom: {},
    },
  ],
  selected: false,
}

describe('TableNode', () => {
  it('shows physical names in physical mode', () => {
    renderNode({ ...DATA, viewMode: 'physical' })
    expect(screen.getByText('MBR')).toBeInTheDocument()
    expect(screen.getByText('MBR_NO')).toBeInTheDocument()
    expect(screen.getByText('VARCHAR(100)')).toBeInTheDocument()
  })

  it('shows logical names in logical mode', () => {
    renderNode({ ...DATA, viewMode: 'logical' })
    expect(screen.getByText('회원')).toBeInTheDocument()
    expect(screen.getByText('회원번호')).toBeInTheDocument()
  })

  it('shows both names in mixed mode and marks the PK column', () => {
    renderNode({ ...DATA, viewMode: 'mixed' })
    expect(screen.getByText('MBR')).toBeInTheDocument()
    expect(screen.getByText('회원')).toBeInTheDocument()
    // PK 컬럼은 접근성 레이블로 표시
    expect(screen.getByLabelText('기본 키')).toBeInTheDocument()
  })
})

describe('TableNode — 키·경고·NN·그룹 표시', () => {
  const warn = (entityId: string) => ({
    kind: 'required-empty' as const,
    scope: 'column' as const,
    entityId,
    tableId: 't1',
    severity: 'warning' as const,
    message: '물리명이 비어 있습니다',
  })

  it('PK 아이콘은 key-strong 이고 경고 색을 쓰지 않는다', () => {
    renderNode({ ...DATA, viewMode: 'physical' })
    const key = screen.getByLabelText('기본 키')
    expect(key).toHaveClass('text-key-strong')
    expect(key).not.toHaveClass('text-ui-warn-text')
  })

  it('컬럼 경고가 있는 행은 warning 배경이고 경고 아이콘이 키 자리에 선다', () => {
    renderNode({ ...DATA, viewMode: 'physical', columnWarnings: { c2: [warn('c2')] } })
    const mark = screen.getByLabelText(/^컬럼 경고 1건/)
    expect(mark.querySelector('svg')).toHaveClass('text-ui-warn-text')
    const row = screen.getByText('MBR_NM').closest('li')!
    expect(row).toHaveClass('bg-ui-warn-soft')
    // 키 자리(행의 첫 칸) 안에 있다 — 행 끝이 아니다.
    expect(row.firstElementChild!.contains(mark)).toBe(true)
    expect(screen.getByText('MBR_NO').closest('li')).not.toHaveClass('bg-ui-warn-soft')
  })

  it('PK 행에 경고가 있으면 키 아이콘을 지키고 경고는 행 배경과 칸 이름으로 전한다', () => {
    renderNode({ ...DATA, viewMode: 'physical', columnWarnings: { c1: [warn('c1')] } })
    const row = screen.getByText('MBR_NO').closest('li')!
    expect(row).toHaveClass('bg-ui-warn-soft')
    expect(screen.getByLabelText('기본 키')).toHaveClass('text-key-strong')
    const mark = screen.getByLabelText(/^컬럼 경고 1건/)
    expect(mark.contains(screen.getByLabelText('기본 키'))).toBe(true)
  })

  it('FK 행에 경고가 있으면 경고 아이콘이 앞선다', () => {
    renderNode({
      ...DATA,
      viewMode: 'physical',
      fkColumnIds: ['c2'],
      columnWarnings: { c2: [warn('c2')] },
    })
    expect(screen.queryByLabelText('외래 키')).toBeNull()
    expect(screen.getByLabelText(/^컬럼 경고 1건/).querySelector('svg')).toHaveClass(
      'text-ui-warn-text',
    )
  })

  it('테이블 경고 배지는 warning 알약이고 11px 이상이다', () => {
    renderNode({ ...DATA, viewMode: 'physical', tableWarnings: [warn('c2')] })
    const badge = screen.getByLabelText(/^경고 1건/)
    expect(badge).toHaveClass(
      'bg-ui-warn-soft',
      'text-ui-warn-text',
      'border-ui-warn-text/40',
      'rounded-full',
    )
    expect(badge.className).not.toMatch(/text-key\b/)
    expect(badge.className).not.toMatch(/text-\[(9|10)px\]/)
  })

  it('노드 안에 9·10px 글자가 없다', () => {
    const { container } = renderNode({
      ...DATA,
      viewMode: 'mixed',
      tableWarnings: [warn('c2')],
      peers: [{ userId: 'u2', name: '동료', color: '#DB2777' }],
    })
    expect(container.innerHTML).not.toMatch(/text-\[(9|10)px\]/)
  })

  it('NN 은 칩이고, NN 이 아닌 행은 같은 자리를 비워 둔다', () => {
    renderNode({ ...DATA, viewMode: 'physical' })
    const [nn, empty] = screen.getAllByText('NN')
    // c1 은 NOT NULL, c2 는 nullable — 두 행 모두 칩 자리가 있고 c2 쪽만 보이지 않는다.
    expect(nn!.closest('li')).toHaveTextContent('MBR_NO')
    expect(nn).toHaveClass('border', 'font-mono')
    expect(nn).not.toHaveClass('invisible')
    expect(empty!.closest('li')).toHaveTextContent('MBR_NM')
    expect(empty).toHaveClass('invisible')
    expect(empty).toHaveAttribute('aria-hidden', 'true')
  })

  it('FK 컬럼에 외래 키 아이콘을 그린다 — PK 이면서 FK 면 키 아이콘이다', () => {
    renderNode({ ...DATA, viewMode: 'physical', fkColumnIds: ['c1', 'c2'] })
    const fk = screen.getByLabelText('외래 키')
    expect(fk.closest('li')).toHaveTextContent('MBR_NM')
    expect(fk).toHaveClass('text-ui-accent-text')
    expect(screen.getAllByLabelText('외래 키')).toHaveLength(1)
    expect(screen.getByLabelText('기본 키').closest('li')).toHaveTextContent('MBR_NO')
  })

  it('FK 가 아니면 외래 키 아이콘이 없다', () => {
    renderNode({ ...DATA, viewMode: 'physical' })
    expect(screen.queryByLabelText('외래 키')).not.toBeInTheDocument()
  })

  it('소속 그룹 색이 있으면 헤더 위에 띠를 그리고, 없으면 그리지 않는다', () => {
    renderNode({ ...DATA, viewMode: 'physical', groupColor: '#3f7fd8' })
    expect(screen.getByTestId('group-band')).toHaveStyle({ background: '#3f7fd8' })
    cleanup()
    renderNode({ ...DATA, viewMode: 'physical', groupColor: null })
    expect(screen.queryByTestId('group-band')).not.toBeInTheDocument()
  })

  it('구분선은 마지막 PK 행 아래에만 있다', () => {
    renderNode({ ...DATA, viewMode: 'physical' })
    expect(screen.getByText('MBR_NO').closest('li')).toHaveClass('border-b')
    expect(screen.getByText('MBR_NM').closest('li')).not.toHaveClass('border-b')
    expect(screen.getByText('MBR_NO').closest('ul')).not.toHaveClass('divide-y')
  })

  it('혼합 모드 헤더는 물리명 한 줄, 논리명 둘째 줄이다', () => {
    renderNode({ ...DATA, viewMode: 'mixed' })
    const phys = screen.getByText('MBR')
    const logi = screen.getByText('회원')
    expect(phys).toHaveClass('font-mono', 'font-bold')
    expect(logi).toHaveClass('text-[11px]', 'text-ui-muted')
    // 둘은 같은 줄(flex 행)이 아니다 — 논리명은 물리명 줄의 형제가 아니라 그 다음 줄이다.
    expect(phys.parentElement!.contains(logi)).toBe(false)
  })
})

describe('peer 선택 하이라이트', () => {
  it('peer가 선택한 테이블에 참여자 이름 라벨을 그린다', () => {
    renderNode({
      ...DATA,
      viewMode: 'physical',
      peers: [{ userId: 'u2', name: '동료', color: '#DB2777' }],
    })
    expect(screen.getByText('동료')).toBeInTheDocument()
  })

  it('peer가 없으면 라벨을 그리지 않는다(회귀)', () => {
    renderNode({ ...DATA, viewMode: 'physical' })
    expect(screen.queryByText('동료')).not.toBeInTheDocument()
  })
})

// DATA 픽스처의 c1 = 회원번호/MBR_NO(order 0, isPk), c2 = 회원명/MBR_NM(order 1).
// ⚠️ 아래 단언의 대상은 c1이다(c2가 아니다).
describe('컬럼 클릭 → 선택', () => {
  it('컬럼을 클릭하면 replace 모드로 콜백이 불린다', async () => {
    const onColumnClick = vi.fn()
    renderNode({ ...DATA, viewMode: 'physical', onColumnClick })
    await userEvent.click(screen.getByRole('button', { name: /회원번호|MBR_NO/ }))
    expect(onColumnClick).toHaveBeenCalledWith('c1', 'replace')
  })

  it('Cmd/Ctrl+클릭은 toggle 모드다', async () => {
    // ⚠️ held-key 상태는 userEvent 인스턴스에 귀속된다 — 최상위 userEvent.keyboard/click을
    // 따로 호출하면 각각 별도 세션이 생겨 Meta가 눌린 채로 넘어가지 않는다(mode가 'replace'로
    // 관찰된다). setup()으로 만든 단일 인스턴스를 재사용한다.
    const user = userEvent.setup()
    const onColumnClick = vi.fn()
    renderNode({ ...DATA, viewMode: 'physical', onColumnClick })
    await user.keyboard('{Meta>}')
    await user.click(screen.getByRole('button', { name: /회원번호|MBR_NO/ }))
    await user.keyboard('{/Meta}')
    expect(onColumnClick).toHaveBeenCalledWith('c1', 'toggle')
  })

  it('Shift+클릭은 range 모드다', async () => {
    // 위와 같은 이유로 단일 userEvent 인스턴스를 재사용한다.
    const user = userEvent.setup()
    const onColumnClick = vi.fn()
    renderNode({ ...DATA, viewMode: 'physical', onColumnClick })
    await user.keyboard('{Shift>}')
    await user.click(screen.getByRole('button', { name: /회원번호|MBR_NO/ }))
    await user.keyboard('{/Shift}')
    expect(onColumnClick).toHaveBeenCalledWith('c1', 'range')
  })

  it('선택된 컬럼에 aria-selected가 붙는다', () => {
    renderNode({ ...DATA, viewMode: 'physical', selectedColumnIds: ['c1'] })
    const row = screen.getByRole('button', { name: /회원번호|MBR_NO/ })
    expect(row).toHaveAttribute('aria-selected', 'true')
  })

  it('선택되지 않은 컬럼에는 aria-selected가 false다', () => {
    renderNode({ ...DATA, viewMode: 'physical', selectedColumnIds: [] })
    const row = screen.getByRole('button', { name: /회원번호|MBR_NO/ })
    expect(row).toHaveAttribute('aria-selected', 'false')
  })
})

describe('TableNode — 앵커 핸들과 합성 행', () => {
  const handleIds = (c: HTMLElement) =>
    [...c.querySelectorAll('[data-handleid]')].map((el) => el.getAttribute('data-handleid'))

  it('단일 앵커 컬럼 행에 좌·우 핸들이 붙는다', () => {
    const { container } = renderNode({
      ...DATA,
      viewMode: 'physical',
      anchors: [{ key: 'c:c1', columnIds: ['c1'] }],
    })
    expect(handleIds(container)).toEqual(expect.arrayContaining(['l:c:c1', 'r:c:c1']))
  })

  it('앵커가 아닌 컬럼에는 핸들이 없다', () => {
    const { container } = renderNode({
      ...DATA,
      viewMode: 'physical',
      anchors: [{ key: 'c:c1', columnIds: ['c1'] }],
    })
    expect(handleIds(container)).not.toContain('l:c:c2')
  })

  it('기존 중앙 핸들은 그대로 남는다', () => {
    // 드래그 연결의 시작점이자 폴백 자리다 — 없어지면 관계를 만들 수 없다.
    const { container } = renderNode({ ...DATA, viewMode: 'physical', anchors: [] })
    expect(handleIds(container)).toEqual(expect.arrayContaining(['l', 'r']))
  })

  it('복합 앵커는 컬럼 목록 맨 아래에 합성 행으로 렌더된다', () => {
    const { container } = renderNode({
      ...DATA,
      viewMode: 'physical',
      anchors: [{ key: 's:c1+c2', columnIds: ['c1', 'c2'] }],
    })
    expect(screen.getByText('(MBR_NO, MBR_NM)')).toBeInTheDocument()
    expect(handleIds(container)).toEqual(expect.arrayContaining(['l:s:c1+c2', 'r:s:c1+c2']))
    // 맨 아래여야 한다 — 컬럼 행보다 뒤에 온다.
    const items = [...container.querySelectorAll('li')].map((el) => el.textContent ?? '')
    expect(items.at(-1)).toContain('(MBR_NO, MBR_NM)')
  })

  it('합성 행 라벨은 논리 모드에서 논리명을 쓴다', () => {
    renderNode({
      ...DATA,
      viewMode: 'logical',
      anchors: [{ key: 's:c1+c2', columnIds: ['c1', 'c2'] }],
    })
    expect(screen.getByText('(회원번호, 회원명)')).toBeInTheDocument()
  })

  it('혼합 모드에서 합성 행은 물리명만 쓴다', () => {
    // 컬럼 2~3개의 논리명·물리명을 한 줄에 다 넣으면 노드가 과하게 넓어진다.
    renderNode({
      ...DATA,
      viewMode: 'mixed',
      anchors: [{ key: 's:c1+c2', columnIds: ['c1', 'c2'] }],
    })
    expect(screen.getByText('(MBR_NO, MBR_NM)')).toBeInTheDocument()
    expect(screen.queryByText('(회원번호, 회원명)')).not.toBeInTheDocument()
  })

  it('합성 행을 클릭해도 컬럼 선택이 일어나지 않는다', async () => {
    const onColumnClick = vi.fn()
    renderNode({
      ...DATA,
      viewMode: 'physical',
      onColumnClick,
      anchors: [{ key: 's:c1+c2', columnIds: ['c1', 'c2'] }],
    })
    await userEvent.click(screen.getByText('(MBR_NO, MBR_NM)'))
    expect(onColumnClick).not.toHaveBeenCalled()
  })

  it('앵커를 주지 않아도 렌더된다', () => {
    // anchors 는 optional 이다 — 이 컴포넌트를 직접 렌더하는 기존 테스트들이 깨지면 안 된다.
    const { container } = renderNode({ ...DATA, viewMode: 'physical' })
    expect(handleIds(container)).toEqual(['l', 'r'])
  })
})
