const KEY = 'yacc:dock'

export type DockMode = 'classic' | 'glass'

export function getDock(): DockMode {
  try {
    return localStorage.getItem(KEY) === 'glass' ? 'glass' : 'classic'
  } catch {
    return 'classic'
  }
}

export function setDock(mode: DockMode): void {
  try {
    localStorage.setItem(KEY, mode)
  } catch {
    /* 忽略 */
  }
  document.documentElement.dataset.dock = mode
}

export function initDock(): void {
  document.documentElement.dataset.dock = getDock()
}
