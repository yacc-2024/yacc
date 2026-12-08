import { describe, it, expect, beforeEach, vi } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { renderApp, resetAll } from '../helpers'
import seed from '../../public/content.json'

const user = {
  id: 'u1',
  uid: 20001,
  name: '作者甲',
  avatar: null,
  role: 'admin',
  verified: true,
  perms: ['content:publish'],
}

const novel = {
  id: 'demo1',
  title: '夏日来信',
  intro: '一封迟到三年的信。',
  coverSeed: '夏日来信',
  tags: ['校园'],
  visibility: 'public',
  status: 'published',
  reviewNote: null,
  wordCount: 1200,
  uploadMode: 'chapter',
  createdAt: '2026-11-01T10:00:00.000Z',
  updatedAt: '2026-11-02T10:00:00.000Z',
  publishedAt: '2026-11-02T10:00:00.000Z',
  author: '作者甲',
  authorId: 'u1',
  avatar: null,
  uid: '20001',
  likes: 3,
  favorites: 1,
  chapterCount: 1,
  publishedChapters: 1,
}

const chapter = {
  id: 'c1',
  novelId: 'demo1',
  title: '第一章 放学后',
  sort: 0,
  wordCount: 18,
  status: 'published',
  reviewNote: null,
  createdAt: '2026-11-02T10:00:00.000Z',
  updatedAt: '2026-11-02T10:00:00.000Z',
}

const chapterDetail = {
  chapter: { ...chapter, content: '放学的铃声刚响。\n\n走廊里挤满了人。' },
  novel: {
    id: 'demo1',
    title: '夏日来信',
    visibility: 'public',
    status: 'published',
    author: '作者甲',
    avatar: null,
    authorId: 'u1',
  },
  prevId: null,
  nextId: null,
}

const detail = {
  novel,
  chapters: [chapter],
  liked: false,
  favorited: false,
  owner: false,
  progress: null,
}

function json(data: unknown): Response {
  return new Response(JSON.stringify(data), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  })
}

/** 让所有书架接口都返回固定数据，页面可以完整渲染 */
function mockShelfFetch() {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString()
      if (url.includes('/api/health')) {
        return json({ ok: true, data: { service: 'yacc', version: 1 } })
      }
      if (url.includes('/api/content')) return json(seed)
      if (url.includes('/api/auth/me')) return json({ ok: true, data: { user } })
      if (url.includes('/api/novels/demo1/chapters/c1/comments')) {
        return json({
          ok: true,
          data: {
            comments: [
              {
                id: 'cm1',
                body: '好看',
                createdAt: '2026-12-01T10:00:00.000Z',
                author: '读者乙',
                avatar: null,
                avatarFrame: null,
                uid: '20002',
                mine: false,
              },
            ],
          },
        })
      }
      if (url.includes('/api/novels/demo1/chapters/c1')) {
        return json({ ok: true, data: chapterDetail })
      }
      if (/\/api\/novels\/demo1(\?|$)/.test(url)) {
        return json({ ok: true, data: detail })
      }
      if (url.includes('/api/novels')) return json({ ok: true, data: { novels: [novel] } })
      if (url.includes('/api/me/novels/progress')) {
        return json({
          ok: true,
          data: {
            items: [
              {
                novelId: 'demo1',
                novelTitle: '夏日来信',
                coverSeed: '夏日来信',
                tags: [],
                author: '作者甲',
                avatar: null,
                uid: '20001',
                chapterId: 'c1',
                chapterTitle: '第一章 放学后',
                chapterSort: 0,
                percent: 46,
                updatedAt: '2026-12-05T10:00:00.000Z',
              },
            ],
          },
        })
      }
      if (url.includes('/api/me/novels')) return json({ ok: true, data: { novels: [novel] } })
      if (url.includes('/api/settings')) {
        return json({
          ok: true,
          data: { moderation: 'on', novelModeration: 'on', novelReviewMode: 'book' },
        })
      }
      return json({ ok: true, data: {} })
    }),
  )
}

beforeEach(() => {
  resetAll()
  localStorage.setItem('yacc:token', 'demo-token')
  localStorage.setItem('yacc:user', JSON.stringify(user))
  mockShelfFetch()
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
})

describe('书架页面', () => {
  it('首页能显示作品和继续阅读', async () => {
    renderApp(['/shelf'])
    expect(await screen.findByText('继续阅读')).toBeInTheDocument()
    expect((await screen.findAllByText('夏日来信')).length).toBeGreaterThan(0)
  })

  it('底栏保持五个标签，论坛在正中间，书架挂在作品入口下', async () => {
    renderApp(['/shelf'])
    const nav = await screen.findByRole('navigation', { name: '主导航' })
    const items = within(nav).getAllByRole('link')
    expect(items).toHaveLength(5)
    expect(items[2]).toHaveTextContent('论坛')
    expect(items[3]).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('tab', { name: /影视作品/ })).toBeInTheDocument()
  })

  it('详情页能显示目录和开始阅读', async () => {
    renderApp(['/shelf/demo1'])
    expect(await screen.findByText('第一章 放学后')).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: '开始阅读' })).toBeInTheDocument()
    expect(screen.getByText('一封迟到三年的信。')).toBeInTheDocument()
  })

  it('阅读页能显示正文和章节评论入口', async () => {
    renderApp(['/shelf/demo1/read/c1'])
    expect(await screen.findByText('走廊里挤满了人。')).toBeInTheDocument()
    expect(screen.getByText('本章完')).toBeInTheDocument()
    expect(screen.getByText(/评论 1/)).toBeInTheDocument()
  })

  it('阅读页可以切换到翻页模式', async () => {
    renderApp(['/shelf/demo1/read/c1'])
    await screen.findByText('走廊里挤满了人。')
    fireEvent.click(screen.getAllByRole('button', { name: '阅读设置' })[0])
    fireEvent.click(await screen.findByRole('tab', { name: '翻页' }))
    await waitFor(() => expect(screen.getByText('1 / 1')).toBeInTheDocument())
  })

  it('我的创作页显示自己的作品', async () => {
    renderApp(['/shelf/mine'])
    expect(await screen.findByText('我的创作')).toBeInTheDocument()
    expect((await screen.findAllByText('夏日来信')).length).toBeGreaterThan(0)
  })
})
