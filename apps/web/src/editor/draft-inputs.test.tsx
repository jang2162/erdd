import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createTRPCClient, httpBatchLink } from '@trpc/client'
import { ReactFlowProvider } from '@xyflow/react'
import { applyOps, diffModels, type ProjectModel } from '@erdd/core'
import { buildSampleModel } from '@erdd/core/src/testing/fixtures.js'
import type { AppRouter } from '@erdd/server/src/router.js'
import { TRPCProvider } from '@/lib/trpc'
import { grantEditPermission } from '@/testing/editor-store'
import { mockTrpcFetch } from '@/testing/trpc-mock'
import { EditPanel } from './edit-panel.js'
import { useEditorStore } from './store.js'
import { useUndoRedo } from './use-model.js'

/*
 * 편집 패널에서 blur 에 커밋하는 입력칸의 공통 규칙(use-draft.ts).
 * 칸이 모델과 다른 옛 값을 들고 있으면, 스치기만 해도 그 값이 다시 저장돼 되돌린 것과 남의 편집을 덮는다.
 */
const PROJECT = '018f6b0e-0000-7000-8000-0000000000aa'

function model(): ProjectModel {
  const m = buildSampleModel()
  m.tableGroups['g1'] = { ...m.tableGroups['g1']!, alias: 'MB', comment: '옛 설명' }
  m.relationships['r1'] = { ...m.relationships['r1']!, name: '옛 관계' }
  m.customFields['f1'] = {
    id: 'f1',
    target: 'table',
    name: '담당',
    type: 'text',
    options: [],
    required: false,
    defaultValue: null,
    order: 0,
    origin: null,
  }
  m.tables['t2'] = { ...m.tables['t2']!, custom: { f1: '옛 담당' } }
  return m
}

type Store = ReturnType<typeof useEditorStore.getState>
type Field = {
  what: string
  open: (s: Store) => void
  label: string
  before: string
  /** 치는 값. */
  mine: string
  /** 남이 고친 값. */
  theirs: string
  read: (m: ProjectModel) => string | null | undefined
  write: (m: ProjectModel, value: string) => ProjectModel
}

const patch = <
  K extends 'tables' | 'columns' | 'tableGroups' | 'indexes' | 'relationships' | 'notes',
>(
  m: ProjectModel,
  kind: K,
  id: string,
  values: Partial<ProjectModel[K][string]>,
): ProjectModel => ({ ...m, [kind]: { ...m[kind], [id]: { ...m[kind][id]!, ...values } } })

