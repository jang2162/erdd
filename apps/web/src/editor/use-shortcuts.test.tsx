import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { useState, type ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createTRPCClient, httpBatchLink } from '@trpc/client'
import { Dialog, UIProvider } from '@develma/ui'
import { toast } from '@/lib/toast'
import { TRPCProvider } from '@/lib/trpc'
import type { AppRouter } from '@erdd/server/src/router.js'
import { buildSampleModel } from '@erdd/core/src/testing/fixtures.js'
import { grantEditPermission } from '@/testing/editor-store'
import { mockTrpcFetch } from '@/testing/trpc-mock'
import { useEditorStore } from './store.js'
import { serializeColumns, serializeTables } from './clipboard.js'
import { useEditorShortcuts } from './use-shortcuts.js'
import { BulkDeleteDialog } from './bulk-panel.js'

const PROJECT_ID = '018f6b0e-0000-7000-8000-0000000000aa'

/**
 * 다이얼로그는 **실제 컴포넌트**(`@develma/ui` 의 `Dialog`)를 쓴다. `role="dialog"`를
 * 손으로 붙인 가짜 div로 시험하면 "실제 다이얼로그가 그 표식을 내는가"가 검증되지 않는다.
 * `<pre>`는 ExportDialog의 DDL 미리보기를 흉내낸 것이다 — 그 텍스트를 골라 Cmd+C 하는 것이
 * 이 가드가 지키려는 시나리오다.
 */
function Harness({ withDialog = false }: { withDialog?: boolean }) {
  const [open, setOpen] = useState(false)
  // Canvas와 같은 구성이다 — 훅은 확인 대상만 돌려주고 다이얼로그는 호출부가 그린다.
  // 여기서 그리지 않으면 다중 삭제의 확인 경로가 테스트에서만 사라져 계약이 헐거워진다.
  const del = useEditorShortcuts({ projectId: PROJECT_ID })
  return (
    <>
      <BulkDeleteDialog
        projectId={PROJECT_ID}
        ids={del.confirmingIds}
        open={del.confirmingIds.length > 0}
        onOpenChange={(v) => {
          if (!v) del.closeConfirm()
        }}
      />
      <input aria-label="텍스트" />
      {withDialog && (
        <>
          <button onClick={() => setOpen(true)}>내보내기</button>
          <Dialog title="내보내기 설정" isOpen={open} onOpenChange={setOpen} isDismissable>
            <pre>CREATE TABLE MBR (...)</pre>
          </Dialog>
        </>
      )}
    </>
  )
}

// 실제 렌더에는 trpc provider가 필요하다 — edit-panel.test.tsx의 renderPanel과 같은 wrapper다.
// useModelMutation → useTRPC가 컨텍스트를 요구하므로 wrapper 없이 렌더하면 훅이 던진다.
function renderHarness(props: { withDialog?: boolean } = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const trpcClient = createTRPCClient<AppRouter>({ links: [httpBatchLink({ url: '/trpc' })] })
  const w = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <TRPCProvider trpcClient={trpcClient} queryClient={queryClient}>
        <UIProvider>{children}</UIProvider>
      </TRPCProvider>
    </QueryClientProvider>
  )
  return render(<Harness {...props} />, { wrapper: w })
}

/** 다이얼로그를 실제로 열고, 열렸음을 DOM 표식으로 확인한다. */
function openDialog() {
  fireEvent.click(screen.getByRole('button', { name: '내보내기' }))
  expect(document.querySelector('[role="dialog"]')).not.toBeNull()
}

/**
 * `model.mutate` **프로시저 호출 수**를 센다. fetch 호출 수가 아니다 — httpBatchLink는 같은 틱의
 * 호출을 `/trpc/model.mutate,model.mutate` 한 요청으로 묶을 수 있어서, fetch를 세면 mutation
 * 2건이 1건으로 보인다. mockTrpcFetch가 경로를 쪼개는 방식(`pathname` → `split(',')`)과 똑같이
 * 쪼개서 `model.mutate`만 센다.
 */
