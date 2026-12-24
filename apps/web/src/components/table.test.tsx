import { afterEach, expect, it } from 'vitest'
import { act, cleanup, createEvent, fireEvent, render, screen } from '@testing-library/react'
import { Cell, Column, NativeSelect, Row, Table, TableBody, TableHeader } from '@develma/ui'

afterEach(cleanup)

it('표 칸 안의 선택 상자가 ↑/↓ 를 표에 뺏기지 않는다', async () => {
  render(
    <Table aria-label="멤버">
      <TableHeader>
        <Column isRowHeader>이름</Column>
        <Column>역할</Column>
      </TableHeader>
      <TableBody>
        {['김하늘', '이서준'].map((name) => (
          <Row key={name} id={name}>
            <Cell>{name}</Cell>
            <Cell>
              <NativeSelect aria-label={`${name} 역할`} defaultValue="a">
                <option value="a">Admin</option>
                <option value="m">Member</option>
              </NativeSelect>
            </Cell>
          </Row>
        ))}
      </TableBody>
    </Table>,
  )
  const select = screen.getByLabelText('김하늘 역할')
  // 표는 처음 포커스를 받으면 그 줄로 옮긴다. 사람이 칸으로 들어간 뒤의 상태에서 잰다.
  await act(async () => select.focus())
  await act(async () => select.focus())
  expect(document.activeElement).toBe(select)
  for (const key of ['ArrowDown', 'ArrowUp']) {
    const press = createEvent.keyDown(select, { key })
    fireEvent(select, press)
    // 막히면 브라우저가 값을 고르지 못한다.
    expect(press.defaultPrevented).toBe(false)
    expect(document.activeElement).toBe(select)
  }
})
