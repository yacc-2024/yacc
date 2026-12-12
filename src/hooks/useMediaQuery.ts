import { useEffect, useState } from 'react'
import { isTabletDevice } from '../lib/display'

/** 监听媒体查询；服务端渲染或测试环境返回 false */
export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false
    return window.matchMedia(query).matches
  })

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return
    const mql = window.matchMedia(query)
    const onChange = () => setMatches(mql.matches)
    onChange()
    if (mql.addEventListener) mql.addEventListener('change', onChange)
    else mql.addListener(onChange)
    return () => {
      if (mql.removeEventListener) mql.removeEventListener('change', onChange)
      else mql.removeListener(onChange)
    }
  }, [query])

  return matches
}

export const DESKTOP_QUERY = '(min-width: 1024px)'

export function useIsDesktop(): boolean {
  const wide = useMediaQuery(DESKTOP_QUERY)
  // 平板即使宽度达到桌面断点，也保留手机版底部 tab
  return wide && !isTabletDevice()
}

/** 平板需要单独的宽版内容区，而不是把手机界面原样放大 */
export function useIsTablet(): boolean {
  const [tablet] = useState(() => isTabletDevice())
  return tablet
}
