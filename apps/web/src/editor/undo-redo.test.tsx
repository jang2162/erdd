import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { createTRPCClient, httpBatchLink } from '@trpc/client'
import { createEmptyModel, diffModels, type ProjectModel } from '@erdd/core'
import { UIProvider } from '@develma/ui'
import { TRPCProvider } from '@/lib/trpc'
import type { AppRouter } from '@erdd/server/src/router.js'
import { mockTrpcFetch } from '@/testing/trpc-mock'
import { grantEditPermission } from '@/testing/editor-store'
import { fakeModelServer } from '@/testing/fake-model-server'
import { toast } from '@/lib/toast'
import { addTable, updateTable } from './model-edits.js'
import { useEditorStore } from './store.js'
import { useModelMutation, useUndoRedo } from './use-model.js'

function wrapper() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const trpcClient = createTRPCClient<AppRouter>({ links: [httpBatchLink({ url: '/trpc' })] })
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <TRPCProvider trpcClient={trpcClient} queryClient={queryClient}>
        <UIProvider>{children}</UIProvider>
      </TRPCProvider>
    </QueryClientProvider>
  )
}

beforeEach(() => {
  act(() => useEditorStore.getState().reset())
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('store 선택·히스토리', () => {
  it('select는 rel/note 선택을 해제한다', () => {
    const s = useEditorStore.getState()
    act(() => {
      s.selectRelationship('R')
      s.select('T')
    })
    const st = useEditorStore.getState()
    expect(st.selectedTableIds).toEqual(['T'])
    expect(st.selectedRelationshipId).toBeNull()
  })

  it('selectRelationship는 table/note 선택을 해제한다', () => {
    act(() => {
      useEditorStore.getState().select('T')
      useEditorStore.getState().selectNote('N')
      useEditorStore.getState().selectRelationship('R')
    })
    const st = useEditorStore.getState()
    expect(st.selectedRelationshipId).toBe('R')
    expect(st.selectedTableIds).toEqual([])
    expect(st.selectedNoteId).toBeNull()
  })

  it('selectNote는 table/relationship 선택을 해제한다', () => {
    act(() => {
      useEditorStore.getState().select('T')
      useEditorStore.getState().selectRelationship('R')
      useEditorStore.getState().selectNote('N')
    })
    const st = useEditorStore.getState()
    expect(st.selectedNoteId).toBe('N')
    expect(st.selectedTableIds).toEqual([])
    expect(st.selectedRelationshipId).toBeNull()
  })

  it('recordEdit는 undo에 쌓고 redo를 비운다', () => {
    act(() => {
      useEditorStore
        .getState()
        .recordEdit([{ action: 'create', entity: 'table', entityId: 'A', data: {} }])
    })
    expect(useEditorStore.getState().undoStack).toHaveLength(1)
    expect(useEditorStore.getState().redoStack).toHaveLength(0)
  })

  it('moveUndoToRedo는 맨 위 배치를 이동하고 반환한다', () => {
    act(() => {
      useEditorStore
        .getState()
        .recordEdit([{ action: 'create', entity: 'table', entityId: 'A', data: {} }])
    })
    let moved: unknown
    act(() => {
      moved = useEditorStore.getState().moveUndoToRedo()
    })
    expect(moved).toHaveLength(1)
    expect(useEditorStore.getState().undoStack).toHaveLength(0)
    expect(useEditorStore.getState().redoStack).toHaveLength(1)
  })

  it('setSeq는 역행하지 않는다', () => {
    act(() => {
      useEditorStore.getState().setSeq(5)
      useEditorStore.getState().setSeq(3)
    })
    expect(useEditorStore.getState().seq).toBe(5)
  })

  it('setLoaded는 히스토리를 초기화한다', () => {
    act(() => {
      useEditorStore
        .getState()
        .recordEdit([{ action: 'create', entity: 'table', entityId: 'A', data: {} }])
      useEditorStore.getState().setLoaded(
        {
          tables: {},
          columns: {},
          relationships: {},
          indexes: {},
          notes: {},
          tableGroups: {},
          domains: {},
          words: {},
          terms: {},
          customFields: {},
        },
        1,
        'p1',
      )
    })
    expect(useEditorStore.getState().undoStack).toHaveLength(0)
  })
})

describe('useUndoRedo (훅 통합)', () => {
  it('서버 성공 후 undo가 undoStack의 배치를 redoStack으로 옮긴다', async () => {
    const projectId = '018f6b0e-0000-7000-8000-0000000000aa'
    const TABLE = {
      id: '018f6b0e-0000-7000-8000-000000000002',
      logicalName: '테이블',
      physicalName: 'table',
      comment: null,
      groupId: null,
      position: { x: 0, y: 0 },
      groupPosition: null,
      custom: {},
    }
    const model = { ...createEmptyModel(), tables: { [TABLE.id]: TABLE } }
    useEditorStore.getState().setLoaded(model, 3, projectId)
    grantEditPermission()
    useEditorStore
      .getState()
      .recordEdit([{ action: 'create', entity: 'table', entityId: TABLE.id, data: TABLE }])

    mockTrpcFetch({
      'model.mutate': () => ({ data: { seq: 4 } }),
    })

    const { result } = renderHook(() => useUndoRedo(projectId), { wrapper: wrapper() })

    await act(async () => {
      await result.current.undo()
    })

    await waitFor(() => {
      expect(useEditorStore.getState().redoStack).toHaveLength(1)
      expect(useEditorStore.getState().undoStack).toHaveLength(0)
    })
  })

  it('되돌릴 것이 이미 없으면 알리고 그 기록을 걷는다 — 남겨 두면 그 앞의 편집을 되돌릴 수 없다', async () => {
    // 현재 모델에 없는 테이블 생성 배치를 히스토리에 심으면 역적용(delete)이 throw → submit false.
    // setLoaded('p1')·grantEditPermission을 부르지 않으면 useSubmit의 프로젝트 전환 가드/편집
    // 권한 가드가 producer를 실행하기도 전에 먼저 'error'를 돌려줘, 이 테스트가 검증하려는
    // "역적용 자체가 실패한다"는 경로를 타지 않고도 통과해버린다.
    act(() => {
      useEditorStore.getState().setLoaded(createEmptyModel(), 1, 'p1')
      grantEditPermission()
      useEditorStore
        .getState()
        .recordEdit([{ action: 'create', entity: 'table', entityId: 'GHOST', data: {} }])
    })
    const { result } = renderHook(() => useUndoRedo('p1'), { wrapper: wrapper() })
    await act(async () => {
      await result.current.undo()
    })
    expect(useEditorStore.getState().undoStack).toHaveLength(0)
    expect(useEditorStore.getState().redoStack).toHaveLength(0)
  })

  describe('내가 고친 뒤 남이 다시 고쳤을 때', () => {
    const PID = '018f6b0e-0000-7000-8000-0000000000aa'
    const T = '018f6b0e-0000-7000-8000-0000000000d1'
    const table = () => useEditorStore.getState().model.tables[T]
    async function setup() {
      const info = vi.spyOn(toast, 'info').mockImplementation(() => '')
      const model = addTable(createEmptyModel(), { id: T, position: { x: 0, y: 0 } })
      const server = fakeModelServer(
        updateTable(model, T, { logicalName: '처음', physicalName: 'P0' }),
      )
      useEditorStore.getState().setLoaded(server.model, server.seq, PID)
      grantEditPermission()
      const { result } = renderHook(
        () => ({ mutate: useModelMutation(PID), ...useUndoRedo(PID) }),
        { wrapper: wrapper() },
      )
      /** 남의 편집이 실시간으로 도착한 것처럼 만든다. */
      const other = (fn: (m: ProjectModel) => ProjectModel) =>
        act(() => {
          server.other(diffModels(server.model, fn(server.model)))
          useEditorStore.getState().setModel(server.model)
          useEditorStore.getState().setSeq(server.seq)
        })
      return { server, result, other, info }
    }

    it('그 칸은 되돌리지 않고 알리며, 다른 칸은 되돌린다. 다시 실행도 같다', async () => {
      const { server, result, other, info } = await setup()
      await act(async () => {
        await result.current.mutate((m) =>
          updateTable(m, T, { logicalName: '내 이름', physicalName: 'MINE' }),
        )
      })
      other((m) => updateTable(m, T, { logicalName: '남의 이름' }))
      await act(() => result.current.undo())
      expect(server.model.tables[T]).toMatchObject({ logicalName: '남의 이름', physicalName: 'P0' })
      expect(table()).toEqual(server.model.tables[T])
      expect(info).toHaveBeenCalledTimes(1)

      await act(() => result.current.redo())
      expect(server.model.tables[T]).toMatchObject({
        logicalName: '남의 이름',
        physicalName: 'MINE',
      })
      await act(() => result.current.undo())
      other((m) => updateTable(m, T, { physicalName: 'THEIRS' }))
      await act(() => result.current.redo())
      expect(server.model.tables[T]!.physicalName).toBe('THEIRS')
      expect(info).toHaveBeenCalledTimes(2)
      info.mockRestore()
    })

    it('되돌릴 칸이 하나도 없으면 그 앞의 편집을 이어서 되돌릴 수 있다', async () => {
      const { server, result, other, info } = await setup()
      await act(async () => {
        await result.current.mutate((m) => updateTable(m, T, { physicalName: 'P1' }))
        await result.current.mutate((m) => updateTable(m, T, { logicalName: '내 이름' }))
      })
      other((m) => updateTable(m, T, { logicalName: '남의 이름' }))
      await act(() => result.current.undo())
      await act(() => result.current.undo())
      expect(server.model.tables[T]).toMatchObject({ logicalName: '남의 이름', physicalName: 'P0' })
      expect(info).toHaveBeenCalledTimes(1)
      info.mockRestore()
    })
  })
})

describe('프로젝트 전환 가드', () => {
  it('loadedProjectId와 다른 프로젝트의 mutation은 무시한다', async () => {
    // B가 로드된 상태에서 A용 mutate 호출 → producer 실행 전에 bail, 모델·히스토리 불변.
    useEditorStore.getState().setLoaded(createEmptyModel(), 1, 'project-B')
    grantEditPermission()
    const { result } = renderHook(() => useModelMutation('project-A'), { wrapper: wrapper() })
    await act(async () => {
      await result.current((m) => ({
        ...m,
        tables: {
          ...m.tables,
          X: {
            id: 'X',
            logicalName: 'x',
            physicalName: 'X',
            comment: null,
            groupId: null,
            position: { x: 0, y: 0 },
            groupPosition: null,
            custom: {},
          },
        },
      }))
    })
    expect(useEditorStore.getState().model.tables.X).toBeUndefined()
    expect(useEditorStore.getState().undoStack).toHaveLength(0)
    expect(useEditorStore.getState().loadedProjectId).toBe('project-B')
  })
})
