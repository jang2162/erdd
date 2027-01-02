import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { RecoveryCodes } from './recovery-codes.js'

const CODES = ['7KQ2M-9TX4C-HB6RN', '3WYPD-J81VE-5QGZA', 'P5N2C-8RGTM-X4KQ7']

/** `https` 가 아닌 주소에는 `navigator.clipboard` 가 없다. */
function stubClipboard(writeText?: (text: string) => Promise<void>) {
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: writeText && { writeText },
  })
}

afterEach(() => {
  cleanup()
  Reflect.deleteProperty(navigator, 'clipboard')
  Reflect.deleteProperty(document, 'execCommand')
})

describe('RecoveryCodes', () => {
  it('코드를 한 줄에 하나씩 복사하고, 복사했다는 표시가 남는다', async () => {
    const user = userEvent.setup()
    const writeText = vi.fn(async (_text: string) => {})
    stubClipboard(writeText)
    render(<RecoveryCodes codes={CODES} />)
    await user.click(screen.getByRole('button', { name: '복사' }))
    expect(writeText).toHaveBeenCalledWith(CODES.join('\n'))
    expect(await screen.findByRole('button', { name: '복사됨' })).toBeInTheDocument()
  })

  it('https 가 아닌 주소에서도 줄바꿈까지 그대로 복사한다', async () => {
    const user = userEvent.setup()
    stubClipboard()
    let copied = ''
    // 브라우저는 이 명령을 받으면 `copy` 이벤트를 낸다.
    document.execCommand = () => {
      const event = new Event('copy', { bubbles: true, cancelable: true })
      const clipboardData = { setData: (_type: string, text: string) => (copied = text) }
      document.dispatchEvent(Object.assign(event, { clipboardData }))
      return true
    }
    render(<RecoveryCodes codes={CODES} />)
    await user.click(screen.getByRole('button', { name: '복사' }))
    expect(await screen.findByRole('button', { name: '복사됨' })).toBeInTheDocument()
    expect(copied).toBe(CODES.join('\n'))
  })

  it('복사하지 못하면 그렇다고 알리고, 코드는 직접 고를 수 있게 남는다', async () => {
    const user = userEvent.setup()
    stubClipboard(() => Promise.reject(new DOMException('no', 'NotAllowedError')))
    render(<RecoveryCodes codes={CODES} />)
    await user.click(screen.getByRole('button', { name: '복사' }))
    expect(await screen.findByRole('button', { name: '복사하지 못했습니다' })).toBeInTheDocument()
    for (const code of CODES) expect(screen.getByText(code)).toBeInTheDocument()
  })
})
