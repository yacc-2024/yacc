import { describe, it, expect } from 'vitest'
import { resolveScreenScale, SCALE_OPTIONS } from '../../src/lib/display'

describe('大屏显示缩放', () => {
  it('手动档位换算成倍率', () => {
    expect(resolveScreenScale('100')).toBe(1)
    expect(resolveScreenScale('150')).toBe(1.5)
    expect(resolveScreenScale('250')).toBe(2.5)
  })

  it('档位列表包含自动和 100%', () => {
    const values = SCALE_OPTIONS.map((o) => o.value)
    expect(values).toContain('auto')
    expect(values).toContain('100')
  })
})