const FIELDS: Field[] = [
  {
    what: '테이블 논리명',
    open: (s) => s.select('t2'),
    label: '논리명',
    before: '회원',
    mine: '내이름',
    theirs: '남이름',
    read: (m) => m.tables['t2']!.logicalName,
    write: (m, v) => patch(m, 'tables', 't2', { logicalName: v }),
  },
  {
    what: '테이블 물리명',
    open: (s) => s.select('t2'),
    label: '테이블 물리명',
    before: 'MBR',
    mine: 'MINE',
    theirs: 'THEIRS',
    read: (m) => m.tables['t2']!.physicalName,
    write: (m, v) => patch(m, 'tables', 't2', { physicalName: v }),
  },
  {
    what: '컬럼 타입',
    open: (s) => s.selectColumn('t2', 'c3', 'replace'),
    label: '타입',
    before: 'VARCHAR(100)',
    mine: 'CLOB',
    theirs: 'TEXT',
    read: (m) => m.columns['c3']!.type,
    write: (m, v) => patch(m, 'columns', 'c3', { type: v }),
  },
  {
    what: '커스텀 항목',
    open: (s) => s.select('t2'),
    label: '담당',
    before: '옛 담당',
    mine: '내 담당',
    theirs: '남 담당',
    read: (m) => m.tables['t2']!.custom['f1'],
    write: (m, v) => patch(m, 'tables', 't2', { custom: { f1: v } }),
  },
  {
    what: '인덱스명',
    open: (s) => s.select('t2'),
    label: '인덱스명',
    before: 'UX_MBR_01',
    mine: 'IX_MINE',
    theirs: 'IX_THEIRS',
    read: (m) => m.indexes['i1']!.name,
    write: (m, v) => patch(m, 'indexes', 'i1', { name: v }),
  },
  {
    what: '관계명',
    open: (s) => s.selectRelationship('r1'),
    label: '관계명',
    before: '옛 관계',
    mine: '내 관계',
    theirs: '남 관계',
    read: (m) => m.relationships['r1']!.name,
    write: (m, v) => patch(m, 'relationships', 'r1', { name: v }),
  },
  {
    what: '메모 내용',
    open: (s) => s.selectNote('n1'),
    label: '내용',
    before: '회원 도메인 메모',
    mine: '내 메모',
    theirs: '남 메모',
    read: (m) => m.notes['n1']!.content,
    write: (m, v) => patch(m, 'notes', 'n1', { content: v }),
  },
  {
    what: '메모 색상',
    open: (s) => s.selectNote('n1'),
    label: '색상',
    before: '#fff3b0',
    mine: '#111111',
    theirs: '#222222',
    read: (m) => m.notes['n1']!.color.toLowerCase(),
    write: (m, v) => patch(m, 'notes', 'n1', { color: v }),
  },
  {
    what: '그룹 이름',
    open: (s) => s.selectGroup('g1'),
    label: '이름',
    before: '회원관리',
    mine: '내 그룹',
    theirs: '남 그룹',
    read: (m) => m.tableGroups['g1']!.name,
    write: (m, v) => patch(m, 'tableGroups', 'g1', { name: v }),
  },
  {
    what: '그룹 별칭',
    open: (s) => s.selectGroup('g1'),
    label: '별칭',
    before: 'MB',
    mine: 'MINE',
    theirs: 'THEIRS',
    read: (m) => m.tableGroups['g1']!.alias,
    write: (m, v) => patch(m, 'tableGroups', 'g1', { alias: v }),
  },
  {
    what: '그룹 설명',
    open: (s) => s.selectGroup('g1'),
    label: '설명',
    before: '옛 설명',
    mine: '내 설명',
    theirs: '남 설명',
    read: (m) => m.tableGroups['g1']!.comment,
    write: (m, v) => patch(m, 'tableGroups', 'g1', { comment: v }),
  },
  {
    what: '그룹 색상',
    open: (s) => s.selectGroup('g1'),
    label: '색상',
    before: '#4a90d9',
    mine: '#111111',
    theirs: '#222222',
    read: (m) => m.tableGroups['g1']!.color.toLowerCase(),
    write: (m, v) => patch(m, 'tableGroups', 'g1', { color: v }),
  },
]

let undo: () => Promise<unknown>
function UndoProbe() {
  undo = useUndoRedo(PROJECT).undo
  return null
}

const store = () => useEditorStore.getState()
/** 다시 만들어진 칸일 수 있으므로 볼 때마다 새로 찾는다. */
const input = (f: Field) =>
  screen.getByLabelText(new RegExp(`^${f.label}( ?\\*)?$`)) as HTMLInputElement
const settle = () => act(() => new Promise<void>((r) => setTimeout(r, 20)))

/** 실시간 채널이 남의 편집을 받는 길(use-realtime.ts)과 같게 op 로 적용한다. */
const peerEdits = (edit: (m: ProjectModel) => ProjectModel) =>
  act(() => {
    const { model: now, seq, setModel, setSeq } = store()
    setModel(applyOps(now, diffModels(now, edit(now))))
    setSeq(seq + 1)
  })

async function type(f: Field, value: string) {
  const el = input(f)
  if (el.type === 'color') {
    act(() => el.focus())
    fireEvent.input(el, { target: { value } })
    return
  }
  await userEvent.clear(el)
  await userEvent.type(el, value)
}
async function leave(f: Field) {
  act(() => input(f).blur())
  await settle()
}
/** 고치지 않고 스친다. */
async function brush(f: Field) {
  act(() => input(f).focus())
  await leave(f)
}

