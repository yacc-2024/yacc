import { describe, it, expect, beforeEach, vi } from 'vitest'
import { fireEvent, screen } from '@testing-library/react'
import { renderApp, resetAll } from '../helpers'
import seed from '../../public/content.json'

const user = {
  id: 'u1',
  uid: 20001,
  name: '收消息的人',
  avatar: null,
  role: 'visitor',
  verified: true,
}

const message = {
  id: 'msg1',
  title: '邀请加入剧组',
  body: '填写你的班级，方便安排排练。',
  fields: [{ key: 'cls', label: '班级', type: 'text', required: true }],
  style: 'normal',
  signature: null,
  sentAt: '2026-12-07T10:00:00.000Z',
  read: false,
  readAt: null,
  response: null,
}

function json(data: unknown): Response {
  return new Response(JSON.stringify(data), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  })
}

function mockMessageFetch() {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString()
      if (url.includes('/api/health')) {
        return json({ ok: true, data: { service: 'yacc', version: 1 } })
      }
      if (url.includes('/api/content')) return json(seed)
      if (url.includes('/api/auth/me')) {
        let current = user
        try {
          const cached = localStorage.getItem('yacc:user')
          if (cached) current = JSON.parse(cached)
        } catch {
          current = user
        }
        return json({ ok: true, data: { user: current } })
      }
      if (url.includes('/api/notifications/read')) return json({ ok: true, data: {} })
      if (url.includes('/api/notifications')) {
        return json({
          ok: true,
          data: { notifications: [], unread: 0, systemUnread: 1 },
        })
      }
      if (url.includes('/api/me/messages/msg1/read')) return json({ ok: true, data: {} })
      if (url.includes('/api/me/messages/msg1/submit')) {
        return json({
          ok: true,
          data: {
            response: {
              answers: [{ key: 'cls', label: '班级', value: '高二3班' }],
              submittedAt: '2026-12-08T10:00:00.000Z',
              updatedAt: '2026-12-08T10:00:00.000Z',
              canEdit: true,
            },
          },
        })
      }
      if (url.includes('/api/me/messages')) {
        return json({ ok: true, data: { messages: [message], unread: 1 } })
      }
      if (url.includes('/api/admin/messages/msg1')) {
        return json({
          ok: true,
          data: {
            message: {
              id: 'msg1',
              title: '邀请加入剧组',
              body: '填写你的班级，方便安排排练。',
              fields: [{ key: 'cls', label: '班级', type: 'text', required: true }],
              style: 'normal',
              signature: 'YACC 创作组',
              targetType: 'user',
              status: 'sent',
              createdAt: '2026-12-07T10:00:00.000Z',
              sentAt: '2026-12-07T10:00:00.000Z',
              withdrawnAt: null,
              total: 1,
              readCount: 1,
              submitted: 1,
            },
            recipients: [
              {
                userId: 'u2',
                name: '收消息的人',
                uid: '20001',
                avatar: null,
                readAt: '2026-12-07T11:00:00.000Z',
                submittedAt: '2026-12-08T10:00:00.000Z',
              },
            ],
            archives: [
              {
                userId: 'u2',
                name: '收消息的人',
                uid: '20001',
                avatar: null,
                answers: [{ key: 'cls', label: '班级', value: '高二3班' }],
                messageTitle: '邀请加入剧组',
                messageBody: '填写你的班级，方便安排排练。',
                submittedAt: '2026-12-08T10:00:00.000Z',
                updatedAt: '2026-12-08T10:00:00.000Z',
                sealedAt: '2026-12-08T10:00:00.000Z',
              },
            ],
          },
        })
      }
      if (url.includes('/api/admin/messages')) {
        return json({
          ok: true,
          data: {
            messages: [
              {
                id: 'msg1',
                title: '邀请加入剧组',
                status: 'sent',
                targetType: 'user',
                createdAt: '2026-12-07T10:00:00.000Z',
                sentAt: '2026-12-07T10:00:00.000Z',
                withdrawnAt: null,
                total: 1,
                readCount: 1,
                submitted: 1,
              },
            ],
          },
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
  mockMessageFetch()
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
})

describe('消息中心', () => {
  it('系统消息显示未读、可以打开并回复', async () => {
    renderApp(['/me/notifications?tab=system'])
    const row = await screen.findByRole('button', { name: /邀请加入剧组/ })
    expect(screen.getByText('填写你的班级，方便安排排练。')).toBeInTheDocument()

    fireEvent.click(row)
    expect((await screen.findAllByText('填写你的班级，方便安排排练。')).length).toBeGreaterThan(0)
    fireEvent.change(screen.getByLabelText(/班级/), { target: { value: '高二3班' } })
    fireEvent.click(screen.getByRole('button', { name: '提交回复' }))

    expect((await screen.findAllByText('已回复')).length).toBeGreaterThan(0)
    expect(screen.getByText('高二3班')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '修改回复' })).toBeInTheDocument()
  })

  it('旧的系统消息链接会跳到消息页的系统分类', async () => {
    renderApp(['/me/system-messages'])
    expect(await screen.findByRole('button', { name: /邀请加入剧组/ })).toBeInTheDocument()
  })

  it('管理端档案能完整看到原消息与成员回复', async () => {
    localStorage.setItem(
      'yacc:user',
      JSON.stringify({
        id: 'admin1',
        uid: 10001,
        name: '导演',
        role: 'admin',
        verified: true,
        perms: ['users:edit'],
      }),
    )
    renderApp(['/admin/messages'])
    fireEvent.click(await screen.findByRole('button', { name: /邀请加入剧组/ }))

    expect(await screen.findByText('填写你的班级，方便安排排练。')).toBeInTheDocument()
    expect(await screen.findByText('高二3班')).toBeInTheDocument()
    expect(screen.getByText(/已封存回复 · 1/)).toBeInTheDocument()
  })
})
