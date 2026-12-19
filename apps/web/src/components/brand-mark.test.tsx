import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { Link, MemoryRouter } from 'react-router'
import { BrandWordmark } from './brand-mark.js'

describe('BrandWordmark', () => {
  it('로고 그림의 접근성 이름이 ERDD 다', () => {
    render(<BrandWordmark />)
    expect(screen.getByRole('img', { name: 'ERDD' }).getAttribute('src')).toMatch(/svg/)
  })

  it('링크로 감싸면 링크의 이름이 ERDD 하나다', () => {
    render(
      <MemoryRouter>
        <Link to="/">
          <BrandWordmark />
        </Link>
      </MemoryRouter>,
    )
    expect(screen.getByRole('link', { name: 'ERDD' })).toBeDefined()
  })
})
