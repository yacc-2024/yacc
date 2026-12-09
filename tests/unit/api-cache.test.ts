import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { api, clearApiCache } from '../../src/lib/api'

function json(data: unknown): Response {
  return new Response(JSON.stringify({ ok: true, data }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  })
}

let calls = 0

beforeEach(() => {
  clearApiCache()
  localStorage.clear()
  calls = 0
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      calls += 1
      return json({ moderation: 'on', novelModeration: 'on', novelReviewMode: 'book' })
    }),
  )
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('接口缓存', () => {
  it('短时间内重复读取只请求一次，写操作后重新请求', async () => {
    const first = await api.settings()
    const second = await api.settings()
    expect(first.moderation).toBe('on')
    expect(second.moderation).toBe('on')
    expect(calls).toBe(1)

    await api.setShelfSettings({ novelModeration: 'off' })
    expect(calls).toBe(2)

    await api.settings()
    expect(calls).toBe(3)
  })
})
