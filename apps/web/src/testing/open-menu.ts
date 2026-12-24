import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

/** 테스트용: 메뉴 단추를 눌러 열고, 메뉴가 포커스를 받을 때까지 기다린다. 그 전에 보낸 키는 메뉴로 가지 않는다. */
export async function openMenu(trigger: HTMLElement): Promise<void> {
  await userEvent.click(trigger)
  await waitFor(() => {
    if (!screen.getByRole('menu').contains(document.activeElement))
      throw new Error('메뉴에 포커스가 없다')
  })
}
