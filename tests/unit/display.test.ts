import { describe, it, expect } from 'vitest'
import {
  isTabletUserAgent,
  resolveScreenScale,
  SCALE_OPTIONS,
} from '../../src/lib/display'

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


describe('平板设备判定', () => {
  it('iPad 和 Android 平板不使用桌面 UI', () => {
    expect(
      isTabletUserAgent(
        'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15',
        'iPad',
        5,
      ),
    ).toBe(true)
    expect(
      isTabletUserAgent(
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15',
        'MacIntel',
        5,
      ),
    ).toBe(true)
    expect(
      isTabletUserAgent(
        'Mozilla/5.0 (Linux; Android 13; SM-X700) AppleWebKit/537.36',
        'Linux armv8l',
        10,
      ),
    ).toBe(true)
  })

  it('手机和触屏电脑仍然按各自逻辑处理', () => {
    expect(
      isTabletUserAgent(
        'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 Mobile Safari/537.36',
        'Linux armv8l',
        5,
      ),
    ).toBe(false)
    expect(
      isTabletUserAgent(
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        'Win32',
        10,
      ),
    ).toBe(false)
  })
})
