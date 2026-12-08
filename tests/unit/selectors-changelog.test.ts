import { describe, it, expect } from 'vitest'
import { latestChangelog, sortedChangelog } from '../../src/lib/selectors'
import type { Content } from '../../src/data/schema'

type Changelog = Content['changelog']

describe('更新日志排序与去重', () => {
  it('同一版本出现多次时合并成一条', () => {
    const list = [
      { version: '1.1.9', date: '2026-12-08', items: ['书架上线'] },
      { version: '1.1.9', date: '2026-12-08', items: ['重复的条目'] },
      { version: '1.1.10', date: '2026-12-08', items: ['底栏调整'] },
    ] as Changelog

    const sorted = sortedChangelog(list)
    expect(sorted).toHaveLength(2)
    expect(sorted[0].version).toBe('1.1.10')
    expect(sorted[1].items).toEqual(['书架上线', '重复的条目'])
    expect(latestChangelog(list)?.version).toBe('1.1.10')
  })
})
