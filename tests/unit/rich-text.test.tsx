import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { RichText } from '../../src/components/RichText'

describe('@ 提及', () => {
  it('已知昵称渲染成主页链接，未知昵称保持文字', () => {
    render(
      <MemoryRouter>
        <RichText
          text="你好 @小明，还有 @不存在 也来看看"
          mentions={[{ name: '小明', uid: '20001' }]}
        />
      </MemoryRouter>,
    )
    const link = screen.getByRole('link', { name: '@小明' })
    expect(link).toHaveAttribute('href', '/u/20001')
    expect(screen.getByText(/@不存在/)).toBeInTheDocument()
  })
})
