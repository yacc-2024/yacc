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

const REFRACT_KEY = 'yacc:refraction'

export function getRefraction(): boolean {
  try {
    return localStorage.getItem(REFRACT_KEY) === '1'
  } catch {
    return false
  }
}

export function setRefraction(on: boolean): void {
  try {
    localStorage.setItem(REFRACT_KEY, on ? '1' : '0')
  } catch {
    /* 忽略 */
  }
  window.dispatchEvent(new Event('yacc:dock'))
}

export function initDock(): void {
  document.documentElement.dataset.dock = getDock()
}
