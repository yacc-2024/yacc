/** 底栏折射用的背景纹理：只截底栏附近一小条，带超时保护 */

let libPromise: Promise<boolean> | null = null

export type LensStatus = 'idle' | 'loading' | 'ok' | 'fail'
let status: LensStatus = 'idle'

export function getLensStatus(): LensStatus {
  return status
}

export function setLensStatus(next: LensStatus | ((cur: LensStatus) => LensStatus)): void {
  status = typeof next === 'function' ? next(status) : next
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('yacc:lens'))
}

function loadLib(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false)
  const w = window as unknown as { html2canvas?: unknown }
  if (w.html2canvas) return Promise.resolve(true)
  if (libPromise) return libPromise
  libPromise = new Promise((resolve) => {
    const s = document.createElement('script')
    s.src = '/vendor/html2canvas.min.js'
    s.async = true
    s.onload = () => resolve(Boolean((window as unknown as { html2canvas?: unknown }).html2canvas))
    s.onerror = () => resolve(false)
    document.head.appendChild(s)
    window.setTimeout(() => resolve(Boolean((window as unknown as { html2canvas?: unknown }).html2canvas)), 5000)
  })
  return libPromise
}

let prefetched: Strip | null = null

export interface Strip {
  canvas: HTMLCanvasElement
  /** 截取区域在视口中的顶部坐标 */
  top: number
  height: number
}

/** 截取视口底部一条，用作透镜纹理；失败返回 null */
/** 预取一次，供 TabBar / LensCanvas 共用 */
export async function prefetchStrip(height = 300): Promise<void> {
  if (prefetched) return
  prefetched = await captureStrip(height)
}

export function getPrefetchedStrip(): Strip | null {
  return prefetched
}

export async function captureStrip(height = 280): Promise<Strip | null> {
  setLensStatus('loading')
  // 看门狗：截图卡住时 4 秒后判定失败，避免一直“准备中”
  const watchdog = window.setTimeout(() => setLensStatus((cur) => (cur === 'loading' ? 'fail' : cur)), 4000)
  const ok = await loadLib()
  if (!ok) {
    setLensStatus('fail')
    return null
  }
  const h2c = (window as unknown as {
    html2canvas: (el: Element, opt?: Record<string, unknown>) => Promise<HTMLCanvasElement>
  }).html2canvas
  const h = Math.min(height, window.innerHeight)
  const top = window.innerHeight - h
  // 截图时把底栏藏起来，避免透镜采到“底栏自己”
  const bar = document.querySelector<HTMLElement>('.tabbar')
  const prevVisibility = bar ? bar.style.visibility : ''
  if (bar) bar.style.visibility = 'hidden'
  try {
    const shot = await h2c(document.body, {
      backgroundColor: null,
      x: 0,
      y: top,
      width: window.innerWidth,
      height: h,
      windowWidth: window.innerWidth,
      windowHeight: window.innerHeight,
      scrollX: 0,
      scrollY: -window.scrollY,
      logging: false,
    })
    window.clearTimeout(watchdog)
    setLensStatus('ok')
    return { canvas: shot, top, height: h }
  } catch {
    window.clearTimeout(watchdog)
    setLensStatus('fail')
    return null
  } finally {
    if (bar) bar.style.visibility = prevVisibility
  }
}
