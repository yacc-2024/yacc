/**
 * 大屏 / 教学一体机适配。
 *
 * 希沃这类设备常见两种情况：
 * 1. 屏幕很大，但浏览器只给一个很窄的布局视口，页面缩在左上角；
 * 2. 浏览器默认把桌面网页整体缩小，字和按钮都变得很小。
 *
 * 这里不猜型号：根据屏幕和视口比例、UA 做保守判断；判断不准时，
 * 还可以在 /device-check 页面手动选择缩放，存在本地。
 */

const SCALE_KEY = 'yacc:screen-scale'
const LEGACY_KEY = 'yacc:legacy-mode'

export type ScreenScaleMode = 'auto' | '100' | '125' | '150' | '175' | '200' | '250' | '300'

export const SCALE_OPTIONS: Array<{ value: ScreenScaleMode; label: string }> = [
  { value: 'auto', label: '自动' },
  { value: '100', label: '100%' },
  { value: '125', label: '125%' },
  { value: '150', label: '150%' },
  { value: '175', label: '175%' },
  { value: '200', label: '200%' },
  { value: '250', label: '250%' },
  { value: '300', label: '300%' },
]

function read(key: string): string {
  try {
    return localStorage.getItem(key) ?? ''
  } catch {
    return ''
  }
}

function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value)
  } catch {
    /* 隐私模式忽略 */
  }
}

export function isSeewoLike(): boolean {
  if (typeof navigator === 'undefined') return false
  return /seewo|hitevision|cvte|whiteboard|interactive\s*flat/i.test(navigator.userAgent)
}

/**
 * 平板不应该套桌面侧栏：iPad、Android 平板、Kindle 等触屏设备
 * 即使宽度超过 1024，也继续使用手机版底部 tab。
 */
export function isTabletUserAgent(
  ua: string,
  platform: string,
  maxTouchPoints: number,
): boolean {
  if (!maxTouchPoints) return false
  if (/iPad/i.test(ua)) return true
  // iPadOS 13+ 默认伪装成 MacIntel，但会有多点触控
  if (platform === 'MacIntel' && maxTouchPoints > 1) return true
  if (/Tablet|PlayBook|Silk/i.test(ua)) return true
  if (/Android/i.test(ua) && !/Mobile/i.test(ua)) return true
  return false
}

export function isTabletDevice(): boolean {
  if (typeof navigator === 'undefined') return false
  const ua = navigator.userAgent
  const platform = navigator.platform ?? ''
  const touches = navigator.maxTouchPoints ?? 0
  if (isTabletUserAgent(ua, platform, touches)) return true
  // 少数 Android 平板 UA 仍带 Mobile；用触屏 + 屏幕宽度兜底
  if (
    /Android/i.test(ua) &&
    touches > 0 &&
    typeof window !== 'undefined' &&
    window.matchMedia?.('(pointer: coarse)').matches &&
    (window.screen?.width ?? 0) >= 900
  ) {
    return true
  }
  return false
}

export function detectLegacyMode(): boolean {
  if (typeof navigator === 'undefined') return false
  const ua = navigator.userAgent
  const chrome = Number(/Chrome\/(\d+)/.exec(ua)?.[1] ?? 0)
  const android = Number(/Android\s+(\d+)/.exec(ua)?.[1] ?? 0)
  // 希沃不少机型仍跑老 Chromium；旧 Android 平板也按性能模式处理
  if (isSeewoLike()) return true
  if (chrome > 0 && chrome < 90) return true
  if (android > 0 && android < 9) return true
  return false
}

export function getScreenScaleMode(): ScreenScaleMode {
  const raw = read(SCALE_KEY)
  return SCALE_OPTIONS.some((o) => o.value === raw) ? (raw as ScreenScaleMode) : 'auto'
}

export function getLegacyMode(): 'auto' | 'on' | 'off' {
  const raw = read(LEGACY_KEY)
  return raw === 'on' || raw === 'off' ? raw : 'auto'
}

/** 自动判断：只在明显是 Android 大屏 / 教学一体机、且视口比例异常时放大 */
export function autoScreenScale(): number {
  if (typeof window === 'undefined' || typeof screen === 'undefined') return 1
  const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent
  const android = /Android/i.test(ua)
  if (!android && !isSeewoLike()) return 1

  const viewportWidth = window.innerWidth
  const screenWidth = screen.width || window.innerWidth
  if (!screenWidth || screenWidth < 1200) return 1

  // 只有「屏幕很大、布局视口很窄」才需要补缩放。
  // 视口比屏幕还宽通常是浏览器自己的页面缩放，不能重复放大。
  if (viewportWidth >= screenWidth * 0.62) return 1
  const ratio = screenWidth / viewportWidth
  if (ratio < 1.15) return 1
  const stepped = Math.round(ratio * 4) / 4
  return Math.min(4, Math.max(1, stepped))
}

