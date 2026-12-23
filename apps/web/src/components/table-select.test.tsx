import { afterEach, expect, it } from 'vitest'
import { cleanup, createEvent, fireEvent, render, screen } from '@testing-library/react'
import { Cell, Column, Row, Table, TableBody, TableHeader } from '@develma/ui'
import { TableSelect } from './table-select'

afterEach(cleanup)

it('표 칸 안에서 ↑/↓ 를 표에 뺏기지 않는다', () => {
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
              <TableSelect aria-label={`${name} 역할`} defaultValue="a">
                <option value="a">Admin</option>
                <option value="m">Member</option>
              </TableSelect>
            </Cell>
          </Row>
        ))}
      </TableBody>
    </Table>,
  )
  const select = screen.getByLabelText('김하늘 역할')
  select.focus()
  for (const key of ['ArrowDown', 'ArrowUp']) {
    const press = createEvent.keyDown(select, { key })
    fireEvent(select, press)
    // 막히면 브라우저가 값을 고르지 못한다.
    expect(press.defaultPrevented).toBe(false)
    expect(document.activeElement).toBe(select)
  }
})
