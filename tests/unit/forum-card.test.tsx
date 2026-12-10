import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { ForumCard } from '../../src/components/ForumCard'
import type { ForumPost } from '../../src/lib/api'

function post(overrides: Partial<ForumPost> = {}): ForumPost {
  return {
    id: 'p1',
    body: '帖子正文',
    createdAt: new Date().toISOString(),
    views: 1,
    author: '小明',
    avatar: null,
    uid: '01234',
    authorId: 'u1',
    label: '认证成员',
    likes: 0,
    liked: false,
    following: false,
    mutual: false,
    mine: false,
    images: [],
    ...overrides,
  }
}

describe('论坛帖子卡片', () => {
  it('自己的帖子不显示关注按钮', () => {
    render(
      <MemoryRouter>
        <ForumCard post={post({ mine: true })} onFollow={vi.fn()} />
      </MemoryRouter>,
    )
    expect(screen.queryByText('关注')).toBeNull()
  })

  it('别人的帖子保留关注按钮', () => {
    render(
      <MemoryRouter>
        <ForumCard post={post()} onFollow={vi.fn()} />
      </MemoryRouter>,
    )
    expect(screen.getByText('关注')).toBeTruthy()
  })

  it('互相关注时显示互关标志和互相关注按钮', () => {
    render(
      <MemoryRouter>
        <ForumCard post={post({ mutual: true, following: true })} onFollow={vi.fn()} />
      </MemoryRouter>,
    )
    expect(screen.getByText('互关')).toBeTruthy()
    expect(screen.getByText('互相关注')).toBeTruthy()
  })
})
