import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createTRPCClient, httpBatchLink } from '@trpc/client'
import { UIProvider } from '@develma/ui'
import { TRPCProvider } from '@/lib/trpc'
import type { AppRouter } from '@erdd/server/src/router.js'
import { buildSampleModel } from '@erdd/core/src/testing/fixtures.js'
import { createEmptyModel } from '@erdd/core'
import { grantEditPermission } from '@/testing/editor-store'
import { useEditorStore } from './store.js'
import { createCustomField, setCustomValue } from './custom-field-edits.js'
import { CustomFieldPanel } from './custom-field-panel.js'

const PROJECT_ID = '018f6b0e-0000-7000-8000-0000000000aa'

function renderPanel() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const trpcClient = createTRPCClient<AppRouter>({ links: [httpBatchLink({ url: '/trpc' })] })
  const w = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <TRPCProvider trpcClient={trpcClient} queryClient={queryClient}>
        <UIProvider>{children}</UIProvider>
      </TRPCProvider>
    </QueryClientProvider>
  )
  render(<CustomFieldPanel projectId={PROJECT_ID} open onOpenChange={() => {}} />, { wrapper: w })
}

function loadModelWithFields(grant = true) {
  let m = buildSampleModel()
  m = createCustomField(m, {
    id: 'f1',
    name: '개인정보여부',
    target: 'column',
    type: 'select',
    options: ['Y', 'N'],
    required: true,
    defaultValue: null,
    origin: null,
  })
  m = createCustomField(m, {
    id: 'f2',
    name: '암호화방식',
    target: 'column',
    type: 'text',
    options: [],
    required: false,
    defaultValue: null,
    origin: null,
  })
  m = createCustomField(m, {
    id: 'f3',
    name: '업무구분',
    target: 'table',
    type: 'text',
    options: [],
    required: false,
    defaultValue: null,
    origin: null,
  })
  m = setCustomValue(m, 'column', 'c1', 'f1', 'Y')
  useEditorStore.getState().setLoaded(m, 1, PROJECT_ID)
  if (grant) grantEditPermission()
}

afterEach(() => {
  cleanup()
  useEditorStore.getState().reset()
})

describe('CustomFieldPanel', () => {
  it('대상별로 항목을 나눠 보여주고 사용 건수를 표시한다', async () => {
    loadModelWithFields()
    renderPanel()
    expect(screen.getByText('개인정보여부')).toBeInTheDocument()
    expect(screen.getByText('암호화방식')).toBeInTheDocument()
    expect(screen.getByText('업무구분')).toBeInTheDocument()
    expect(screen.getByText('값 1건')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '항목 추가' })).toBeInTheDocument()
  })

  it('첫 항목의 위로 버튼과 마지막 항목의 아래로 버튼이 비활성이다', async () => {
    loadModelWithFields()
    renderPanel()
    expect(screen.getByRole('button', { name: '개인정보여부 위로' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '암호화방식 아래로' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '암호화방식 위로' })).toBeEnabled()
  })

  it('순서 이동 버튼이 모델의 order를 바꾼다', async () => {
    loadModelWithFields()
    renderPanel()
    await userEvent.click(screen.getByRole('button', { name: '암호화방식 위로' }))
    const m = useEditorStore.getState().model
    expect(m.customFields['f2']!.order).toBeLessThan(m.customFields['f1']!.order)
  })

  it('편집 권한이 없으면 커스텀 항목을 열람만 할 수 있다', async () => {
    loadModelWithFields(false)
    // grantEditPermission을 부르지 않는다 — Viewer 상태.
    renderPanel()

    expect(screen.getByText('개인정보여부')).toBeInTheDocument()
    expect(screen.getByText('암호화방식')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '항목 추가' })).toBeNull()
    expect(screen.queryByRole('button', { name: '개인정보여부 편집' })).toBeNull()
    expect(screen.queryByRole('button', { name: '개인정보여부 삭제' })).toBeNull()
    expect(screen.queryByRole('button', { name: '암호화방식 위로' })).toBeNull()
    expect(screen.queryByRole('button', { name: '암호화방식 아래로' })).toBeNull()
  })

  it('검색 중에는 순서 버튼이 잠긴다 — 걸러진 목록의 이웃은 실제 이웃이 아니다', async () => {
    loadModelWithFields()
    renderPanel()
    expect(screen.getByRole('button', { name: '암호화방식 위로' })).toBeEnabled()
    await userEvent.type(screen.getByRole('searchbox', { name: '커스텀 항목 검색' }), '암호')
    expect(screen.queryByText('개인정보여부')).toBeNull()
    expect(screen.getByRole('button', { name: '암호화방식 위로' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '암호화방식 아래로' })).toBeDisabled()
  })

  it('50건을 넘으면 쪽으로 나뉘고, 첫·끝 판정은 쪽이 아니라 대상 전체 기준이다', async () => {
    let m = createEmptyModel()
    for (let i = 0; i < 60; i++) {
      m = createCustomField(m, {
        id: `f${i}`,
        name: `항목${String(i).padStart(2, '0')}`,
        target: 'column',
        type: 'text',
        options: [],
        required: false,
        defaultValue: null,
        origin: null,
      })
    }
    useEditorStore.getState().setLoaded(m, 1, PROJECT_ID)
    grantEditPermission()
    renderPanel()
    expect(screen.getByRole('button', { name: '항목49 아래로' })).toBeEnabled() // 쪽의 끝이지만 전체의 끝이 아니다
    const list = screen.getByText('항목49').closest<HTMLElement>('[class*="overflow-y-auto"]')!
    list.scrollTop = 400 // 끝까지 내려 「다음」을 누른다
    await userEvent.click(screen.getByRole('button', { name: '다음' }))
    expect(list.scrollTop).toBe(0)
    expect(screen.getByRole('button', { name: '항목50 위로' })).toBeEnabled()
    expect(screen.getByRole('button', { name: '항목59 아래로' })).toBeDisabled()
  })
})