export function resolveScreenScale(mode = getScreenScaleMode()): number {
  if (mode === 'auto') return autoScreenScale()
  const value = Number(mode) / 100
  return Number.isFinite(value) && value >= 0.5 ? Math.min(4, value) : 1
}

function rootElement(): HTMLElement | null {
  if (typeof document === 'undefined') return null
  return document.getElementById('root')
}

export function applyScreenScale(mode = getScreenScaleMode()): number {
  if (typeof document === 'undefined') return 1
  const scale = resolveScreenScale(mode)
  const root = rootElement()
  const html = document.documentElement

  if (scale <= 1.001) {
    delete html.dataset.screenScale
    html.style.removeProperty('--screen-scale')
  } else {
    html.dataset.screenScale = String(scale)
    html.style.setProperty('--screen-scale', String(scale))
  }

  if (!root) return scale
  if (scale <= 1.001) {
    root.style.zoom = ''
    root.style.width = ''
    root.style.minHeight = ''
    document.body.style.overflowX = ''
    return 1
  }

  // 放大整个页面，让窄视口铺满大屏；横向溢出隐藏，避免出现双滚动条
  root.style.zoom = String(scale)
  root.style.width = ''
  root.style.minHeight = ''
  document.body.style.overflowX = 'hidden'
  return scale
}

export function setScreenScaleMode(mode: ScreenScaleMode): number {
  write(SCALE_KEY, mode)
  return applyScreenScale(mode)
}

export function setLegacyMode(mode: 'auto' | 'on' | 'off'): void {
  write(LEGACY_KEY, mode)
  applyLegacyMode()
}

export function applyLegacyMode(): void {
  if (typeof document === 'undefined') return
  const configured = getLegacyMode()
  const enabled = configured === 'on' || (configured === 'auto' && detectLegacyMode())
  document.documentElement.dataset.legacy = enabled ? '1' : '0'
}

export function applyBigScreenClass(): void {
  if (typeof document === 'undefined') return
  const screenWidth = typeof screen === 'undefined' ? 0 : screen.width
  const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent
  const touch = typeof navigator === 'undefined' ? 0 : navigator.maxTouchPoints
  const androidOrWindows = /Android|Windows/i.test(ua)
  // 不把普通 1080p 笔记本算进来；只在教学大屏、触屏一体机或 2K/4K 屏上加宽
  const big =
    isSeewoLike() ||
    screenWidth >= 2560 ||
    (screenWidth >= 1600 && touch > 0 && androidOrWindows)
  document.documentElement.dataset.bigscreen = big ? '1' : '0'
}

function applyQueryScale(): void {
  if (typeof window === 'undefined') return
  try {
    const param = new URL(window.location.href).searchParams.get('scale')
    if (!param) return
    if (param === 'auto' || SCALE_OPTIONS.some((o) => o.value === param)) {
      write(SCALE_KEY, param)
      const url = new URL(window.location.href)
      url.searchParams.delete('scale')
      window.history.replaceState(null, '', url.toString())
    }
  } catch {
    /* 忽略 */
  }
}

let resizeTimer = 0

export function initDisplay(): void {
  if (typeof document === 'undefined') return
  applyQueryScale()
  applyLegacyMode()
  applyBigScreenClass()

  const viewportFixed = Boolean(
    (window as unknown as { __yaccViewportFixed?: boolean }).__yaccViewportFixed,
  )
  if (viewportFixed && getScreenScaleMode() === 'auto') {
    // 先等浏览器应用新的 viewport；如果它没认，再用缩放兜底
    window.setTimeout(() => {
      applyBigScreenClass()
      applyScreenScale('auto')
    }, 350)
  } else {
    applyScreenScale()
  }

  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return
  window.addEventListener(
    'resize',
    () => {
      window.clearTimeout(resizeTimer)
      resizeTimer = window.setTimeout(() => {
        applyBigScreenClass()
        if (getScreenScaleMode() === 'auto') applyScreenScale('auto')
      }, 220)
    },
    { passive: true },
  )
}
