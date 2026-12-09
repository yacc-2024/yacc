/**
 * 判断某个底部/侧边导航项是否处于选中状态。
 * 一定要按路径边界匹配：/members 不能因为以 /me 开头就把「我的」也点亮。
 */
export function isNavActive(pathname: string, to: string): boolean {
  if (to === '/') return pathname === '/'
  if (to === '/works') {
    return (
      pathname === '/works' ||
      pathname.startsWith('/works/') ||
      pathname === '/shelf' ||
      pathname.startsWith('/shelf/')
    )
  }
  return pathname === to || pathname.startsWith(`${to}/`)
}
