import { createRef } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import { UIProvider } from '@develma/ui'
import { InvitationTable } from './invitation-table'

afterEach(cleanup)

const LATER = new Date(Date.now() + 86_400_000)

it('좁아서 줄마다 접히면, 취소할 수 없는 초대의 빈 버튼 칸을 숨긴다', () => {
  render(
    <UIProvider>
      <InvitationTable
        rows={[
          { id: 'i1', email: 'used@t.dev', expiresAt: LATER, usedAt: new Date() },
          { id: 'i2', email: 'open@t.dev', expiresAt: LATER, usedAt: null },
        ]}
        isPending={false}
        isError={false}
        renderRole={() => '멤버'}
        headingRef={createRef()}
        onRevoke={vi.fn()}
      />
    </UIProvider>,
  )
  // jsdom 은 배치를 하지 않는다 — 표가 접히는 폭에서만 숨기는 클래스로 본다.
  const actionCell = (email: string) =>
    within(screen.getByRole('row', { name: new RegExp(email) }))
      .getAllByRole('gridcell')
      .at(-1)!
  expect(actionCell('used@t.dev')).toBeEmptyDOMElement()
  expect(actionCell('used@t.dev')).toHaveClass('@max-[640px]/table:hidden')
  expect(within(actionCell('open@t.dev')).getByRole('button', { name: '초대 취소' })).toBeVisible()
  expect(actionCell('open@t.dev')).not.toHaveClass('@max-[640px]/table:hidden')
})
