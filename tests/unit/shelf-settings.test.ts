import { describe, it, expect, beforeEach } from 'vitest'
import {
  DEFAULT_READER,
  loadReaderSettings,
  saveReaderSettings,
} from '../../src/lib/shelf'

beforeEach(() => {
  localStorage.clear()
})

describe('阅读设置', () => {
  it('旧设置缺少字段时补上默认值', () => {
    localStorage.setItem(
      'yacc:reader-settings',
      JSON.stringify({ fontSize: 20, mode: 'page', auto: true }),
    )
    const settings = loadReaderSettings()
    expect(settings.fontSize).toBe(20)
    expect(settings.mode).toBe('page')
    expect(settings.auto).toBe(true)
    expect(settings.fontFamily).toBe(DEFAULT_READER.fontFamily)
    expect(settings.pagePadding).toBe(DEFAULT_READER.pagePadding)
    expect(settings.brightness).toBe(DEFAULT_READER.brightness)
  })

  it('数值会被限制在阅读器支持范围内', () => {
    saveReaderSettings({
      ...DEFAULT_READER,
      fontSize: 99,
      lineHeight: 0.2,
      paragraphGap: 9,
      pagePadding: 200,
      brightness: -1,
      autoInterval: 1,
    })
    const settings = loadReaderSettings()
    expect(settings.fontSize).toBe(28)
    expect(settings.lineHeight).toBe(1.4)
    expect(settings.paragraphGap).toBe(1.6)
    expect(settings.pagePadding).toBe(48)
    expect(settings.brightness).toBe(0.5)
    expect(settings.autoInterval).toBe(5)
  })
})
