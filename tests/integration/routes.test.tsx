import { describe, it, expect, beforeEach, vi } from 'vitest'
import { screen, within } from '@testing-library/react'
import { renderApp, mockContentFetch, resetAll, seedAdmin } from '../helpers'

beforeEach(() => {
  resetAll()
  mockContentFetch()
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
})

const PUBLIC_ROUTES: Array<[string, RegExp]> = [
  ['/', /反对校园霸凌，人人有责/],
  ['/about', /为什么拍/],
  ['/news', /公告/],
  ['/events', /活动/],
  ['/works', /第一季/],
  ['/shelf', /继续阅读|书架还是空的|书架要联网/],
  ['/watch/ep-1-1', /反对校园霸凌/],
  ['/me', /yacc/],
  ['/me/version', /版本与更新日志/],
  ['/device-check', /显示适配/],
  ['/legal', /协议与隐私/],
  ['/legal/privacy', /隐私政策/],
  ['/legal/bookshelf', /书架创作者协议/],
  ['/login', /yacc/],
  ['/pets', /灵宠/],
]

describe('公开路由全部能渲染', () => {
  it.each(PUBLIC_ROUTES)('%s', async (path, expected) => {
    const { container } = renderApp([path])
    const found = await screen.findAllByText(expected)
    expect(found.length).toBeGreaterThan(0)
    expect(container.textContent?.length ?? 0).toBeGreaterThan(24)
  })
})

describe('灵宠系统入口', () => {
  it('主页有灵宠系统入口', async () => {
    renderApp(['/'])
    const found = await screen.findAllByText('灵宠系统')
    expect(found.length).toBeGreaterThan(0)
  })
})

const AUTH_ROUTES: Array<[string, RegExp]> = [
  ['/me/favorites', /我的收藏/],
  ['/me/notifications', /消息/],
  ['/me/history', /观看历史/],
  ['/me/settings', /账号设置/],
  ['/me/settings/devices', /设备管理/],
  ['/admin', /管理中心/],
  ['/admin/home', /头图/],
  ['/admin/about', /为什么拍/],
  ['/admin/members', /成员管理/],
  ['/admin/works', /作品管理/],
  ['/admin/messages', /系统消息/],
  ['/admin/reports', /举报与处罚/],
  ['/admin/shelf', /书架审核/],
  ['/admin/pets', /灵宠管理/],
  ['/admin/data', /数据管理/],
  ['/shelf/mine', /我的创作/],
  ['/shelf/favorites', /书架收藏/],
]

describe('登录后可访问的路由全部能渲染', () => {
  it.each(AUTH_ROUTES)('%s', async (path, expected) => {
    await seedAdmin()
    renderApp([path])
    const found = await screen.findAllByText(expected)
    expect(found.length).toBeGreaterThan(0)
  })
})

describe('底栏选中状态', () => {
  it('在成员页只高亮成员，不会把「我的」也点亮', async () => {
    renderApp(['/members'])
    const nav = await screen.findByRole('navigation', { name: '主导航' })
    expect(within(nav).getByRole('link', { name: '成员' })).toHaveAttribute(
      'aria-current',
      'page',
    )
    expect(within(nav).getByRole('link', { name: '我的' })).not.toHaveAttribute('aria-current')
  })

  it('在「我的」页只高亮我的', async () => {
    renderApp(['/me'])
    const nav = await screen.findByRole('navigation', { name: '主导航' })
    expect(within(nav).getByRole('link', { name: '我的' })).toHaveAttribute(
      'aria-current',
      'page',
    )
    expect(within(nav).getByRole('link', { name: '成员' })).not.toHaveAttribute('aria-current')
  })
})

describe('未知路由', () => {
  it('回到主页而不是白屏', async () => {
    renderApp(['/this/does/not/exist'])
    expect(await screen.findByText('反对校园霸凌，人人有责')).toBeInTheDocument()
  })
})

describe('成员详情', () => {
  it('能打开并显示分工与参与作品', async () => {
    await seedAdmin()
    renderApp(['/members/m-01'])
    const headings = await screen.findAllByRole('heading', { name: '张睿轩' })
    expect(headings.length).toBeGreaterThan(0)
    expect(screen.getByText(/导演/)).toBeInTheDocument()
    expect(screen.getByText('参与作品')).toBeInTheDocument()
  })

  it('不存在的成员显示空状态', async () => {
    await seedAdmin()
    renderApp(['/members/m-404'])
    expect(await screen.findByText('找不到这个成员')).toBeInTheDocument()
  })
})
