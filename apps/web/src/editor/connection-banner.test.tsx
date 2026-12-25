import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen } from '@testing-library/react'
import { UIProvider } from '@develma/ui'
import { ConnectionBanner } from './connection-banner.js'
import { useEditorStore } from './store.js'

beforeEach(() => {
  vi.useFakeTimers()
  render(
    <UIProvider>
      <ConnectionBanner />
    </UIProvider>,
  )
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  useEditorStore.getState().reset()
})
const store = () => useEditorStore.getState()
const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms))

describe('ConnectionBanner', () => {
  it('잠깐 끊긴 것으로는 뜨지 않고, 이어지면 사라진다', () => {
    act(() => store().setConnected(false))
    wait(900)
    act(() => store().setConnected(true))
    wait(5000)
    expect(screen.queryByRole('status')).toBeNull()

    act(() => store().setConnected(false))
    wait(1100)
    expect(screen.getByRole('status')).toHaveTextContent(
      '서버와 연결이 끊겼습니다. 다시 연결하는 중입니다.',
    )
    act(() => store().setConnected(true))
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('보내지 못한 편집이 있으면 몇 건인지와 할 일을 알린다', () => {
    act(() => store().setUnsent(3))
    wait(1100)
    expect(screen.getByRole('status')).toHaveTextContent(
      '아직 저장하지 못한 변경이 3건 있습니다. 다시 연결되면 저장합니다. 이 창을 닫지 마세요.',
    )
    act(() => store().setUnsent(null))
    expect(screen.queryByRole('status')).toBeNull()
  })
})
