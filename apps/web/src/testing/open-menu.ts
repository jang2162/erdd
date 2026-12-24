import { fireEvent, screen, waitFor } from '@testing-library/react'

/**
 * 테스트용: 메뉴 단추를 눌러 열고, 메뉴가 포커스를 받을 때까지 기다린다.
 *
 * `userEvent.click` 은 누른 뒤 단추에 포커스를 강제로 준다. 메뉴는 누르는 순간 열려 포커스를 가져간 뒤라, 그 포커스가
 * 「메뉴를 떠났다」로 읽혀 바로 닫힌다. 브라우저에서는 일어나지 않는다.
 */
export async function openMenu(trigger: HTMLElement): Promise<void> {
  fireEvent.click(trigger)
  await waitFor(() => {
    if (!screen.getByRole('menu').contains(document.activeElement))
      throw new Error('메뉴에 포커스가 없다')
  })
}
