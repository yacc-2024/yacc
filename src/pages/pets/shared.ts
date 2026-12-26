/** 灵宠：中文标签与展示小工具 */

export const RARITY_ORDER = ['common', 'rare', 'epic', 'legend', 'collection']

export const RARITY_LABEL: Record<string, string> = {
  common: '普通',
  rare: '稀有',
  epic: '史诗',
  legend: '传说',
  collection: '典藏',
}

export const ELEMENT_LABEL: Record<string, string> = {
  metal: '金',
  wood: '木',
  water: '水',
  fire: '火',
  earth: '土',
  light: '光',
  dark: '暗',
}

export const MOOD_LABEL: Record<string, string> = {
  great: '极好',
  good: '好',
  normal: '一般',
  bad: '差',
  awful: '很差',
}

export const FORM_LABEL: Record<string, string> = {
  infant: '幼年体',
  adult: '成年体',
  complete: '完全体',
  super: '超级体',
  demi: '半神体',
  full: '全神体',
  over: '超神体',
}

export const GENDER_LABEL: Record<string, string> = {
  female: '雌',
  male: '雄',
  neutral: '中性',
}

export const ACTION_LABEL: Record<string, string> = {
  meditate: '冥想',
  train: '修炼',
  explore: '探险',
}

export const QUEST_LABEL: Record<string, string> = {
  starter: '领取第一只灵宠',
  meditate: '冥想 2 次',
  train: '修炼 2 次',
  explore: '探险 2 次',
  view_power_rank: '查看灵宠战力榜',
  view_deify_rank: '查看灵宠封神榜',
  first_battle: '完成首次对战',
}

export const rarityLabel = (key: string) => RARITY_LABEL[key] ?? key
export const elementLabel = (key: string) => ELEMENT_LABEL[key] ?? key
export const moodLabel = (key: string | null | undefined) =>
  key ? (MOOD_LABEL[key] ?? key) : '—'
export const formLabel = (key: string) => FORM_LABEL[key] ?? key

/** 把大数字压一压，比如 18888 → 1.9万 */
export function shortNum(n: number): string {
  if (!Number.isFinite(n)) return '—'
  if (Math.abs(n) >= 10000) return `${(n / 10000).toFixed(1).replace(/\.0$/, '')}万`
  return String(n)
}


/** 等级越高，行动所需的精力越少（与后端 energyCostOf 同一公式） */
export function energyCostFor(
  base: number,
  level: number,
  cfg: { energyCost: { perLevelDiscount: number; minRatio: number } },
): number {
  const ratio = Math.max(cfg.energyCost.minRatio, 1 - level * cfg.energyCost.perLevelDiscount)
  return Math.max(1, Math.round(base * ratio))
}

export const BUFF_LABEL: Record<string, string> = { insight: '灵光护体' }
