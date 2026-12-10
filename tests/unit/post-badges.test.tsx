import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { PostBadges } from '../../src/components/PostBadges'
import type { ForumPost } from '../../src/lib/api'

function makePost(patch: Partial<ForumPost> = {}): ForumPost {
  return {
    id: 'p1',
    body: '帖子正文',
    createdAt: '2026-12-09T10:00:00.000Z',
    views: 0,
    author: '作者',
    avatar: null,
    uid: '20001',
    authorId: 'u1',
    badge: '剧组成员',
    badgeKind: 'crew',
    badgeStyle: null,
    shownTitles: [],
    titleStyles: {},
    label: '剧组成员',
    likes: 0,
    liked: false,
    following: false,
    mutual: false,
    mine: false,
    images: [],
    ...patch,
  }
}

describe('论坛称号铭牌', () => {
  it('只显示用户选定的第一个称号', () => {
    render(
      <PostBadges
        post={makePost({
          titles: ['第一称号', '第二称号'],
          shownTitles: ['第一称号', '第二称号'],
        })}
      />,
    )
    expect(screen.getByText('第一称号')).toBeInTheDocument()
    expect(screen.queryByText('第二称号')).not.toBeInTheDocument()
    expect(screen.queryByText('剧组成员')).not.toBeInTheDocument()
  })

  it('没有自定义称号时退回身份铭牌', () => {
    render(<PostBadges post={makePost()} />)
    expect(screen.getByText('剧组成员')).toBeInTheDocument()
  })
})