function countModelMutate(fetchMock: { mock: { calls: unknown[][] } }): number {
  return fetchMock.mock.calls.reduce((n, call) => {
    const path = new URL(String(call[0]), 'http://localhost').pathname.replace(/^\/trpc\//, '')
    return n + path.split(',').filter((p) => p === 'model.mutate').length
  }, 0)
}

/**
 * seq를 매번 올리는 model.mutate 목. 실제 서버는 revision마다 seq를 1씩 올린다.
 * 고정 seq를 쓰면 두 번째 mutation이 `seq !== seqBefore + 1` 분기(남의 revision이 끼어든 경우)로
 * 새어 resync를 타므로, "단일 mutation인가"를 undoStack으로 재는 단언이 무력해진다.
 */
function mockModelMutate() {
  let seq = 1
  return mockTrpcFetch({ 'model.mutate': () => ({ data: { seq: ++seq } }) })
}

/**
 * 브라우저가 하는 대로 키를 누르고 그 이벤트를 낸다. `menu` 는 키 없이 오는 것(오른쪽 클릭, 메뉴 막대)이고,
 * `blocked` 는 클립보드에 싣지 못하게 막힌 것이다. 실제 클립보드는 건드리지 않는다.
 */
function press(
  key: 'c' | 'x',
  { menu = false, blocked = false }: { menu?: boolean; blocked?: boolean } = {},
) {
  const target = document.activeElement ?? document.body
  if (!menu) fireEvent.keyDown(target, { key, metaKey: true })
  let text = ''
  const e = new Event(key === 'c' ? 'copy' : 'cut', { bubbles: true, cancelable: true })
  Object.defineProperty(e, 'clipboardData', {
    value: {
      setData: (_type: string, value: string) => {
        if (!blocked) text = value
      },
      getData: () => text,
    },
  })
  target.dispatchEvent(e)
  return { copied: text === '' ? null : JSON.parse(text), taken: e.defaultPrevented }
}

/** 화면의 글을 마우스로 고른 것처럼 한다. */
function selectText() {
  const p = document.body.appendChild(document.createElement('p'))
  p.textContent = '고른 글'
  document.getSelection()!.selectAllChildren(p)
  return () => p.remove()
}

beforeEach(() => {
  useEditorStore.getState().reset()
  useEditorStore.getState().setLoaded(buildSampleModel(), 1, PROJECT_ID)
  grantEditPermission()
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  useEditorStore.getState().reset()
})

describe('useEditorShortcuts', () => {
  it('테이블을 선택하고 Cmd+C를 누르면 클립보드에 tables 페이로드가 쓰인다', () => {
    useEditorStore.getState().select('t2')
    renderHarness()
    const { copied: payload } = press('c')
    expect(payload.__erdd).toBe(1)
    expect(payload.kind).toBe('tables')
  })

  it('컬럼이 선택돼 있으면 columns 페이로드가 쓰인다', () => {
    useEditorStore.getState().selectColumn('t2', 'c2', 'replace')
    renderHarness()
    const { copied: payload } = press('c')
    expect(payload.kind).toBe('columns')
    expect(payload.columns).toHaveLength(1)
  })

  // ⚠️ 이 가드가 회귀하면 텍스트를 치는 중 Delete가 테이블을 지운다. 유일한 방어선이다.
  it('입력란에 포커스가 있으면 아무 동작도 하지 않는다', async () => {
    useEditorStore.getState().select('t2')
    renderHarness()
    const input = document.querySelector('input')!
    input.focus()
    for (const key of ['c', 'x'] as const)
      expect(press(key)).toEqual({ copied: null, taken: false })
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }))
    await new Promise((r) => setTimeout(r, 0))
    expect(useEditorStore.getState().model.tables['t2']).toBeDefined()
  })

  // ⚠️ 붙여넣기 쪽 가드. 입력란에 붙여넣은 텍스트가 모델 변경으로 새면 안 된다.
  it('입력란에 포커스가 있으면 붙여넣기가 모델을 바꾸지 않는다', async () => {
    const payload = serializeColumns(buildSampleModel(), ['c2'])
    useEditorStore.getState().select('t1')
    renderHarness()
    const input = document.querySelector('input')!
    input.focus()
    const before = Object.keys(useEditorStore.getState().model.columns).length
    const e = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent
    Object.defineProperty(e, 'clipboardData', { value: { getData: () => JSON.stringify(payload) } })
    input.dispatchEvent(e)
    await new Promise((r) => setTimeout(r, 0))
    expect(Object.keys(useEditorStore.getState().model.columns)).toHaveLength(before)
    expect(e.defaultPrevented).toBe(false)
  })

  it('Delete는 선택된 테이블을 지운다', async () => {
    mockTrpcFetch({ 'model.mutate': () => ({ data: { seq: 2 } }) })
    useEditorStore.getState().select('t2')
    renderHarness()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }))
    await waitFor(() => expect(useEditorStore.getState().model.tables['t2']).toBeUndefined())
  })

  it('컬럼이 선택돼 있으면 Delete가 컬럼만 지운다', async () => {
    mockTrpcFetch({ 'model.mutate': () => ({ data: { seq: 2 } }) })
    useEditorStore.getState().selectColumn('t2', 'c3', 'replace')
    renderHarness()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }))
    await waitFor(() => expect(useEditorStore.getState().model.columns['c3']).toBeUndefined())
    expect(useEditorStore.getState().model.tables['t2']).toBeDefined()
  })

  // ⚠️ 컬럼을 지운 뒤 선택 잔재가 남으면 모델에 없는 컬럼 id가 selectedColumnIds에 남고,
  // 이어지는 Cmd+C가 `{"kind":"columns","columns":[]}` 빈 페이로드로 **시스템 클립보드를 덮는다**.
  // 사용자는 테이블을 복사한 줄 안다. 컬럼 선택만 비우고 보던 테이블 선택은 유지해야 한다.
  it('컬럼을 Delete하면 컬럼 선택만 비우고 테이블 선택은 유지한다', async () => {
    mockModelMutate()
    useEditorStore.getState().selectColumn('t2', 'c3', 'replace')
    renderHarness()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }))
    await waitFor(() => expect(useEditorStore.getState().model.columns['c3']).toBeUndefined())

    expect(useEditorStore.getState().selectedColumnIds).toEqual([])
    expect(useEditorStore.getState().selectedTableIds).toEqual(['t2'])

    // 잔재가 남았는지를 사용자가 실제로 겪는 결과로 확인한다 — 다음 Cmd+C가 무엇을 쓰는가.
    const { copied: payload } = press('c')
    expect(payload.kind).toBe('tables')
    expect(payload.tables).toHaveLength(1)
  })

  it('paste 이벤트로 컬럼을 붙여넣는다', async () => {
    mockTrpcFetch({ 'model.mutate': () => ({ data: { seq: 2 } }) })
    const payload = serializeColumns(buildSampleModel(), ['c2'])
    useEditorStore.getState().select('t1')
    renderHarness()
    const e = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent
    Object.defineProperty(e, 'clipboardData', {
      value: { getData: () => JSON.stringify(payload) },
    })
    document.dispatchEvent(e)
    await waitFor(() => {
      const cols = Object.values(useEditorStore.getState().model.columns).filter(
        (c) => c.tableId === 't1',
      )
      expect(cols).toHaveLength(2)
    })
  })

  it('__erdd가 아닌 텍스트를 붙여넣으면 아무 일도 없다', async () => {
    useEditorStore.getState().select('t1')
    renderHarness()
    const before = Object.keys(useEditorStore.getState().model.columns).length
    const e = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent
    Object.defineProperty(e, 'clipboardData', { value: { getData: () => '그냥 텍스트' } })
    document.dispatchEvent(e)
    await new Promise((r) => setTimeout(r, 0))
    expect(Object.keys(useEditorStore.getState().model.columns)).toHaveLength(before)
    // 남의 텍스트는 브라우저 기본 동작에 그대로 넘긴다 — preventDefault를 부르지 않는다.
    // (모델이 안 바뀐 것만 보면 `if (!payload) return`을 지워도 단언은 통과한다. 그때 나는
    //  것은 null 역참조 예외뿐이라 "테스트 실패"가 아니라 "unhandled error"로 새므로,
    //  이 단언이 그 계약을 단언 수준에서 붙잡는다.)
    expect(e.defaultPrevented).toBe(false)
  })

  // ⚠️ 다이얼로그가 열려 있으면 단축키는 전부 브라우저 기본 동작에 넘긴다.
  // project.tsx는 Canvas와 다이얼로그 8개를 상시 마운트하고 열린 Dialog는 임의 keydown을
  // 막지 않으므로, 이 가드가 없으면 아래 두 사고가 실제로 난다.
  it('다이얼로그가 열려 있으면 Cmd+C가 클립보드를 건드리지 않는다', () => {
    useEditorStore.getState().select('t2')
    renderHarness({ withDialog: true })
    openDialog()
    // 다이얼로그 안의 DDL 미리보기 텍스트를 골라 Cmd+C 하는 상황. 훅이 가로채면
    // 사용자가 복사하려던 DDL 대신 ERDD JSON이 클립보드에 덮인다.
    for (const key of ['c', 'x'] as const)
      expect(press(key)).toEqual({ copied: null, taken: false })
  })

  it('메뉴가 열려 있으면 복사와 잘라내기를 브라우저에 맡긴다', async () => {
    const fetchMock = mockModelMutate()
    useEditorStore.getState().select('t2')
    renderHarness()
    const menu = document.body.appendChild(document.createElement('div'))
    menu.setAttribute('role', 'menu')
    try {
      for (const key of ['c', 'x'] as const)
        expect(press(key)).toEqual({ copied: null, taken: false })
      await new Promise((r) => setTimeout(r, 0))
      expect(countModelMutate(fetchMock)).toBe(0)
    } finally {
      menu.remove()
    }
  })

  it('다이얼로그가 열려 있으면 Delete가 선택된 테이블을 지우지 않는다', async () => {
    mockModelMutate()
    useEditorStore.getState().select('t2')
    renderHarness({ withDialog: true })
    openDialog()
    // 포커스가 입력란이 아니라 DialogContent·닫기 버튼에 있을 때다 — isTypingTarget으로는
    // 걸러지지 않으므로 다이얼로그 가드만이 모달 뒤의 테이블을 지킨다.
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }))
    await new Promise((r) => setTimeout(r, 0))
    expect(useEditorStore.getState().model.tables['t2']).toBeDefined()
  })

  /*
   * 다중 삭제는 진입점이 몇 개든 확인을 거친다 — 단축키도 예외가 아니다.
   * 실시간으로 남의 화면에도 즉시 반영되는 파괴적 동작이고, 잘못 선택한 채 누르는 것이 다중
   * 선택에서 훨씬 쉽다. 확인 뒤에는 **Revision 1건 · undo 1회**여야 한다.
   */
  it('테이블 2개를 선택하고 Delete하면 바로 지우지 않고 확인을 요구한다', async () => {
    const calls: unknown[] = []
    mockTrpcFetch({
      'model.mutate': (input) => {
        calls.push(input)
        return { data: { seq: 2 } }
      },
    })
    useEditorStore.getState().selectTables(['t1', 't2'])
    renderHarness()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }))

    await waitFor(() => expect(screen.getByRole('alertdialog')).toBeInTheDocument())
    expect(screen.getByText(/관계 1개, 컬럼 \d+개.*도 삭제됩니다/)).toBeInTheDocument()
    expect(calls).toHaveLength(0)
    expect(useEditorStore.getState().model.tables['t1']).toBeDefined()
  })

  it('확인하면 mutation 1건으로 둘 다 지워진다', async () => {
    const fetchMock = mockModelMutate()
    useEditorStore.getState().selectTables(['t1', 't2'])
    renderHarness()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }))
    await waitFor(() => expect(screen.getByRole('alertdialog')).toBeInTheDocument())

    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: '삭제' }))

    await waitFor(() => {
      expect(useEditorStore.getState().model.tables['t1']).toBeUndefined()
      expect(useEditorStore.getState().model.tables['t2']).toBeUndefined()
    })
    expect(countModelMutate(fetchMock)).toBe(1)
    expect(useEditorStore.getState().undoStack).toHaveLength(1)
  })

  /*
   * 단축키로 연 다이얼로그는 **키보드만으로** 빠져나갈 수 있어야 한다. 마우스를 쓰지 않고 Delete를
   * 누른 사용자가 확인 창에 갇히면 그 자체가 접근성 결함이다. Esc는 ui 의 창이 처리하고,
   * 확인은 Tab으로 버튼에 닿아 Enter/Space로 누른다(파괴적 동작이라 삭제 버튼에 autoFocus를
   * 주지 않는다 — Delete 연타가 곧바로 삭제로 이어지면 확인 다이얼로그를 둔 뜻이 없어진다).
   */
  it('Esc로 취소된다 — 아무것도 지워지지 않는다', async () => {
    const calls: unknown[] = []
    mockTrpcFetch({
      'model.mutate': (input) => {
        calls.push(input)
        return { data: { seq: 2 } }
      },
    })
    useEditorStore.getState().selectTables(['t1', 't2'])
    renderHarness()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }))
    await waitFor(() => expect(screen.getByRole('alertdialog')).toBeInTheDocument())

    fireEvent.keyDown(screen.getByRole('alertdialog'), { key: 'Escape' })

    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(calls).toHaveLength(0)
    expect(useEditorStore.getState().model.tables['t1']).toBeDefined()
    expect(useEditorStore.getState().model.tables['t2']).toBeDefined()
  })

  it('키보드만으로 확인할 수 있다 — 삭제 버튼에 포커스가 닿고 Enter가 먹는다', async () => {
    const fetchMock = mockModelMutate()
    useEditorStore.getState().selectTables(['t1', 't2'])
    renderHarness()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }))
    await waitFor(() => expect(screen.getByRole('alertdialog')).toBeInTheDocument())

    const confirm = within(screen.getByRole('alertdialog')).getByRole('button', { name: '삭제' })
    confirm.focus()
    expect(confirm).toHaveFocus()
    // 네이티브 <button>은 포커스된 상태의 Enter를 click으로 바꾼다(jsdom은 그 변환을 하지 않아
    // keyboard 이벤트만으로는 눌리지 않으므로, 포커스 가능성까지 확인한 뒤 click으로 잇는다).
    fireEvent.click(confirm)

    await waitFor(() => expect(useEditorStore.getState().model.tables['t1']).toBeUndefined())
    expect(countModelMutate(fetchMock)).toBe(1)
  })

  it('테이블 2개를 선택하고 Cmd+X하면 둘 다 복사되고 mutation 1건으로 지워진다', async () => {
    const fetchMock = mockModelMutate()
    useEditorStore.getState().selectTables(['t1', 't2'])
    renderHarness()
    const { copied: payload } = press('x')
    expect(payload.kind).toBe('tables')
    expect(payload.tables).toHaveLength(2)
    await waitFor(() => {
      expect(useEditorStore.getState().model.tables['t1']).toBeUndefined()
      expect(useEditorStore.getState().model.tables['t2']).toBeUndefined()
    })
    expect(countModelMutate(fetchMock)).toBe(1)
    expect(useEditorStore.getState().undoStack).toHaveLength(1)
    expect(useEditorStore.getState().selectedTableIds).toEqual([])
  })

  it('paste 이벤트로 테이블을 붙여넣으면 원본에서 밀린 위치에 놓이고 새 테이블이 선택된다', async () => {
    mockModelMutate()
    const payload = serializeTables(buildSampleModel(), ['t2']) // t2.position = { x: 300, y: 0 }
    useEditorStore.getState().select(null)
    renderHarness()
    const e = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent
    Object.defineProperty(e, 'clipboardData', { value: { getData: () => JSON.stringify(payload) } })
    document.dispatchEvent(e)
    await waitFor(() => {
      expect(Object.keys(useEditorStore.getState().model.tables)).toHaveLength(3)
    })
    const selected = useEditorStore.getState().selectedTableIds
    expect(selected).toHaveLength(1)
    const pasted = useEditorStore.getState().model.tables[selected[0]!]
    expect(pasted).toBeDefined()
    // PASTE_OFFSET만큼 밀린다 — 원본 위에 정확히 겹치면 붙여넣은 줄도 모른다.
    expect(pasted!.position).toEqual({ x: 340, y: 40 })
    expect(pasted!.id).not.toBe('t2')
  })

  // ⚠️ 네 갈래를 **전부** 눌러 본다. Cmd+X는 mutate보다 **먼저** 클립보드에 쓰므로
  // useSubmit의 canEdit 가드(두 번째 방어선)로는 막히지 않는 유일한 부작용이다 —
  // 훅 자신의 가드가 빠지면 읽기 전용 사용자의 시스템 클립보드가 덮인다.
  it('읽기 전용이면 X·V·Delete가 무시되고 C만 동작한다', async () => {
    mockModelMutate()
    useEditorStore.setState({ canEdit: false })
    useEditorStore.getState().select('t2')
    renderHarness()
    const columnsBefore = Object.keys(useEditorStore.getState().model.columns).length

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }))
    await new Promise((r) => setTimeout(r, 0))
    expect(useEditorStore.getState().model.tables['t2']).toBeDefined()

    expect(press('x')).toEqual({ copied: null, taken: false }) // ← X의 유일한 방어선
    await new Promise((r) => setTimeout(r, 0))
    expect(useEditorStore.getState().model.tables['t2']).toBeDefined()

    const pasted = serializeColumns(buildSampleModel(), ['c2'])
    const e = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent
    Object.defineProperty(e, 'clipboardData', { value: { getData: () => JSON.stringify(pasted) } })
    document.dispatchEvent(e)
    await new Promise((r) => setTimeout(r, 0))
    expect(Object.keys(useEditorStore.getState().model.columns)).toHaveLength(columnsBefore)

    // C만 동작한다.
    expect(press('c').copied.kind).toBe('tables')
  })

  /*
   * 메모·관계선 단축키. 선택은 항상 한 종류다(store의 CLEARED_SELECTION) — 메모를 고르면
   * 테이블 선택이 비워지므로 「테이블과 메모가 동시에 선택된」 상태가 구조적으로 없고,
   * 그래서 분기는 우선순위를 정할 필요 없이 nothingSelected 가드 **앞**에 오면 된다.
   */
  /*
   * ui 의 토스트는 `role="alertdialog"` 다. 창으로 잘못 세면 토스트가 떠 있는 동안 단축키가 전부 죽는다.
   */
  it('토스트가 떠 있어도 단축키가 듣는다', async () => {
    const fetchMock = mockModelMutate()
    useEditorStore.getState().select('t2')
    renderHarness()
    toast.success('저장했습니다')
    expect(await screen.findByRole('alertdialog')).toHaveAttribute('aria-modal', 'false')

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }))

    await waitFor(() => expect(useEditorStore.getState().model.tables['t2']).toBeUndefined())
    expect(countModelMutate(fetchMock)).toBe(1)
  })

  it('메모를 선택하고 Delete로 지운다', async () => {
    mockTrpcFetch({ 'model.mutate': () => ({ data: { seq: 2 } }) })
    useEditorStore.getState().selectNote('n1')
    renderHarness()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }))
    await waitFor(() => expect(useEditorStore.getState().model.notes['n1']).toBeUndefined())
    expect(useEditorStore.getState().selectedNoteId).toBeNull()
  })

  it('관계를 선택하고 Delete로 지운다', async () => {
    mockTrpcFetch({ 'model.mutate': () => ({ data: { seq: 2 } }) })
    useEditorStore.getState().selectRelationship('r1')
    renderHarness()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }))
    await waitFor(() => expect(useEditorStore.getState().model.relationships['r1']).toBeUndefined())
    expect(useEditorStore.getState().selectedRelationshipId).toBeNull()
  })

  // ⚠️ 자식 FK 컬럼을 함께 지우는 함수로 바꾸면 이 케이스가 빨개진다.
  it('관계를 지워도 자식 FK 컬럼은 남는다', async () => {
    mockTrpcFetch({ 'model.mutate': () => ({ data: { seq: 2 } }) })
    useEditorStore.getState().selectRelationship('r1')
    renderHarness()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }))
    await waitFor(() => expect(useEditorStore.getState().model.relationships['r1']).toBeUndefined())
    expect(useEditorStore.getState().model.columns['c4']).toBeDefined()
  })

  it('Backspace도 메모를 지운다', async () => {
    mockTrpcFetch({ 'model.mutate': () => ({ data: { seq: 2 } }) })
    useEditorStore.getState().selectNote('n1')
    renderHarness()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true }))
    await waitFor(() => expect(useEditorStore.getState().model.notes['n1']).toBeUndefined())
  })

  it('메모를 선택하고 Cmd+C를 누르면 notes 페이로드가 쓰인다', () => {
    useEditorStore.getState().selectNote('n1')
    renderHarness()
    const { copied: payload } = press('c')
    expect(payload.kind).toBe('notes')
    expect(payload.notes[0].content).toBe('회원 도메인 메모')
  })

  it('메모 Cmd+X는 복사와 삭제를 한 뮤테이션으로 낸다', async () => {
    const fetchMock = mockModelMutate()
    useEditorStore.getState().selectNote('n1')
    renderHarness()
    expect(press('x').copied.kind).toBe('notes')
    await waitFor(() => expect(useEditorStore.getState().model.notes['n1']).toBeUndefined())
    expect(countModelMutate(fetchMock)).toBe(1)
    // 한 뮤테이션이면 실행 취소도 한 번이다(테이블 잘라내기와 같은 계약).
    expect(useEditorStore.getState().undoStack).toHaveLength(1)
  })

  /*
   * 삭제 summary 는 Revision 이력에 그대로 보이는 **사용자 대면 값**이고, 우측 패널 버튼과 같아야
   * 한다는 것이 같은 계약의 일부다(`note-panel.tsx`·`relationship-panel.tsx`가 같은 문자열을 쓴다).
   * 서버 입력을 직접 들여다봐야 관측된다 — 모델 결과만 보면 문자열을 바꿔도 초록이다.
   */
  it('메모·관계 삭제 summary 가 패널 버튼과 같다', async () => {
    const inputs: { summary?: string }[] = []
    mockTrpcFetch({
      'model.mutate': (input) => {
        inputs.push(input as { summary?: string })
        return { data: { seq: 2 } }
      },
    })
    useEditorStore.getState().selectNote('n1')
    renderHarness()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }))
    await waitFor(() => expect(inputs).toHaveLength(1))
    expect(inputs[0]!.summary).toBe('메모 삭제')

    useEditorStore.getState().selectRelationship('r1')
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }))
    await waitFor(() => expect(inputs).toHaveLength(2))
    expect(inputs[1]!.summary).toBe('관계 삭제')
  })

  it('메모 잘라내기 summary 는 「메모 잘라내기」다', async () => {
    const inputs: { summary?: string }[] = []
    mockTrpcFetch({
      'model.mutate': (input) => {
        inputs.push(input as { summary?: string })
        return { data: { seq: 2 } }
      },
    })
    useEditorStore.getState().selectNote('n1')
    renderHarness()
    press('x')
    await waitFor(() => expect(inputs).toHaveLength(1))
    expect(inputs[0]!.summary).toBe('메모 잘라내기')
  })

  it('메모 붙여넣기가 offset만큼 밀고 새 메모를 선택한다', async () => {
    mockTrpcFetch({ 'model.mutate': () => ({ data: { seq: 2 } }) })
    renderHarness()
    const payload = {
      __erdd: 1,
      v: 1,
      kind: 'notes',
      notes: [{ content: '붙인메모', color: '#fff', position: { x: 10, y: 20 } }],
    }
    const e = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent
    Object.defineProperty(e, 'clipboardData', { value: { getData: () => JSON.stringify(payload) } })
    document.dispatchEvent(e)
    await waitFor(() => {
      const added = Object.values(useEditorStore.getState().model.notes).find(
        (n) => n.content === '붙인메모',
      )
      expect(added?.position).toEqual({ x: 50, y: 60 })
    })
    const added = Object.values(useEditorStore.getState().model.notes).find(
      (n) => n.content === '붙인메모',
    )!
    expect(useEditorStore.getState().selectedNoteId).toBe(added.id)
  })

  it('읽기 전용이면 메모를 지우지 못하고 복사만 된다', () => {
    useEditorStore.setState({ canEdit: false })
    useEditorStore.getState().selectNote('n1')
    renderHarness()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }))
    expect(press('c').copied.kind).toBe('notes')
    expect(useEditorStore.getState().model.notes['n1']).toBeDefined()
  })

  /*
   * 읽기 전용 가드 3곳을 **각각** 잠근다. 위의 「지우지 못하고 복사만 된다」는 이것들을 잠그지
   * 못한다 — `useSubmit`이 데이터를 막아 주므로 훅 가드를 지워도 모델은 그대로이기 때문이다.
   *
   * ⚠️ 갈리는 관측치는 **선택이 풀리는가**다. 훅 가드가 없으면 `selectNote(null)`/
   * `selectRelationship(null)`까지 흘러가 Viewer가 Delete를 누른 순간 토스트 에러와 함께
   * 선택이 사라진다 — 데이터는 지켜지지만 UX가 퇴행한다. 그것이 이 가드가 막는 것이다.
   *
   * ⚠️ `countModelMutate`가 0인 것은 **이 가드를 잠그지 않는다** — `useSubmit`이 canEdit false면
   * fetch 자체를 내지 않으므로(`use-model.ts`) 가드가 있든 없든 0이다. 회귀 방어로 함께 두되
   * 이 단언에 기대지 마라.
   */
  it('읽기 전용이면 Delete가 메모 선택을 풀지 않는다', async () => {
    const fetchMock = mockModelMutate()
    useEditorStore.setState({ canEdit: false })
    useEditorStore.getState().selectNote('n1')
    renderHarness()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }))
    await new Promise((r) => setTimeout(r, 0))
    expect(useEditorStore.getState().selectedNoteId).toBe('n1')
    expect(useEditorStore.getState().model.notes['n1']).toBeDefined()
    expect(countModelMutate(fetchMock)).toBe(0)
  })

  it('읽기 전용이면 Delete가 관계 선택을 풀지 않는다', async () => {
    const fetchMock = mockModelMutate()
    useEditorStore.setState({ canEdit: false })
    useEditorStore.getState().selectRelationship('r1')
    renderHarness()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }))
    await new Promise((r) => setTimeout(r, 0))
    expect(useEditorStore.getState().selectedRelationshipId).toBe('r1')
    expect(useEditorStore.getState().model.relationships['r1']).toBeDefined()
    expect(countModelMutate(fetchMock)).toBe(0)
  })

  // ⚠️ Cmd+X는 mutate보다 **먼저** 클립보드에 쓰므로 useSubmit의 canEdit 가드로는 막히지
  // 않는다 — 훅 자신의 가드가 빠지면 읽기 전용 사용자의 시스템 클립보드가 덮인다.
  // 테이블 Cmd+X의 「X의 유일한 방어선」과 같은 성질이고, 메모 경로에는 그 잠금이 없었다.
  it('읽기 전용이면 메모 Cmd+X가 클립보드를 덮지 않는다', async () => {
    const fetchMock = mockModelMutate()
    useEditorStore.setState({ canEdit: false })
    useEditorStore.getState().selectNote('n1')
    renderHarness()
    expect(press('x')).toEqual({ copied: null, taken: false })
    await new Promise((r) => setTimeout(r, 0))
    expect(useEditorStore.getState().selectedNoteId).toBe('n1')
    expect(useEditorStore.getState().model.notes['n1']).toBeDefined()
    expect(countModelMutate(fetchMock)).toBe(0)
  })

  it('읽기 전용이면 메모를 붙여넣지 못한다', async () => {
    mockModelMutate()
    useEditorStore.setState({ canEdit: false })
    renderHarness()
    const before = Object.keys(useEditorStore.getState().model.notes).length
    const payload = {
      __erdd: 1,
      v: 1,
      kind: 'notes',
      notes: [{ content: '붙인메모', color: '#fff', position: { x: 10, y: 20 } }],
    }
    const e = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent
    Object.defineProperty(e, 'clipboardData', { value: { getData: () => JSON.stringify(payload) } })
    document.dispatchEvent(e)
    await new Promise((r) => setTimeout(r, 0))
    expect(Object.keys(useEditorStore.getState().model.notes)).toHaveLength(before)
  })

  /*
   * ⚠️ 그룹 뷰에서는 메모를 만들 수 없다 — 하단 바 「메모」 버튼이 `disabled={!!activeGroupView}`로
   * 막는다. 붙여넣기는 **선택과 무관하게** 도달하므로(C·X는 그룹 뷰 진입이 선택을 비워 도달 자체가
   * 안 된다) 이 갈래만 실재한다. 가드가 없으면 메모가 모델에는 들어가는데 캔버스에는 안 그려지고
   * (그룹 뷰는 noteNodes를 빼고 조립한다) `selectNote`가 **보이지 않는 것을 선택한다.**
   */
  it('그룹 뷰에서는 메모를 붙여넣지 못한다', async () => {
    mockModelMutate()
    useEditorStore.getState().enterGroupView('g1')
    renderHarness()
    const before = Object.keys(useEditorStore.getState().model.notes).length
    const payload = {
      __erdd: 1,
      v: 1,
      kind: 'notes',
      notes: [{ content: '붙인메모', color: '#fff', position: { x: 10, y: 20 } }],
    }
    const e = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent
    Object.defineProperty(e, 'clipboardData', { value: { getData: () => JSON.stringify(payload) } })
    document.dispatchEvent(e)
    await new Promise((r) => setTimeout(r, 0))
    expect(Object.keys(useEditorStore.getState().model.notes)).toHaveLength(before)
    expect(useEditorStore.getState().selectedNoteId).toBeNull()
  })

  it('다이얼로그가 열려 있으면 메모 삭제가 막힌다', async () => {
    mockTrpcFetch({ 'model.mutate': () => ({ data: { seq: 2 } }) })
    useEditorStore.getState().selectNote('n1')
    renderHarness({ withDialog: true })
    openDialog()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }))
    await new Promise((r) => setTimeout(r, 0))
    expect(useEditorStore.getState().model.notes['n1']).toBeDefined()
  })

  // 복사하지 못한 채 지우면 되돌리기 전까지 그것이 어디에도 없다.
  it.each([
    ['테이블', () => useEditorStore.getState().selectTables(['t1', 't2'])],
    ['컬럼', () => useEditorStore.getState().selectColumn('t2', 'c3', 'replace')],
    ['메모', () => useEditorStore.getState().selectNote('n1')],
  ])('%s을(를) 복사하지 못했으면 잘라내지 않고 알린다', async (_name, select) => {
    const fetchMock = mockModelMutate()
    select()
    renderHarness()
    const { model, selectedTableIds, selectedColumnIds, selectedNoteId } = useEditorStore.getState()

    expect(press('x', { blocked: true }).taken).toBe(false)

    expect(await screen.findByText('복사하지 못했습니다')).toBeInTheDocument()
    expect(screen.getByText('선택한 항목은 삭제하지 않았습니다.')).toBeInTheDocument()
    expect(countModelMutate(fetchMock)).toBe(0)
    expect(useEditorStore.getState()).toMatchObject({
      model,
      selectedTableIds,
      selectedColumnIds,
      selectedNoteId,
      undoStack: [],
    })
  })

  it('컬럼 여럿을 Cmd+X하면 그 컬럼만 담고 mutation 1건으로 지운다', async () => {
    const fetchMock = mockModelMutate()
    useEditorStore.getState().selectColumn('t2', 'c2', 'replace')
    useEditorStore.getState().selectColumn('t2', 'c3', 'toggle')
    renderHarness()
    const { copied } = press('x')
    expect(copied.kind).toBe('columns')
    expect(copied.columns).toHaveLength(2)
    await waitFor(() => expect(useEditorStore.getState().model.columns['c3']).toBeUndefined())
    expect(useEditorStore.getState().model.columns['c2']).toBeUndefined()
    expect(useEditorStore.getState().model.tables['t2']).toBeDefined()
    expect(countModelMutate(fetchMock)).toBe(1)
    expect(useEditorStore.getState().undoStack).toHaveLength(1)
  })

  /*
   * 오른쪽 클릭이나 메뉴의 「복사」 도 같은 이벤트로 온다. 거기서 모델을 담으면 고른 글을 복사할 길이 없어진다.
   */
  it('글도 골라 두었으면 단축키는 모델을, 메뉴는 글을 복사한다', async () => {
    const fetchMock = mockModelMutate()
    useEditorStore.getState().select('t2')
    renderHarness()
    const clear = selectText()
    try {
      expect(press('c').copied.kind).toBe('tables')
      for (const key of ['c', 'x'] as const)
        expect(press(key, { menu: true })).toEqual({ copied: null, taken: false })
      await new Promise((r) => setTimeout(r, 0))
      expect(countModelMutate(fetchMock)).toBe(0)
    } finally {
      clear()
    }
    // 고른 글이 없으면 메뉴도 모델을 복사한다.
    expect(press('c', { menu: true }).copied.kind).toBe('tables')
  })

  it('캔버스에 고른 것이 없으면 글의 복사를 브라우저에 맡긴다', () => {
    renderHarness()
    const clear = selectText()
    expect(press('c')).toEqual({ copied: null, taken: false })
    clear()
  })

  // 막지 않으면 고른 글이 없을 때 브라우저 메뉴의 「복사」 가 눌리지 않는다.
  it.each([
    ['beforecopy', true, true],
    ['beforecut', true, true],
    ['beforecopy', false, true],
    ['beforecut', false, false],
  ])('%s: 편집 권한이 %s 면 메뉴가 열리는 것은 %s', (type, canEdit, opens) => {
    useEditorStore.setState({ canEdit })
    useEditorStore.getState().select('t2')
    renderHarness()
    const fire = () =>
      !document.body.dispatchEvent(new Event(type, { bubbles: true, cancelable: true }))
    expect(fire()).toBe(opens)
    useEditorStore.getState().select(null)
    expect(fire()).toBe(false)
  })

  /** Firefox 는 입력란이 아닌 곳에 포커스가 있으면 복사·붙여넣기 이벤트를 body 에 낸다. */
  it('select 에 포커스가 있으면 이벤트가 body 에 와도 아무것도 하지 않는다', async () => {
    const fetchMock = mockModelMutate()
    useEditorStore.getState().select('t2')
    renderHarness()
    const select = document.body.appendChild(document.createElement('select'))
    select.focus()
    const payload = JSON.stringify(serializeTables(buildSampleModel(), ['t1']))
    for (const type of ['copy', 'cut', 'paste']) {
      const setData = vi.fn()
      const e = new Event(type, { bubbles: true, cancelable: true })
      Object.defineProperty(e, 'clipboardData', { value: { setData, getData: () => payload } })
      document.body.dispatchEvent(e)
      expect(setData).not.toHaveBeenCalled()
      expect(e.defaultPrevented).toBe(false)
    }
    select.remove()
    await new Promise((r) => setTimeout(r, 0))
    expect(countModelMutate(fetchMock)).toBe(0)
  })
})