beforeEach(() => {
  let seq = 1
  mockTrpcFetch({ 'model.mutate': () => ({ data: { seq: ++seq } }) })
  store().setLoaded(model(), 1, PROJECT)
  grantEditPermission()
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const trpcClient = createTRPCClient<AppRouter>({ links: [httpBatchLink({ url: '/trpc' })] })
  render(
    <QueryClientProvider client={queryClient}>
      <TRPCProvider trpcClient={trpcClient} queryClient={queryClient}>
        <ReactFlowProvider>
          <EditPanel projectId={PROJECT} />
          <UndoProbe />
        </ReactFlowProvider>
      </TRPCProvider>
    </QueryClientProvider>,
  )
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  store().reset()
})

describe.each(FIELDS)('$what — 모델이 밖에서 바뀔 때', (f) => {
  beforeEach(async () => {
    act(() => f.open(store()))
    expect(input(f).value.toLowerCase()).toBe(f.before.toLowerCase())
  })

  const expectFollows = async (value: string) => {
    await waitFor(() => expect(input(f).value.toLowerCase()).toBe(value.toLowerCase()))
    await brush(f)
    expect(f.read(store().model)?.toLowerCase()).toBe(value.toLowerCase())
  }

  it('실행 취소하면 칸도 되돌아가고, 스쳐도 되살아나지 않는다', async () => {
    await type(f, f.mine)
    await leave(f)
    await waitFor(() => expect(f.read(store().model)).toBe(f.mine))
    await act(() => undo())
    await expectFollows(f.before)
  })

  it('파일을 다시 읽으면 칸도 읽은 값이 된다', async () => {
    await type(f, f.mine)
    await leave(f)
    await waitFor(() => expect(f.read(store().model)).toBe(f.mine))
    act(() => store().resync(model(), 9))
    await expectFollows(f.before)
  })

  it('남이 고치면 칸도 그 값이 되고, 스쳐도 덮지 않는다', async () => {
    await type(f, f.mine)
    await leave(f)
    await waitFor(() => expect(f.read(store().model)).toBe(f.mine))
    for (const value of [f.theirs, f.before, f.theirs]) {
      peerEdits((m) => f.write(m, value))
      await settle()
      expect(input(f).value.toLowerCase()).toBe(value.toLowerCase())
    }
    await expectFollows(f.theirs)
  })

  it('치는 도중에 남이 고쳐도 치던 글과 포커스가 남고, 떠날 때 내 값이 저장된다', async () => {
    await type(f, f.mine)
    peerEdits((m) => f.write(m, f.theirs))
    await settle()
    expect(input(f).value).toBe(f.mine)
    expect(document.activeElement).toBe(input(f))
    await leave(f)
    await waitFor(() => expect(f.read(store().model)).toBe(f.mine))
  })
})

it('치던 글은 다른 대상으로 옮겨 가지 않는다', async () => {
  const s = store()
  act(() => {
    s.setModel({
      ...s.model,
      tableGroups: {
        ...s.model.tableGroups,
        g2: { id: 'g2', name: '회원관리', color: '#4A90D9', comment: '옛 설명', alias: 'MB' },
      },
    })
    s.selectGroup('g1')
  })
  for (const f of FIELDS.filter((x) => x.what.startsWith('그룹'))) {
    act(() => s.selectGroup('g1'))
    await type(f, f.mine)
    act(() => s.selectGroup('g2')) // blur 없이 대상이 바뀐다
    expect(input(f).value.toLowerCase()).toBe(f.before.toLowerCase())
    await brush(f)
    expect(
      f.read({ ...s.model, tableGroups: { g1: store().model.tableGroups['g2']! } })?.toLowerCase(),
    ).toBe(f.before.toLowerCase())
  }
})
