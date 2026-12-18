import type { ShelfStatus } from './api'

export type ReaderTheme = 'paper' | 'sepia' | 'green' | 'night'
export type ReaderMode = 'scroll' | 'page'
export type ReaderFont = 'system' | 'serif' | 'kai'

export interface ReaderSettings {
  fontSize: number
  lineHeight: number
  theme: ReaderTheme
  mode: ReaderMode
  auto: boolean
  autoInterval: number
  fontFamily: ReaderFont
  paragraphGap: number
  indent: boolean
  pagePadding: number
  brightness: number
}

export const DEFAULT_READER: ReaderSettings = {
  fontSize: 18,
  lineHeight: 1.9,
  theme: 'paper',
  mode: 'scroll',
  auto: false,
  autoInterval: 30,
  fontFamily: 'system',
  paragraphGap: 1.05,
  indent: true,
  pagePadding: 26,
  brightness: 1,
}

const READER_KEY = 'yacc:reader-settings'

export function loadReaderSettings(): ReaderSettings {
  try {
    const raw = localStorage.getItem(READER_KEY)
    if (!raw) return { ...DEFAULT_READER }
    const parsed = JSON.parse(raw) as Partial<ReaderSettings>
    const font = (['system', 'serif', 'kai'] as ReaderFont[]).includes(
      parsed.fontFamily as ReaderFont,
    )
      ? (parsed.fontFamily as ReaderFont)
      : DEFAULT_READER.fontFamily
    return {
      fontSize: Math.min(28, Math.max(14, Number(parsed.fontSize) || DEFAULT_READER.fontSize)),
      lineHeight: Math.min(2.4, Math.max(1.4, Number(parsed.lineHeight) || DEFAULT_READER.lineHeight)),
      theme: (['paper', 'sepia', 'green', 'night'] as ReaderTheme[]).includes(parsed.theme as ReaderTheme)
        ? (parsed.theme as ReaderTheme)
        : DEFAULT_READER.theme,
      mode: parsed.mode === 'page' ? 'page' : 'scroll',
      auto: Boolean(parsed.auto),
      autoInterval: Math.min(
        60,
        Math.max(5, Number(parsed.autoInterval) || DEFAULT_READER.autoInterval),
      ),
      fontFamily: font,
      paragraphGap: Math.min(
        1.6,
        Math.max(0.4, Number(parsed.paragraphGap) || DEFAULT_READER.paragraphGap),
      ),
      indent: parsed.indent === undefined ? DEFAULT_READER.indent : Boolean(parsed.indent),
      pagePadding: Math.min(
        48,
        Math.max(16, Number(parsed.pagePadding) || DEFAULT_READER.pagePadding),
      ),
      brightness: Math.min(
        1,
        Math.max(0.5, Number(parsed.brightness) || DEFAULT_READER.brightness),
      ),
    }
  } catch {
    return { ...DEFAULT_READER }
  }
}

export function saveReaderSettings(settings: ReaderSettings): void {
  try {
    localStorage.setItem(READER_KEY, JSON.stringify(settings))
  } catch {
    /* 隐私模式忽略 */
  }
}

export function statusText(status: ShelfStatus): string {
  switch (status) {
    case 'draft':
      return '草稿'
    case 'pending':
      return '待审核'
    case 'published':
      return '已发布'
    case 'rejected':
      return '已驳回'
    default:
      return status
  }
}

export function visibilityText(visibility: 'public' | 'verified'): string {
  return visibility === 'verified' ? '仅认证成员' : '公开'
}

export function formatWords(count: number): string {
  if (count >= 10000) {
    const n = count / 10000
    return `${n >= 10 ? Math.round(n) : n.toFixed(1)} 万字`
  }
  return `${count} 字`
}

/** 阅读进度百分比，0–100，保留整数 */
export function percentOf(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)))
}


/** 自定义封面地址；没有上传过就返回 null，让 ShelfCover 用书名生成 */
export function novelCoverUrl(
  id: string,
  hasCover: boolean | undefined,
  coverVersion: string | null | undefined,
): string | null {
  if (!hasCover) return null
  const version = coverVersion ? encodeURIComponent(coverVersion) : ''
  return `/api/novel-covers/${id}${version ? `?v=${version}` : ''}`
}


/** 书架固定分类：由管理员按主题 / 文本类型设置，不使用作者标签 */
export const SHELF_CATEGORIES = [
  '小说',
  '散文',
  '随笔',
  '诗歌',
  '剧本',
  '纪实',
  '校园',
  '青春',
  '成长',
  '友情',
  '家庭',
  '社会',
  '其他',
] as const