import { CustomFieldEditDialog } from './custom-field-edit-dialog.js'

function renderDialog(field: Parameters<typeof CustomFieldEditDialog>[0]['field']) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const trpcClient = createTRPCClient<AppRouter>({ links: [httpBatchLink({ url: '/trpc' })] })
  const w = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <TRPCProvider trpcClient={trpcClient} queryClient={queryClient}>
        <UIProvider>{children}</UIProvider>
      </TRPCProvider>
    </QueryClientProvider>
  )
  render(
    <CustomFieldEditDialog projectId={PROJECT_ID} field={field} open onOpenChange={() => {}} />,
    { wrapper: w },
  )
}

describe('CustomFieldEditDialog', () => {
  it('수정 모드에서는 타입·대상 선택이 잠긴다', () => {
    loadModelWithFields()
    renderDialog(useEditorStore.getState().model.customFields['f1']!)
    expect(screen.getByLabelText('타입')).toBeDisabled()
    expect(screen.getByLabelText('적용 대상')).toBeDisabled()
  })

  it('추가 모드에서는 타입·대상을 고를 수 있고 boolean이면 필수가 잠긴다', async () => {
    loadModelWithFields()
    renderDialog(null)
    expect(screen.getByLabelText('타입')).toBeEnabled()
    expect(screen.getByRole('checkbox', { name: /필수/ })).toBeEnabled()
    await userEvent.selectOptions(screen.getByLabelText('타입'), 'boolean')
    expect(screen.getByRole('checkbox', { name: /필수/ })).toBeDisabled()
  })

  it('추가 모드에서 저장하면 모델에 항목이 생긴다', async () => {
    loadModelWithFields()
    renderDialog(null)
    await userEvent.type(screen.getByLabelText(/^이름/), '보존기간')
    await userEvent.click(screen.getByRole('button', { name: '저장' }))
    const names = Object.values(useEditorStore.getState().model.customFields).map((f) => f.name)
    expect(names).toContain('보존기간')
  })

  it('select 타입에 선택지가 없으면 저장 버튼이 비활성이고 안내 문구가 보인다', async () => {
    loadModelWithFields()
    renderDialog(null)
    await userEvent.type(screen.getByLabelText(/^이름/), '보존기간')
    await userEvent.selectOptions(screen.getByLabelText('타입'), 'select')
    expect(screen.getByRole('button', { name: '저장' })).toBeDisabled()
    expect(screen.getByText('선택형은 선택지를 하나 이상 입력해야 합니다')).toBeInTheDocument()
  })

  it('select 타입에 선택지를 입력하면 저장 버튼이 활성화된다', async () => {
    loadModelWithFields()
    renderDialog(null)
    await userEvent.type(screen.getByLabelText(/^이름/), '보존기간')
    await userEvent.selectOptions(screen.getByLabelText('타입'), 'select')
    await userEvent.type(screen.getByLabelText(/^선택지/), 'Y, N')
    expect(screen.getByRole('button', { name: '저장' })).toBeEnabled()
  })

  it('select 타입의 기본값이 선택지에 없으면 저장 버튼이 비활성이다', async () => {
    loadModelWithFields()
    renderDialog(null)
    await userEvent.type(screen.getByLabelText(/^이름/), '보존기간')
    await userEvent.selectOptions(screen.getByLabelText('타입'), 'select')
    await userEvent.type(screen.getByLabelText(/^선택지/), 'Y, N')
    await userEvent.type(screen.getByLabelText('기본값'), 'Z')
    expect(screen.getByRole('button', { name: '저장' })).toBeDisabled()
    expect(screen.getByText('기본값은 선택지 중 하나여야 합니다')).toBeInTheDocument()
  })

  it('boolean 타입의 기본값이 true/false가 아니면 저장 버튼이 비활성이고, true면 활성이다', async () => {
    loadModelWithFields()
    renderDialog(null)
    await userEvent.type(screen.getByLabelText(/^이름/), '삭제여부')
    await userEvent.selectOptions(screen.getByLabelText('타입'), 'boolean')
    await userEvent.type(screen.getByLabelText('기본값'), 'yes')
    expect(screen.getByRole('button', { name: '저장' })).toBeDisabled()
    expect(screen.getByText('불리언 기본값은 true 또는 false여야 합니다')).toBeInTheDocument()
    await userEvent.clear(screen.getByLabelText('기본값'))
    await userEvent.type(screen.getByLabelText('기본값'), 'true')
    expect(screen.getByRole('button', { name: '저장' })).toBeEnabled()
  })

  it('중복 선택지를 저장하면 모델의 options에 중복이 제거된다', async () => {
    loadModelWithFields()
    renderDialog(null)
    await userEvent.type(screen.getByLabelText(/^이름/), '등급')
    await userEvent.selectOptions(screen.getByLabelText('타입'), 'select')
    await userEvent.type(screen.getByLabelText(/^선택지/), 'Y, N, Y')
    await userEvent.click(screen.getByRole('button', { name: '저장' }))
    const created = Object.values(useEditorStore.getState().model.customFields).find(
      (f) => f.name === '등급',
    )
    expect(created?.options).toEqual(['Y', 'N'])
  })
})
