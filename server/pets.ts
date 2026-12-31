/**
 * 灵宠养成游戏：「抽灵宠 → 养灵宠 → 灵宠对战 → 战力榜 / 封神榜」
 *
 * 所有随机、扣分、冷却、对战结算都在这里（服务端）判定，前端只负责展示。
 * 数值配置以 JSON 存在 settings 表（key = pet_config），管理员后台可改；
 * 缺省字段用 DEFAULT_PET_CONFIG 补齐。
 */
import type { DB } from './db'
import { randomHex } from './crypto'
import { formatUid } from './uid'
import { pickStorage } from './storage'
import { PET_SPECIES_SEED, PET_SPECIES_SEED_VERSION } from './petSpeciesSeed'

/* ---------------- 基础类型 ---------------- */

export type PetRarity = 'common' | 'rare' | 'epic' | 'legend' | 'collection'
export type PetElement = 'metal' | 'wood' | 'water' | 'fire' | 'earth' | 'light' | 'dark'
export type PetMood = 'great' | 'good' | 'normal' | 'bad' | 'awful'
export type PetForm = 'infant' | 'adult' | 'complete' | 'super' | 'demi' | 'full' | 'over'

const RARITIES: PetRarity[] = ['common', 'rare', 'epic', 'legend', 'collection']
const ELEMENTS: PetElement[] = ['metal', 'wood', 'water', 'fire', 'earth', 'light', 'dark']
const MOODS: PetMood[] = ['great', 'good', 'normal', 'bad', 'awful']

const FORM_ORDER: PetForm[] = ['infant', 'adult', 'complete', 'super', 'demi', 'full', 'over']

/* ---------------- 配置 ---------------- */

interface StatRange {
  atk: [number, number]
  def: [number, number]
  hp: [number, number]
  intel: [number, number]
}

export interface PetRandomEventOutcome {
  name: string
  expMul: number
  minutes: number
}

export interface PetRandomEventDef {
  id: string
  name: string
  kind: 'quiz' | 'buff' | 'debuff'
  weight: number
  text: string
  options: string[]
  answer: number
  outcome?: PetRandomEventOutcome
  success?: PetRandomEventOutcome
  failure?: PetRandomEventOutcome
}

export interface PetEffectItem {
  name: string
  kind: 'buff' | 'debuff'
  expMul: number
  until: string
}

export interface PetConfig {
  /** 数值平衡版本：2 = 2026-12-26 初始数值整体 ÷10 的新档 */
  balanceVersion: number
  gacha: {
    singleCost: number
    tenCost: number
    rates: Record<PetRarity, number>
    tenPity: PetRarity | null
    /** 十连全部放弃时返还的比例（0.1 = 10%） */
    tenAbandonRefundRate: number
  }
  pity: {
    enabled: boolean
    randomEvery: number
    randomRarity: PetRarity
    randomSpeciesIds: string[]
    selectEvery: number
    selectRarity: PetRarity
    selectSpeciesIds: string[]
  }
  level: {
    expPerLevel: number
    caps: Record<PetRarity, number>
    growthRate: number
    /** 第一只灵宠到几级开放灵宠小窝 */
    roomOpenLevel: number
    /** 前期经验额外倍率（1 = 最高 +100%） */
    earlyExpBoost: number
    /** 在 level = 这个值时前期加成降到 0 */
    earlyExpBoostMaxLevel: number
    /** 经验随等级的增长指数（1 = 线性；<1 后期变慢） */
    expLevelExponent: number
  }
  forms: { adult: number; complete: number; super: number; demi: number; full: number; over: number }
  stats: { initialRanges: Record<PetRarity, StatRange> }
  power: { atkDefWeight: number; hpWeight: number; intelWeight: number }
  elements: { counterBonus: number; cycle: PetElement[]; opposed: PetElement[] }
  actions: {
    meditate: { energy: number; cooldownSec: number; intelMin: number; intelMax: number; expMul: number }
    train: { energy: number; cooldownSec: number; atkMin: number; atkMax: number; expMul: number }
    explore: { energy: number; cooldownSec: number; expMul: number }
  }
  exploreEvents: Array<{ kind: string; chance: number }>
  energy: {
    initial: number
    /** 精力上限：统一 100（不再随等级成长） */
    max: number
    /** 每隔多少分钟自动恢复 1 点精力 */
    regenMinutes: number
  }
  /** 等级越高，行动所需精力越少 */
  energyCost: { perLevelDiscount: number; minRatio: number }
  /** 高效果精力丹的概率增益「灵光护体」 */
  energyBuff: { chance: number; multiplier: number; minutes: number }
  mood: {
    weights: Record<PetMood, number>
    multipliers: Record<PetMood, number>
  }
  slots: { max: number; unlockCost: number[] }
  battle: {
    dailyLimit: number
    sameOpponentPerDay: number
    maxRounds: number
    defenseFactor: number
    /** 伤害倍率：数值整体 ÷10 后用来还原原来的伤害量级 */
    damageScale: number
    randMin: number
    randMax: number
    winExpMul: number
    winPoints: number
  }
  deify: { minLevel: number; minPower: number }
  starter: { free: boolean }
  /** 每日签到奖励：积分 + 任意道具（itemId + 数量） */
  checkin: { points: number; items: Array<{ itemId: string; count: number }> }
  /** 行动随机事件（冥想/修炼/探险都可能触发） */
  randomEvents: { chance: number; cooldownMinutes: number; events: PetRandomEventDef[] }
  quests: Array<{ key: string; exp: number; need?: number }>
  naming: { maxLength: number }
}

export const DEFAULT_PET_CONFIG: PetConfig = {
  balanceVersion: 5,
  gacha: {
    singleCost: 20,
    tenCost: 180,
    // 2026-12-26 需求方给 55/35/15/5/0.1（合计 110.1）→ 按相对权重归一化
    rates: {
      common: 55 / 110.1,
      rare: 35 / 110.1,
      epic: 15 / 110.1,
      legend: 5 / 110.1,
      collection: 0.1 / 110.1,
    },
    tenPity: 'epic',
    tenAbandonRefundRate: 0.1,
  },
  pity: {
    enabled: true,
    randomEvery: 100,
    randomRarity: 'collection',
    randomSpeciesIds: [],
    selectEvery: 150,
    selectRarity: 'collection',
    selectSpeciesIds: [],
  },
  level: {
    expPerLevel: 100,
    caps: { common: 150, rare: 280, epic: 520, legend: 1314, collection: 0 },
    growthRate: 0.03,
    roomOpenLevel: 10,
    earlyExpBoost: 3,
    earlyExpBoostMaxLevel: 100,
    expLevelExponent: 0.85,
  },
  forms: { adult: 120, complete: 520, super: 1000, demi: 1314, full: 1520, over: 2778 },
  stats: {
    initialRanges: {
      common: { atk: [10, 100], def: [10, 100], hp: [50, 1200], intel: [5, 80] },
      rare: { atk: [75, 200], def: [75, 200], hp: [900, 2400], intel: [60, 160] },
      epic: { atk: [150, 400], def: [150, 400], hp: [1800, 4800], intel: [120, 320] },
      legend: { atk: [250, 500], def: [250, 500], hp: [3000, 6000], intel: [200, 400] },
      collection: { atk: [400, 750], def: [400, 750], hp: [4800, 9000], intel: [320, 600] },
    },
  },
  power: { atkDefWeight: 10, hpWeight: 0.5, intelWeight: 5 },
  elements: { counterBonus: 0.1, cycle: ['metal', 'wood', 'earth', 'water', 'fire'], opposed: ['light', 'dark'] },
  actions: {
    meditate: { energy: 10, cooldownSec: 600, intelMin: 2, intelMax: 4, expMul: 12 },
    train: { energy: 15, cooldownSec: 600, atkMin: 2, atkMax: 3, expMul: 12 },
    explore: { energy: 20, cooldownSec: 3600, expMul: 18 },
  },
  exploreEvents: [
    { kind: 'nothing', chance: 0.7 },
    { kind: 'find', chance: 0.2 },
    { kind: 'mishap', chance: 0.08 },
    { kind: 'boon', chance: 0.02 },
  ],
  energy: { initial: 100, max: 100, regenMinutes: 5 },
  energyCost: { perLevelDiscount: 0.005, minRatio: 0.2 },
  energyBuff: { chance: 0.4, multiplier: 1.5, minutes: 120 },
  mood: {
    weights: { great: 0.15, good: 0.35, normal: 0.3, bad: 0.15, awful: 0.05 },
    multipliers: { great: 1.15, good: 1.08, normal: 1, bad: 0.92, awful: 0.85 },
  },
  slots: { max: 10, unlockCost: [0, 0, 100, 200, 300, 400, 500, 600, 800, 950, 1100] },
  battle: {
    dailyLimit: 5,
    sameOpponentPerDay: 1,
    maxRounds: 50,
    defenseFactor: 0.5,
    damageScale: 10,
    randMin: 0.9,
    randMax: 1.1,
    winExpMul: 10,
    winPoints: 2,
  },
  deify: { minLevel: 1000, minPower: 1888888 },
  starter: { free: true },
  checkin: {
    points: 1000,
    items: [
      { itemId: 'exp_pill', count: 10 },
      { itemId: 'revive_card', count: 10 },
    ],
  },
  randomEvents: {
    chance: 0.12,
    cooldownMinutes: 720,
    events: [
      {
        id: 'quiz_dao',
        name: '仙缘问答',
        kind: 'quiz',
        weight: 25,
        text: '「修行之道，贵在何处？」请选择最合道心的一项。',
        options: ['贪多求快', '循序渐进', '心浮气躁', '半途而废'],
        answer: 1,
        success: { name: '灵光顿悟', expMul: 1.5, minutes: 120 },
        failure: { name: '道心受损', expMul: 0.85, minutes: 60 },
      },
      {
        id: 'quiz_water',
        name: '五行问心',
        kind: 'quiz',
        weight: 20,
        text: '五行之中，水生何物？',
        options: ['金', '木', '火', '土'],
        answer: 1,
        success: { name: '灵泉润心', expMul: 1.3, minutes: 60 },
        failure: { name: '灵气反噬', expMul: 0.9, minutes: 60 },
      },
      {
        id: 'blessing_epiphany',
        name: '福至心灵',
        kind: 'buff',
        weight: 25,
        text: '一缕紫气自天而降，你顿觉灵台清明。',
        options: [],
        answer: 0,
        outcome: { name: '福至心灵', expMul: 1.5, minutes: 90 },
      },
      {
        id: 'curse_heart_demon',
        name: '心魔滋生',
        kind: 'debuff',
        weight: 20,
        text: '修炼时心念浮动，心魔悄然滋生。',
        options: [],
        answer: 0,
        outcome: { name: '心魔滋生', expMul: 0.8, minutes: 60 },
      },
    ],
  },
  quests: [
    { key: 'starter', exp: 300 },
    { key: 'meditate', exp: 500, need: 2 },
    { key: 'train', exp: 500, need: 2 },
    { key: 'explore', exp: 700, need: 2 },
    { key: 'view_power_rank', exp: 200 },
    { key: 'view_deify_rank', exp: 200 },
    { key: 'first_battle', exp: 2100 },
  ],
  naming: { maxLength: 12 },
}

/* ---------------- 小工具 ---------------- */

const nowIso = () => new Date().toISOString()

/** 北京时间的日期键（每天 0 点重置精力 / 心情） */
function dayKey(): string {
  return new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10)
}

/** 北京时间「今天 0 点」对应的 UTC ISO 字符串（用于按天统计对战次数） */
function dayStartIso(): string {
  const key = dayKey()
  return new Date(`${key}T00:00:00+08:00`).toISOString()
}

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  })
}

const ok = (data: unknown = {}) => jsonResponse({ ok: true, data })
const fail = (error: string, status = 400) => jsonResponse({ ok: false, error }, status)

async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const text = await request.text()
    if (!text) return {}
    const parsed = JSON.parse(text)
    return typeof parsed === 'object' && parsed !== null
      ? (parsed as Record<string, unknown>)
      : null
  } catch {
    return null
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** 把补丁深合并进默认配置；数组整体替换 */
function deepMerge<T>(base: T, patch: unknown): T {
  if (!isPlainObject(base) || !isPlainObject(patch)) {
    return (patch === undefined ? base : patch) as T
  }
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) }
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue
    const prev = (base as Record<string, unknown>)[key]
    out[key] = isPlainObject(prev) && isPlainObject(value) ? deepMerge(prev, value) : value
  }
  return out as T
}

export async function getPetConfig(db: DB): Promise<PetConfig> {
  const row = await db
    .prepare('SELECT value FROM settings WHERE key = ?')
    .bind('pet_config')
    .first<{ value: string }>()
  if (!row?.value) return DEFAULT_PET_CONFIG
  try {
    const raw = JSON.parse(row.value) as Record<string, unknown>
    const merged = deepMerge(DEFAULT_PET_CONFIG, raw)
    // 兼容旧版签到配置 { points, expPill, reviveCard } → items
    const rawCheckin = (raw as { checkin?: Record<string, unknown> }).checkin
    if (rawCheckin && !Array.isArray(rawCheckin.items)) {
      const legacy: Array<{ itemId: string; count: number }> = []
      const ep = Number(rawCheckin.expPill ?? 0)
      const rc = Number(rawCheckin.reviveCard ?? 0)
      if (Number.isFinite(ep) && ep > 0) legacy.push({ itemId: 'exp_pill', count: ep })
      if (Number.isFinite(rc) && rc > 0) legacy.push({ itemId: 'revive_card', count: rc })
      merged.checkin.items = legacy
    }
    // 2026-12-26：初始四维整体 ÷10（战力档位不变）。旧配置里的 stats/power/battle 也一起换代。
    if (raw.balanceVersion !== DEFAULT_PET_CONFIG.balanceVersion) {
      merged.stats = DEFAULT_PET_CONFIG.stats
      merged.power = DEFAULT_PET_CONFIG.power
      merged.battle.damageScale = DEFAULT_PET_CONFIG.battle.damageScale
      merged.battle.defenseFactor = DEFAULT_PET_CONFIG.battle.defenseFactor
      // v5：品质概率改成归一化后的 55/35/15/5/0.1（旧配置也一起换）
      merged.gacha.rates = DEFAULT_PET_CONFIG.gacha.rates
      merged.balanceVersion = DEFAULT_PET_CONFIG.balanceVersion
      await savePetConfig(db, merged)
    }
    return merged
  } catch {
    return DEFAULT_PET_CONFIG
  }
}

async function savePetConfig(db: DB, config: PetConfig): Promise<void> {
  await db
    .prepare(
      'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    )
    .bind('pet_config', JSON.stringify(config))
    .run()
}

/* ---------------- 随机 ---------------- */

function randomInt(min: number, max: number): number {
  const lo = Math.ceil(Math.min(min, max))
  const hi = Math.floor(Math.max(min, max))
  if (hi <= lo) return lo
  const span = hi - lo + 1
  const limit = Math.floor(0x1_0000_0000 / span) * span
  const buf = new Uint32Array(1)
  for (;;) {
    crypto.getRandomValues(buf)
    if (buf[0] < limit) return lo + (buf[0] % span)
  }
}

function randomFloat(): number {
  const buf = new Uint32Array(1)
  crypto.getRandomValues(buf)
  return buf[0] / 0x1_0000_0000
}

function pickWeighted<K extends string>(weights: Record<K, number>): K {
  const keys = (Object.keys(weights) as K[]).filter((k) => weights[k] > 0)
  const total = keys.reduce((sum, k) => sum + weights[k], 0)
  let roll = randomFloat() * total
  for (const key of keys) {
    roll -= weights[key]
    if (roll < 0) return key
  }
  return keys[keys.length - 1] ?? (Object.keys(weights)[0] as K)
}

function rollRarity(cfg: PetConfig): PetRarity {
  return pickWeighted(cfg.gacha.rates)
}

/** 从 min 起的级别里按相对权重抽一个（十连保底用） */
function rollRarityAtLeast(min: PetRarity, cfg: PetConfig): PetRarity {
  const start = RARITIES.indexOf(min)
  const weights = {} as Record<PetRarity, number>
  for (const r of RARITIES) weights[r] = RARITIES.indexOf(r) >= start ? cfg.gacha.rates[r] : 0
  return pickWeighted(weights)
}

function rollMood(cfg: PetConfig): PetMood {
  return pickWeighted(cfg.mood.weights)
}

/* ---------------- 数值 ---------------- */

function round(n: number): number {
  return Math.round(n)
}

export function powerOf(
  stats: { atk: number; def: number; hp: number; intel: number },
  cfg: PetConfig,
): number {
  return round(
    Math.sqrt(Math.max(0, stats.atk) * Math.max(0, stats.def)) * cfg.power.atkDefWeight +
      stats.hp * cfg.power.hpWeight +
      stats.intel * cfg.power.intelWeight,
  )
}

export function formOf(level: number, rarity: PetRarity, cfg: PetConfig): PetForm {
  const f = cfg.forms
  if (rarity === 'collection' && level >= f.over) return 'over'
  if (rarity === 'collection' && level >= f.full) return 'full'
  if (level >= f.demi) return 'demi'
  if (level >= f.super && (rarity === 'legend' || rarity === 'collection')) return 'super'
  if (level >= f.complete) return 'complete'
  if (level >= f.adult) return 'adult'
  return 'infant'
}

function formRank(form: PetForm): number {
  return FORM_ORDER.indexOf(form)
}

export function expNeeded(level: number, cfg: PetConfig): number {
  return level * cfg.level.expPerLevel
}

/* ---------------- 行 + 视图 ---------------- */

interface PetRow {
  id: string
  owner_id: string
  species_id: string | null
  name: string
  gender: string
  element: string
  rarity: string
  level: number
  exp: number
  atk: number
  def: number
  hp: number
  intel: number
  energy: number
  energy_max: number
  energy_at: string | null
  buff_kind: string | null
  buff_until: string | null
  buff_mult: number | null
  effects: string | null
  mood: string
  status: string
  power: number
  base_atk: number
  base_def: number
  base_hp: number
  base_intel: number
  deified_at: string | null
  artifact: string | null
  talents: string
  shown: number
  daily_date: string | null
  created_at: string
  updated_at: string
}

/* ---------------- 品种（外观） ---------------- */

export interface PetSpeciesRow {
  id: string
  name: string
  image_key: string | null
  image_url: string | null
  rarity: string | null
  gender: string | null
  base_level: number
  submitted_by: string | null
  description: string
  active: number
  sort: number
  created_at: string
  updated_at: string
}

type SpeciesMap = Map<string, PetSpeciesRow>

async function loadSpeciesMap(db: DB): Promise<SpeciesMap> {
  const rows = await db.prepare('SELECT * FROM pet_species').all<PetSpeciesRow>()
  return new Map(rows.map((r) => [r.id, r]))
}

function activeSpeciesList(map: SpeciesMap): PetSpeciesRow[] {
  return [...map.values()]
    .filter((s) => s.active === 1)
    .sort((a, b) => a.sort - b.sort || a.created_at.localeCompare(b.created_at))
}

function speciesView(sp: PetSpeciesRow | undefined) {
  if (!sp) return null
  return {
    id: sp.id,
    name: sp.name,
    description: sp.description,
    rarity: sp.rarity,
    gender: sp.gender ?? null,
    baseLevel: Number(sp.base_level ?? 1),
    imageUrl: sp.image_key
      ? `/api/pet-species/${sp.id}/image?v=${encodeURIComponent(sp.updated_at)}`
      : sp.image_url ?? null,
  }
}

function speciesAdminView(sp: PetSpeciesRow) {
  return {
    ...speciesView(sp)!,
    active: sp.active === 1,
    sort: sp.sort,
    rarity: sp.rarity,
    hasImage: Boolean(sp.image_key),
    createdAt: sp.created_at,
    updatedAt: sp.updated_at,
  }
}

function petView(p: PetRow, cfg: PetConfig, spMap?: SpeciesMap) {

  const cap = cfg.level.caps[p.rarity as PetRarity] ?? 0
  const atCap = cap > 0 && p.level >= cap
  return {
    id: p.id,
    name: p.name,
    gender: p.gender,
    element: p.element,
    rarity: p.rarity,
    level: p.level,
    exp: p.exp,
    expNext: atCap ? null : expNeeded(p.level, cfg),
    atk: p.atk,
    def: p.def,
    hp: p.hp,
    intel: p.intel,
    energy: p.energy,
    energyMax: p.energy_max,
    mood: p.mood,
    status: p.status,
    power: p.power,
    form: formOf(p.level, p.rarity as PetRarity, cfg),
    deifiedAt: p.deified_at,
    shown: p.shown === 1,
    createdAt: p.created_at,
    buff:
      p.buff_until && p.buff_kind && new Date(p.buff_until).getTime() > Date.now()
        ? { kind: p.buff_kind, until: p.buff_until, mult: Number(p.buff_mult ?? 1) }
        : null,
    effects: activePetEffects(p),
    baseAtk: p.base_atk,
    baseDef: p.base_def,
    baseHp: p.base_hp,
    baseIntel: p.base_intel,
    species: p.species_id
      ? speciesView(spMap?.get(p.species_id)) ?? {
          id: p.species_id,
          name: null,
          description: '',
          imageUrl: null,
        }
      : null,
  }
}

async function petById(db: DB, id: string): Promise<PetRow | null> {
  return db.prepare('SELECT * FROM pets WHERE id = ?').bind(id).first<PetRow>()
}

async function countPets(db: DB, userId: string): Promise<number> {
  const row = await db
    .prepare('SELECT COUNT(*) AS n FROM pets WHERE owner_id = ?')
    .bind(userId)
    .first<{ n: number }>()
  return Number(row?.n ?? 0)
}

async function getRoom(
  db: DB,
  userId: string,
): Promise<{ user_id: string; slots_unlocked: number; opened_at: string | null } | null> {
  return db
    .prepare('SELECT user_id, slots_unlocked, opened_at FROM pet_rooms WHERE user_id = ?')
    .bind(userId)
    .first()
}

async function slotsFor(db: DB, userId: string): Promise<number> {
  const room = await getRoom(db, userId)
  return Number(room?.slots_unlocked ?? 1)
}

/** 第一只灵宠达到 roomOpenLevel → 开放灵宠小窝，默认解锁 1 格 */
async function maybeOpenRoom(db: DB, userId: string, cfg: PetConfig): Promise<void> {
  if (await getRoom(db, userId)) return
  const first = await db
    .prepare('SELECT level FROM pets WHERE owner_id = ? ORDER BY created_at ASC, id ASC LIMIT 1')
    .bind(userId)
    .first<{ level: number }>()
  if (!first || Number(first.level) < cfg.level.roomOpenLevel) return
  await db
    .prepare(
      'INSERT OR IGNORE INTO pet_rooms (user_id, slots_unlocked, opened_at, updated_at) VALUES (?, 1, ?, ?)',
    )
    .bind(userId, nowIso(), nowIso())
    .run()
}

/* ---------------- 每日刷新（精力 + 心情） ---------------- */

async function ensureDaily(db: DB, pet: PetRow, cfg: PetConfig): Promise<PetRow> {
  const today = dayKey()
  if (pet.daily_date === today) return pet
  const mood = rollMood(cfg)
  await db
    .prepare('UPDATE pets SET mood = ?, daily_date = ?, updated_at = ? WHERE id = ?')
    .bind(mood, today, nowIso(), pet.id)
    .run()
  return { ...pet, mood, daily_date: today }
}

/* ---------------- 精力：随时间恢复（上限统一 100） ---------------- */

function energyCapOf(cfg: PetConfig): number {
  return Math.max(1, Math.floor(Number(cfg.energy.max ?? cfg.energy.initial ?? 100)))
}

/** 等级越高，行动所需精力越少。level 1 起步按基础值，随等级线性打折，最低为 minRatio */
export function energyCostOf(base: number, level: number, cfg: PetConfig): number {
  const ratio = Math.max(cfg.energyCost.minRatio, 1 - level * cfg.energyCost.perLevelDiscount)
  return Math.max(1, Math.round(base * ratio))
}

/** 按 elapsed 把精力补到当前时间（懒加载）；只在有变化时写库 */
async function ensureEnergy(db: DB, pet: PetRow, cfg: PetConfig): Promise<PetRow> {
  const cap = energyCapOf(cfg)
  if (pet.energy >= cap) return pet
  const now = Date.now()
  const last = pet.energy_at ? new Date(pet.energy_at).getTime() : now
  const interval = Math.max(1, Number(cfg.energy.regenMinutes) || 5) * 60_000
  const gained = Math.floor((now - last) / interval)
  if (gained <= 0) return pet
  const next = Math.min(cap, pet.energy + gained)
  const nextAt = next >= cap ? nowIso() : new Date(last + gained * interval).toISOString()
  await db
    .prepare('UPDATE pets SET energy = ?, energy_at = ?, updated_at = ? WHERE id = ?')
    .bind(next, nextAt, nowIso(), pet.id)
    .run()
  return { ...pet, energy: next, energy_at: nextAt }
}

/** 当前生效的「灵光护体」增益倍率（过期了就不算） */
/** 当前生效的随机事件效果（过期过滤） */
export function activePetEffects(pet: { effects?: string | null }): PetEffectItem[] {
  if (!pet.effects) return []
  try {
    const arr = JSON.parse(pet.effects) as PetEffectItem[]
    if (!Array.isArray(arr)) return []
    return arr.filter(
      (e) => e && e.until && new Date(e.until).getTime() > Date.now() && Number.isFinite(Number(e.expMul)),
    )
  } catch {
    return []
  }
}

/** 追加一个临时增益 / 减益（给行动经验乘算） */
async function addPetEffect(
  db: DB,
  pet: PetRow,
  outcome: PetRandomEventOutcome,
  kind: 'buff' | 'debuff',
): Promise<void> {
  if (!outcome) return
  const list = activePetEffects(pet)
  list.push({
    name: outcome.name || (kind === 'buff' ? '增益' : '负面状态'),
    kind,
    expMul: Math.max(0.01, Number(outcome.expMul) || 1),
    until: new Date(Date.now() + Math.max(1, Number(outcome.minutes) || 60) * 60_000).toISOString(),
  })
  await db
    .prepare('UPDATE pets SET effects = ?, updated_at = ? WHERE id = ?')
    .bind(JSON.stringify(list), nowIso(), pet.id)
    .run()
}

function activeBuffMult(pet: PetRow): number {
  if (!pet.buff_until || !pet.buff_mult) return 1
  return new Date(pet.buff_until).getTime() > Date.now() ? Number(pet.buff_mult) : 1
}

/* ---------------- 升级 ---------------- */

interface Growable {
  level: number
  exp: number
  atk: number
  def: number
  hp: number
  intel: number
  energy_max: number
  base_atk: number
  base_def: number
  base_hp: number
  rarity: string
}

/** 加经验并处理连续升级（成长随等级升高而变大）。返回升了几级。 */
function growExp(m: Growable, amount: number, cfg: PetConfig): number {
  if (amount <= 0) return 0
  m.exp += amount
  const cap = cfg.level.caps[m.rarity as PetRarity] ?? 0
  let levelled = 0
  for (;;) {
    if (cap > 0 && m.level >= cap) {
      m.exp = 0
      break
    }
    const needExp = m.level * cfg.level.expPerLevel
    if (m.exp < needExp) break
    m.exp -= needExp
    const factor = 1 + m.level / 100
    m.atk += round(m.base_atk * cfg.level.growthRate * factor)
    m.def += round(m.base_def * cfg.level.growthRate * factor)
    m.hp += round(m.base_hp * cfg.level.growthRate * factor)
    m.level += 1
    levelled += 1
  }
  return levelled
}

function maybeDeified(level: number, rarity: PetRarity, power: number, cfg: PetConfig): boolean {
  if (level < cfg.deify.minLevel) return false
  if (power < cfg.deify.minPower) return false
  return formRank(formOf(level, rarity, cfg)) >= formRank('super')
}

/** 给一只灵宠加经验；会升级、重算战力、检查封神，全部写库。 */
async function giveExp(db: DB, pet: PetRow, amount: number, cfg: PetConfig): Promise<PetRow> {
  if (amount <= 0) return pet
  const m: Growable = { ...pet }
  growExp(m, amount, cfg)
  const power = powerOf(m, cfg)
  let deifiedAt = pet.deified_at
  if (!deifiedAt && maybeDeified(m.level, m.rarity as PetRarity, power, cfg)) {
    deifiedAt = nowIso()
  }
  const now = nowIso()
  await db
    .prepare(
      `UPDATE pets SET level = ?, exp = ?, atk = ?, def = ?, hp = ?, intel = ?, energy_max = ?,
         power = ?, deified_at = ?, updated_at = ? WHERE id = ?`,
    )
    .bind(m.level, m.exp, m.atk, m.def, m.hp, m.intel, m.energy_max, power, deifiedAt, now, pet.id)
    .run()
  await maybeOpenRoom(db, pet.owner_id, cfg)
  return {
    ...pet,
    level: m.level,
    exp: m.exp,
    atk: m.atk,
    def: m.def,
    hp: m.hp,
    intel: m.intel,
    energy_max: m.energy_max,
    power,
    deified_at: deifiedAt,
    updated_at: now,
  }
}

/* ---------------- 生成新灵宠 ---------------- */

interface PetSpec {
  name: string
  gender: string
  element: string
  rarity: string
  atk: number
  def: number
  hp: number
  intel: number
  speciesId?: string | null
  /** 新品种可指定初始等级（默认 1） */
  level?: number
}

const NAME_HEADS: Record<string, string[]> = {
  metal: ['金', '银', '铁', '锋'],
  wood: ['木', '青', '藤', '叶'],
  water: ['水', '露', '汐', '澜'],
  fire: ['火', '焰', '炎', '炽'],
  earth: ['土', '岩', '砂', '岩'],
  light: ['光', '曦', '曜', '明'],
  dark: ['暗', '夜', '影', '幽'],
}
const NAME_TAILS = ['灵', '宝', '团', '儿', '兽', '喵', '星', '芽', '露', '尾']

function randomPetName(element: string): string {
  const heads = NAME_HEADS[element] ?? ['小']
  return heads[randomInt(0, heads.length - 1)] + NAME_TAILS[randomInt(0, NAME_TAILS.length - 1)]
}

/**
 * 按稀有度挑品种：
 *  - 该级别的专用品种池有货 → 只从里面抽
 *  - 否则看「不限级别」的品种（rarity 为空）
 *  - 都没有 → null（退回元素字占位 + 随机名字）
 */
function pickSpeciesForRarity(speciesPool: PetSpeciesRow[], rarity: PetRarity): PetSpeciesRow | null {
  if (speciesPool.length === 0) return null
  const exact = speciesPool.filter((s) => s.rarity === rarity)
  if (exact.length > 0) return exact[randomInt(0, exact.length - 1)]
  const anyRarity = speciesPool.filter((s) => !s.rarity)
  if (anyRarity.length > 0) return anyRarity[randomInt(0, anyRarity.length - 1)]
  return null
}

function rollSpec(cfg: PetConfig, speciesPool: PetSpeciesRow[], minRarity?: PetRarity): PetSpec {
  const rarity = minRarity ? rollRarityAtLeast(minRarity, cfg) : rollRarity(cfg)
  const range = cfg.stats.initialRanges[rarity]
  const element = ELEMENTS[randomInt(0, ELEMENTS.length - 1)]
  const species = pickSpeciesForRarity(speciesPool, rarity)
  const fixedGender =
    species?.gender === 'female' || species?.gender === 'male' || species?.gender === 'neutral'
      ? species.gender
      : null
  const gender =
    fixedGender ?? (['female', 'male', 'neutral'] as const)[randomInt(0, 2)]
  return {
    name: species ? species.name : randomPetName(element),
    gender,
    element,
    rarity,
    atk: randomInt(range.atk[0], range.atk[1]),
    def: randomInt(range.def[0], range.def[1]),
    hp: randomInt(range.hp[0], range.hp[1]),
    intel: randomInt(range.intel[0], range.intel[1]),
    speciesId: species?.id ?? null,
    level: Math.max(1, Math.floor(Number(species?.base_level ?? 1) || 1)),
  }
}

async function insertPet(
  db: DB,
  ownerId: string,
  spec: PetSpec,
  cfg: PetConfig,
  opts: { shown?: boolean } = {},
): Promise<PetRow> {
  const id = randomHex(8)
  const now = nowIso()
  const energyMax = energyCapOf(cfg)
  const mood = rollMood(cfg)
  const rarityCap = cfg.level.caps[spec.rarity as PetRarity] ?? 0
  const wantedLevel = Math.max(1, Math.floor(Number(spec.level ?? 1) || 1))
  const startLevel = rarityCap > 0 ? Math.min(wantedLevel, rarityCap) : wantedLevel
  let startAtk = spec.atk
  let startDef = spec.def
  let startHp = spec.hp
  let startIntel = spec.intel
  for (let l = 1; l < startLevel; l += 1) {
    const factor = 1 + l / 100
    startAtk += round(spec.atk * cfg.level.growthRate * factor)
    startDef += round(spec.def * cfg.level.growthRate * factor)
    startHp += round(spec.hp * cfg.level.growthRate * factor)
    startIntel += round(spec.intel * cfg.level.growthRate * factor)
  }
  const power = powerOf({ atk: startAtk, def: startDef, hp: startHp, intel: startIntel }, cfg)
  await db
    .prepare(
      `INSERT INTO pets (id, owner_id, species_id, name, gender, element, rarity, level, exp,
         atk, def, hp, intel, energy, energy_max, energy_at, mood, status, power,
         base_atk, base_def, base_hp, base_intel, shown, daily_date, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, 'alive', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      id,
      ownerId,
      spec.speciesId ?? null,
      spec.name,
      spec.gender,
      spec.element,
      spec.rarity,
      startLevel,
      startAtk,
      startDef,
      startHp,
      startIntel,
      energyMax,
      energyMax,
      now,
      mood,
      power,
      spec.atk,
      spec.def,
      spec.hp,
      spec.intel,
      opts.shown ? 1 : 0,
      dayKey(),
      now,
      now,
    )
    .run()
  const row = await petById(db, id)
  if (!row) throw new Error('灵宠创建失败')
  return row
}

/* ---------------- 积分 ---------------- */

async function spendPoints(db: DB, userId: string, cost: number): Promise<boolean> {
  if (cost <= 0) return true
  const res = await db
    .prepare(
      'UPDATE user_stats SET points = points - ?, updated_at = ? WHERE user_id = ? AND points >= ?',
    )
    .bind(cost, nowIso(), userId, cost)
    .run()
  return res.changes > 0
}

async function addPoints(db: DB, userId: string, amount: number): Promise<void> {
  if (amount <= 0) return
  await db
    .prepare(
      `INSERT INTO user_stats (user_id, points, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET points = points + ?, updated_at = ?`,
    )
    .bind(userId, amount, nowIso(), amount, nowIso())
    .run()
}

async function addLedger(
  db: DB,
  userId: string,
  delta: number,
  kind: string,
  ref: string | null = null,
): Promise<void> {
  await db
    .prepare(
      'INSERT INTO pet_point_ledger (id, user_id, delta, kind, ref, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    )
    .bind(randomHex(8), userId, delta, kind, ref, nowIso())
    .run()
}

async function hasStarter(db: DB, userId: string): Promise<boolean> {
  const row = await db
    .prepare("SELECT 1 AS x FROM pet_draws WHERE user_id = ? AND kind = 'starter' LIMIT 1")
    .bind(userId)
    .first<{ x: number }>()
  return Boolean(row)
}

/* ---------------- 新手任务 ---------------- */

async function bumpQuest(db: DB, userId: string, key: string, delta: number, cfg: PetConfig): Promise<void> {
  const quest = cfg.quests.find((q) => q.key === key)
  if (!quest) return
  // 还没有灵宠时不消耗任务（否则会完成却没地方发经验，新手任务就凑不够 4500 了）
  const hasPet = await db
    .prepare('SELECT 1 AS x FROM pets WHERE owner_id = ? LIMIT 1')
    .bind(userId)
    .first<{ x: number }>()
  if (!hasPet) return
  const need = quest.need ?? 1
  const row = await db
    .prepare('SELECT progress, completed_at FROM pet_quests WHERE user_id = ? AND quest_key = ?')
    .bind(userId, key)
    .first<{ progress: number; completed_at: string | null }>()
  if (row?.completed_at) return
  const nextProgress = Math.min(need, Math.max(Number(row?.progress ?? 0), 0) + delta)
  await db
    .prepare(
      `INSERT INTO pet_quests (user_id, quest_key, progress) VALUES (?, ?, ?)
       ON CONFLICT(user_id, quest_key) DO UPDATE SET
         progress = MAX(pet_quests.progress, excluded.progress)`,
    )
    .bind(userId, key, nextProgress)
    .run()
  if (nextProgress >= need) {
    const claimed = await db
      .prepare(
        'UPDATE pet_quests SET completed_at = ? WHERE user_id = ? AND quest_key = ? AND completed_at IS NULL',
      )
      .bind(nowIso(), userId, key)
      .run()
    if (claimed.changes > 0 && quest.exp > 0) {
      const first = await db
        .prepare('SELECT * FROM pets WHERE owner_id = ? ORDER BY created_at ASC, id ASC LIMIT 1')
        .bind(userId)
        .first<PetRow>()
      if (first) await giveExp(db, first, quest.exp, cfg)
    }
    await ensureNewbieLevel10(db, userId, cfg)
  }
}

/**
 * 新手保底：7 个新手任务全部完成后，第一只灵宠一定要到 Lv.10。
 * 正常经验是 300+500+500+700+200+200+2100 = 4500 = 1→10 级所需；
 * 这里再做一次差额补齐（历史漏发 / 任何稀有度都保证到 10 级）。
 */
async function ensureNewbieLevel10(db: DB, userId: string, cfg: PetConfig): Promise<void> {
  const rows = await db
    .prepare('SELECT quest_key, completed_at FROM pet_quests WHERE user_id = ?')
    .bind(userId)
    .all<{ quest_key: string; completed_at: string | null }>()
  const done = new Map(rows.map((r) => [r.quest_key, Boolean(r.completed_at)]))
  if (!cfg.quests.every((q) => done.get(q.key))) return

  const first = await db
    .prepare('SELECT * FROM pets WHERE owner_id = ? ORDER BY created_at ASC, id ASC LIMIT 1')
    .bind(userId)
    .first<PetRow>()
  if (!first || first.level >= 10) return

  let need = 0
  if (first.level < 10) {
    need += Math.max(0, first.level * cfg.level.expPerLevel - first.exp)
    for (let l = first.level + 1; l < 10; l += 1) need += l * cfg.level.expPerLevel
  }
  if (need > 0) await giveExp(db, first, need, cfg)
}

async function questView(db: DB, userId: string, cfg: PetConfig) {
  const rows = await db
    .prepare('SELECT quest_key, progress, completed_at FROM pet_quests WHERE user_id = ?')
    .bind(userId)
    .all<{ quest_key: string; progress: number; completed_at: string | null }>()
  const map = new Map(rows.map((r) => [r.quest_key, r]))
  return cfg.quests.map((q) => {
    const need = q.need ?? 1
    const row = map.get(q.key)
    return {
      key: q.key,
      exp: q.exp,
      need,
      progress: Math.min(need, Number(row?.progress ?? 0)),
      completed: Boolean(row?.completed_at),
    }
  })
}

/* ---------------- 战斗 ---------------- */

interface BattleSide {
  id: string
  name: string
  level: number
  atk: number
  def: number
  hp: number
  maxHp: number
  intel: number
  element: string
  power: number
  rarity: string
}

interface BattleRound {
  round: number
  side: 'attacker' | 'defender'
  damage: number
  hpAttacker: number
  hpDefender: number
}

function elementMultiplier(attacker: string, defender: string, cfg: PetConfig): number {
  const cycle = cfg.elements.cycle
  const i = cycle.indexOf(attacker as PetElement)
  const j = cycle.indexOf(defender as PetElement)
  if (i >= 0 && j >= 0 && (i + 1) % cycle.length === j) return 1 + cfg.elements.counterBonus
  const opp = cfg.elements.opposed
  if (opp.length === 2) {
    if ((attacker === opp[0] && defender === opp[1]) || (attacker === opp[1] && defender === opp[0])) {
      return 1 + cfg.elements.counterBonus
    }
  }
  return 1
}

function simulateBattle(attacker: BattleSide, defender: BattleSide, cfg: PetConfig) {
  let hpA = attacker.maxHp
  let hpD = defender.maxHp
  const rounds: BattleRound[] = []
  let first: 'attacker' | 'defender'
  if (attacker.intel > defender.intel) first = 'attacker'
  else if (defender.intel > attacker.intel) first = 'defender'
  else first = randomFloat() < 0.5 ? 'attacker' : 'defender'

  const b = cfg.battle
  const damageOf = (from: BattleSide, to: BattleSide) => {
    const raw = (from.atk - to.def * b.defenseFactor) * b.damageScale
    const mult = elementMultiplier(from.element, to.element, cfg)
    const roll = b.randMin + randomFloat() * (b.randMax - b.randMin)
    return Math.max(1, round(raw * mult * roll))
  }

  let side = first
  let finished = false
  for (let round = 1; round <= b.maxRounds && !finished; round += 1) {
    if (side === 'attacker') {
      const dmg = damageOf(attacker, defender)
      hpD -= dmg
      rounds.push({ round, side: 'attacker', damage: dmg, hpAttacker: Math.max(0, hpA), hpDefender: Math.max(0, hpD) })
      if (hpD <= 0) finished = true
    } else {
      const dmg = damageOf(defender, attacker)
      hpA -= dmg
      rounds.push({ round, side: 'defender', damage: dmg, hpAttacker: Math.max(0, hpA), hpDefender: Math.max(0, hpD) })
      if (hpA <= 0) finished = true
    }
    side = side === 'attacker' ? 'defender' : 'attacker'
  }

  let winnerSide: 'attacker' | 'defender'
  if (hpD <= 0) winnerSide = 'attacker'
  else if (hpA <= 0) winnerSide = 'defender'
  else {
    const ratioA = hpA / Math.max(1, attacker.maxHp)
    const ratioD = hpD / Math.max(1, defender.maxHp)
    if (ratioA > ratioD) winnerSide = 'attacker'
    else if (ratioD > ratioA) winnerSide = 'defender'
    else if (attacker.power > defender.power) winnerSide = 'attacker'
    else if (defender.power > attacker.power) winnerSide = 'defender'
    else winnerSide = randomFloat() < 0.5 ? 'attacker' : 'defender'
  }

  return {
    winnerSide,
    rounds,
    firstSide: first,
    hpAttacker: Math.max(0, hpA),
    hpDefender: Math.max(0, hpD),
    maxRounds: b.maxRounds,
  }
}

function battleSide(p: PetRow): BattleSide {
  return {
    id: p.id,
    name: p.name,
    level: p.level,
    atk: p.atk,
    def: p.def,
    hp: p.hp,
    maxHp: p.hp,
    intel: p.intel,
    element: p.element,
    power: p.power,
    rarity: p.rarity,
  }
}

/* ---------------- 预置品种（400 个） ---------------- */

/** 把 400 个预置品种插进库里（幂等：已有 id 不覆盖，管理员改过的保留） */
export async function ensurePetSpeciesSeed(db: DB): Promise<void> {
  const mark = await db
    .prepare("SELECT value FROM settings WHERE key = 'pet_species_seed'")
    .first<{ value: string }>()
  if (mark?.value === PET_SPECIES_SEED_VERSION) return

  const now = nowIso()
  // Cloudflare D1 每条 SQL 最多 100 个绑定参数：每行 8 个 → 每批 10 行（80 个）最安全
  const chunk = 10
  for (let i = 0; i < PET_SPECIES_SEED.length; i += chunk) {
    const rows = PET_SPECIES_SEED.slice(i, i + chunk)
    const sql = `INSERT OR IGNORE INTO pet_species
      (id, name, image_url, rarity, description, active, sort, created_at, updated_at)
      VALUES ${rows.map(() => '(?, ?, ?, ?, ?, 1, ?, ?, ?)').join(', ')}`
    const binds: (string | number | null)[] = []
    rows.forEach((sp, idx) => {
      binds.push(sp.id, sp.name, sp.imageUrl, sp.rarity, sp.description, i + idx, now, now)
    })
    await db.prepare(sql).bind(...binds).run()
  }
  await db
    .prepare(
      "INSERT INTO settings (key, value) VALUES ('pet_species_seed', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    )
    .bind(PET_SPECIES_SEED_VERSION)
    .run()
}

/* ---------------- 数值平衡迁移（2026-12-26：四维 ÷10） ---------------- */

/**
 * 旧灵宠的四维也一起 ÷10（一次性）。战力按新公式重算，档位基本保持原样。
 * 待选的十连批次里的四维也一起缩放。
 */
export async function ensurePetBalanceV2(db: DB): Promise<void> {
  const mark = await db
    .prepare("SELECT value FROM settings WHERE key = 'pet_balance_version'")
    .first<{ value: string }>()
  // 版本标记是只增的：一旦到 2/3/4 就不能再跑 v2（否则会反复 ÷10）
  if (mark && Number(mark.value) >= 2) return
  const cfg = await getPetConfig(db)

  const rows = await db
    .prepare(
      'SELECT id, atk, def, hp, intel, base_atk, base_def, base_hp, base_intel FROM pets',
    )
    .all<{
      id: string
      atk: number
      def: number
      hp: number
      intel: number
      base_atk: number
      base_def: number
      base_hp: number
      base_intel: number
    }>()
  for (const r of rows) {
    const atk = Math.max(1, Math.round(Number(r.atk) / 10))
    const def = Math.max(1, Math.round(Number(r.def) / 10))
    const hp = Math.max(1, Math.round(Number(r.hp) / 10))
    const intel = Math.max(1, Math.round(Number(r.intel) / 10))
    const baseAtk = Math.max(1, Math.round(Number(r.base_atk) / 10))
    const baseDef = Math.max(1, Math.round(Number(r.base_def) / 10))
    const baseHp = Math.max(1, Math.round(Number(r.base_hp) / 10))
    const baseIntel = Math.max(1, Math.round(Number(r.base_intel) / 10))
    const power = powerOf({ atk, def, hp, intel }, cfg)
    await db
      .prepare(
        `UPDATE pets SET atk = ?, def = ?, hp = ?, intel = ?, base_atk = ?, base_def = ?,
           base_hp = ?, base_intel = ?, power = ? WHERE id = ?`,
      )
      .bind(atk, def, hp, intel, baseAtk, baseDef, baseHp, baseIntel, power, r.id)
      .run()
  }

  const batches = await db
    .prepare("SELECT id, items FROM pet_batches WHERE status = 'pending'")
    .all<{ id: string; items: string }>()
  for (const b of batches) {
    try {
      const items = JSON.parse(b.items) as Array<Record<string, unknown>>
      for (const it of items) {
        for (const k of ['atk', 'def', 'hp', 'intel']) {
          it[k] = Math.max(1, Math.round(Number(it[k]) / 10))
        }
      }
      await db.prepare('UPDATE pet_batches SET items = ? WHERE id = ?').bind(JSON.stringify(items), b.id).run()
    } catch {
      /* 坏数据跳过 */
    }
  }

  await db
    .prepare(
      "INSERT INTO settings (key, value) VALUES ('pet_balance_version', '2') ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    )
    .run()
}

/* ---------------- 数值平衡 v3（2026-12-26：稀有+ 初始战力档下调） ---------------- */

const PET_BALANCE_V2_BANDS: Record<string, [number, number]> = {
  common: [150, 1888],
  rare: [2888, 8888],
  epic: [10888, 15288],
  legend: [28888, 58888],
  collection: [88888, 188888],
}

const PET_BALANCE_V3_BANDS: Record<string, [number, number]> = {
  common: [150, 2000],
  rare: [1500, 4000],
  epic: [3000, 8000],
  legend: [5000, 10000],
  collection: [8000, 15000],
}

/** 把一只旧（v2 档位）灵宠的四维按「旧档位里的相对位置」映射进新档位 */
function v3ScaledStats(
  stats: { atk: number; def: number; hp: number; intel: number },
  rarity: string,
  cfg: PetConfig,
): { atk: number; def: number; hp: number; intel: number; factor: number } {
  const oldB = PET_BALANCE_V2_BANDS[rarity] ?? PET_BALANCE_V2_BANDS.common
  const newB = PET_BALANCE_V3_BANDS[rarity] ?? PET_BALANCE_V3_BANDS.common
  const oldPower = powerOf(stats, cfg)
  const pct = Math.min(1, Math.max(0, (oldPower - oldB[0]) / (oldB[1] - oldB[0])))
  const target = newB[0] + pct * (newB[1] - newB[0])

  let factor = target / Math.max(1, oldPower)
  let out = { atk: 1, def: 1, hp: 1, intel: 1 }
  for (let attempt = 0; attempt < 8; attempt += 1) {
    out = {
      atk: Math.max(1, Math.round(stats.atk * factor)),
      def: Math.max(1, Math.round(stats.def * factor)),
      hp: Math.max(1, Math.round(stats.hp * factor)),
      intel: Math.max(1, Math.round(stats.intel * factor)),
    }
    const np = powerOf(out, cfg)
    if (np >= newB[0] && np <= newB[1]) break
    factor *= target / Math.max(1, np)
  }
  return { ...out, factor }
}

/** v3 迁移：已有灵宠按稀有度映射到新战力档（一次性） */
export async function ensurePetBalanceV3(db: DB): Promise<void> {
  const mark = await db
    .prepare("SELECT value FROM settings WHERE key = 'pet_balance_version'")
    .first<{ value: string }>()
  if (mark && Number(mark.value) >= 3) return
  const cfg = await getPetConfig(db)

  const rows = await db
    .prepare(
      'SELECT id, rarity, atk, def, hp, intel, base_atk, base_def, base_hp, base_intel FROM pets',
    )
    .all<{
      id: string
      rarity: string
      atk: number
      def: number
      hp: number
      intel: number
      base_atk: number
      base_def: number
      base_hp: number
      base_intel: number
    }>()
  for (const r of rows) {
    const scaled = v3ScaledStats(r, r.rarity, cfg)
    const power = powerOf(scaled, cfg)
    const f = scaled.factor
    await db
      .prepare(
        `UPDATE pets SET atk = ?, def = ?, hp = ?, intel = ?, base_atk = ?, base_def = ?,
           base_hp = ?, base_intel = ?, power = ? WHERE id = ?`,
      )
      .bind(
        scaled.atk,
        scaled.def,
        scaled.hp,
        scaled.intel,
        Math.max(1, Math.round(Number(r.base_atk) * f)),
        Math.max(1, Math.round(Number(r.base_def) * f)),
        Math.max(1, Math.round(Number(r.base_hp) * f)),
        Math.max(1, Math.round(Number(r.base_intel) * f)),
        power,
        r.id,
      )
      .run()
  }

  const batches = await db
    .prepare("SELECT id, items FROM pet_batches WHERE status = 'pending'")
    .all<{ id: string; items: string }>()
  for (const b of batches) {
    try {
      const items = JSON.parse(b.items) as Array<Record<string, unknown>>
      for (const it of items) {
        const cur = {
          atk: Number(it.atk),
          def: Number(it.def),
          hp: Number(it.hp),
          intel: Number(it.intel),
        }
        const scaled = v3ScaledStats(cur, String(it.rarity ?? 'common'), cfg)
        it.atk = scaled.atk
        it.def = scaled.def
        it.hp = scaled.hp
        it.intel = scaled.intel
      }
      await db
        .prepare('UPDATE pet_batches SET items = ? WHERE id = ?')
        .bind(JSON.stringify(items), b.id)
        .run()
    } catch {
      /* 坏数据跳过 */
    }
  }

  await db
    .prepare(
      "INSERT INTO settings (key, value) VALUES ('pet_balance_version', '3') ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    )
    .run()
}

/* ---------------- 数值平衡 v4：修复被压扁的存量灵宠 ---------------- */

function unitHash(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return (h >>> 0) / 4294967296
}

/** 把四维按 factor 缩放到最接近 target 的战力（反复微调，避免取整偏差） */
function rescaleStatsToPower(
  stats: { atk: number; def: number; hp: number; intel: number },
  target: number,
  cfg: PetConfig,
): { atk: number; def: number; hp: number; intel: number; factor: number } {
  let factor = target / Math.max(1, powerOf(stats, cfg))
  let out = { atk: 1, def: 1, hp: 1, intel: 1 }
  for (let attempt = 0; attempt < 12; attempt += 1) {
    out = {
      atk: Math.max(1, Math.round(stats.atk * factor)),
      def: Math.max(1, Math.round(stats.def * factor)),
      hp: Math.max(1, Math.round(stats.hp * factor)),
      intel: Math.max(1, Math.round(stats.intel * factor)),
    }
    const np = powerOf(out, cfg)
    if (Math.abs(np - target) <= Math.max(1, target * 0.02)) break
    factor *= target / Math.max(1, np)
  }
  return { ...out, factor }
}

/**
 * v4：上一版 v3 迁移的版本守卫写错，导致每个请求循环压一次，存量灵宠被压到档位下限、同档全一样。
 * 这里用 id 的确定性哈希在新档位内重新铺开（一次性）。
 */
export async function ensurePetBalanceV4(db: DB): Promise<void> {
  const mark = await db
    .prepare("SELECT value FROM settings WHERE key = 'pet_balance_version'")
    .first<{ value: string }>()
  if (mark && Number(mark.value) >= 4) return
  const cfg = await getPetConfig(db)

  const rows = await db
    .prepare(
      'SELECT id, rarity, atk, def, hp, intel, base_atk, base_def, base_hp, base_intel FROM pets',
    )
    .all<{
      id: string
      rarity: string
      atk: number
      def: number
      hp: number
      intel: number
      base_atk: number
      base_def: number
      base_hp: number
      base_intel: number
    }>()
  for (const r of rows) {
    const band = PET_BALANCE_V3_BANDS[r.rarity] ?? PET_BALANCE_V3_BANDS.common
    const u = (unitHash(r.id + ':a') + unitHash(r.id + ':b')) / 2
    const target = Math.round(band[0] + u * (band[1] - band[0]))
    const scaled = rescaleStatsToPower(r, target, cfg)
    const f = scaled.factor
    await db
      .prepare(
        `UPDATE pets SET atk = ?, def = ?, hp = ?, intel = ?, base_atk = ?, base_def = ?,
           base_hp = ?, base_intel = ?, power = ? WHERE id = ?`,
      )
      .bind(
        scaled.atk,
        scaled.def,
        scaled.hp,
        scaled.intel,
        Math.max(1, Math.round(Number(r.base_atk) * f)),
        Math.max(1, Math.round(Number(r.base_def) * f)),
        Math.max(1, Math.round(Number(r.base_hp) * f)),
        Math.max(1, Math.round(Number(r.base_intel) * f)),
        powerOf(scaled, cfg),
        r.id,
      )
      .run()
  }

  const batches = await db
    .prepare("SELECT id, items FROM pet_batches WHERE status = 'pending'")
    .all<{ id: string; items: string }>()
  for (const b of batches) {
    try {
      const items = JSON.parse(b.items) as Array<Record<string, unknown>>
      items.forEach((it, idx) => {
        const band = PET_BALANCE_V3_BANDS[String(it.rarity ?? 'common')] ?? PET_BALANCE_V3_BANDS.common
        const u = (unitHash(b.id + ':' + idx + ':a') + unitHash(b.id + ':' + idx + ':b')) / 2
        const target = Math.round(band[0] + u * (band[1] - band[0]))
        const cur = {
          atk: Number(it.atk),
          def: Number(it.def),
          hp: Number(it.hp),
          intel: Number(it.intel),
        }
        const scaled = rescaleStatsToPower(cur, target, cfg)
        it.atk = scaled.atk
        it.def = scaled.def
        it.hp = scaled.hp
        it.intel = scaled.intel
      })
      await db
        .prepare('UPDATE pet_batches SET items = ? WHERE id = ?')
        .bind(JSON.stringify(items), b.id)
        .run()
    } catch {
      /* 坏数据跳过 */
    }
  }

  await db
    .prepare(
      "INSERT INTO settings (key, value) VALUES ('pet_balance_version', '4') ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    )
    .run()
}

/* ---------------- 灵宠商店道具 / 个人仓库 / 每日签到 ---------------- */

export interface PetItemRow {
  id: string
  name: string
  description: string
  kind: string
  value: number
  price: number
  active: number
  sort: number
  limit_enabled: number
  limit_count: number
  created_at: string
  updated_at: string
}

export const DEFAULT_PET_ITEMS = [
  {
    id: 'exp_pill',
    name: '经验丹',
    description: '使用后让一只灵宠获得 100 经验。',
    kind: 'exp_pill',
    value: 100,
    price: 100,
    sort: 1,
  },
  {
    id: 'revive_card',
    name: '复活卡',
    description: '让一只死亡的灵宠复活。',
    kind: 'revive',
    value: 1,
    price: 500,
    sort: 2,
  },  {
    id: 'energy_pill_low',
    name: '聚气丹',
    description: '恢复 50% 精力。',
    kind: 'energy_pill_low',
    value: 50,
    price: 120,
    sort: 3,
  },
  {
    id: 'energy_pill_high',
    name: '九转回灵丹',
    description: '回满精力，并有机会获得「灵光护体」：行动经验 +50%（2 小时）。',
    kind: 'energy_pill_high',
    value: 100,
    price: 400,
    sort: 4,
  },  {
    id: 'cleanse_pill',
    name: '清心涤尘丹',
    description: '清除一切负面效果（不能复活），并把心情平复为一般。',
    kind: 'cleanse',
    value: 1,
    price: 800,
    sort: 5,
  },
]

export async function ensurePetItemsSeed(db: DB): Promise<void> {
  const mark = await db
    .prepare("SELECT value FROM settings WHERE key = 'pet_items_seed'")
    .first<{ value: string }>()
  if (mark?.value === '3') return
  const now = nowIso()
  for (const it of DEFAULT_PET_ITEMS) {
    await db
      .prepare(
        `INSERT OR IGNORE INTO pet_items (id, name, description, kind, value, price, active, sort, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
      )
      .bind(it.id, it.name, it.description, it.kind, it.value, it.price, it.sort, now, now)
      .run()
  }
  await db
    .prepare(
      "INSERT INTO settings (key, value) VALUES ('pet_items_seed', '3') ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    )
    .run()
}

function petItemView(it: PetItemRow) {
  return {
    id: it.id,
    name: it.name,
    description: it.description,
    kind: it.kind,
    value: Number(it.value),
    price: Number(it.price),
    active: it.active === 1,
    sort: Number(it.sort),
    limitEnabled: it.limit_enabled === 1,
    limitCount: Number(it.limit_count ?? 0),
  }
}

async function addInventory(db: DB, userId: string, itemId: string, amount: number): Promise<void> {
  if (amount <= 0) return
  await db
    .prepare(
      `INSERT INTO pet_inventory (user_id, item_id, count, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(user_id, item_id) DO UPDATE SET count = count + excluded.count, updated_at = excluded.updated_at`,
    )
    .bind(userId, itemId, amount, nowIso())
    .run()
}

async function spendInventory(
  db: DB,
  userId: string,
  itemId: string,
  amount: number,
): Promise<boolean> {
  const res = await db
    .prepare(
      'UPDATE pet_inventory SET count = count - ?, updated_at = ? WHERE user_id = ? AND item_id = ? AND count >= ?',
    )
    .bind(amount, nowIso(), userId, itemId, amount)
    .run()
  return res.changes > 0
}

/** 每日签到（北京时间 0 点刷新）；返回是否刚签、连续天数、奖励 */
async function doPetCheckin(
  db: DB,
  userId: string,
  cfg: PetConfig,
): Promise<{
  justChecked: boolean
  streak: number
  reward: { points: number; items: Array<{ itemId: string; name: string; count: number }> } | null
}> {
  const today = dayKey()
  const row = await db
    .prepare('SELECT last_date, streak FROM pet_checkins WHERE user_id = ?')
    .bind(userId)
    .first<{ last_date: string; streak: number }>()
  if (row?.last_date === today) {
    return { justChecked: false, streak: Number(row.streak ?? 0), reward: null }
  }
  const yesterday = new Date(Date.now() + 8 * 3600_000 - 86400_000).toISOString().slice(0, 10)
  const streak = row?.last_date === yesterday ? Number(row.streak ?? 0) + 1 : 1
  const r = cfg.checkin
  await addPoints(db, userId, r.points)
  await addLedger(db, userId, r.points, 'checkin', today)
  const rewardItems: Array<{ itemId: string; name: string; count: number }> = []
  for (const it of r.items ?? []) {
    const itemId = String(it?.itemId ?? '')
    const count = Math.max(0, Math.floor(Number(it?.count) || 0))
    if (!itemId || count <= 0) continue
    await addInventory(db, userId, itemId, count)
    const itemRow = await db
      .prepare('SELECT name FROM pet_items WHERE id = ?')
      .bind(itemId)
      .first<{ name: string }>()
    rewardItems.push({ itemId, name: itemRow?.name ?? itemId, count })
  }
  await db
    .prepare(
      `INSERT INTO pet_checkins (user_id, last_date, streak, total, updated_at)
       VALUES (?, ?, ?, 1, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         last_date = excluded.last_date,
         streak = excluded.streak,
         total = pet_checkins.total + 1,
         updated_at = excluded.updated_at`,
    )
    .bind(userId, today, streak, nowIso())
    .run()
  return {
    justChecked: true,
    streak,
    reward: { points: r.points, items: rewardItems },
  }
}

/* ---------------- 精力规则迁移（2026-12-26：恢复制 + 统一 100） ---------------- */

export async function ensurePetEnergyRules(db: DB): Promise<void> {
  const mark = await db
    .prepare("SELECT value FROM settings WHERE key = 'pet_energy_rules_v2'")
    .first<{ value: string }>()
  if (mark?.value === '1') return
  const now = nowIso()
  await db
    .prepare(
      'UPDATE pets SET energy_max = 100, energy = MIN(energy, 100), energy_at = COALESCE(energy_at, ?), updated_at = ?',
    )
    .bind(now, now)
    .run()
  await db
    .prepare(
      "INSERT INTO settings (key, value) VALUES ('pet_energy_rules_v2', '1') ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    )
    .run()
}

/* ---------------- 升级成长率重平衡（2026-12-26：0.002 → 0.03） ---------------- */

/** 按照旧的每级公式（按级取整）累计 level 次升级的成长差额 */
function growthDeltaFor(base: number, level: number, oldRate: number, newRate: number): number {
  let delta = 0
  for (let l = 1; l < level; l += 1) {
    const factor = 1 + l / 100
    delta += Math.round(base * newRate * factor) - Math.round(base * oldRate * factor)
  }
  return delta
}

export async function ensurePetGrowthRebalance(db: DB): Promise<void> {
  const mark = await db
    .prepare("SELECT value FROM settings WHERE key = 'pet_growth_rebalance_v2'")
    .first<{ value: string }>()
  if (mark?.value === '1') return

  const cfg = await getPetConfig(db)
  const oldRate = Number(cfg.level.growthRate)
  const newRate = Math.max(oldRate, DEFAULT_PET_CONFIG.level.growthRate)
  if (newRate !== oldRate) {
    cfg.level.growthRate = newRate
    await savePetConfig(db, cfg)
  }

  const rows = await db
    .prepare(
      'SELECT id, level, atk, def, hp, intel, base_atk, base_def, base_hp, base_intel FROM pets',
    )
    .all<{
      id: string
      level: number
      atk: number
      def: number
      hp: number
      intel: number
      base_atk: number
      base_def: number
      base_hp: number
      base_intel: number
    }>()
  for (const r of rows) {
    if (r.level <= 1) continue
    const atk = r.atk + growthDeltaFor(r.base_atk, r.level, oldRate, newRate)
    const def = r.def + growthDeltaFor(r.base_def, r.level, oldRate, newRate)
    const hp = r.hp + growthDeltaFor(r.base_hp, r.level, oldRate, newRate)
    const intel = r.intel + growthDeltaFor(r.base_intel, r.level, oldRate, newRate)
    const power = powerOf({ atk, def, hp, intel }, cfg)
    await db
      .prepare(
        'UPDATE pets SET atk = ?, def = ?, hp = ?, intel = ?, power = ?, updated_at = ? WHERE id = ?',
      )
      .bind(atk, def, hp, intel, power, nowIso(), r.id)
      .run()
  }

  await db
    .prepare(
      "INSERT INTO settings (key, value) VALUES ('pet_growth_rebalance_v2', '1') ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    )
    .run()
}

/* ---------------- 前期经验加成提高（2026-12-27：1.5 → 3） ---------------- */

export async function ensurePetExpBoostV3(db: DB): Promise<void> {
  const mark = await db
    .prepare("SELECT value FROM settings WHERE key = 'pet_exp_boost_v3'")
    .first<{ value: string }>()
  if (mark?.value === '1') return
  const cfg = await getPetConfig(db)
  const target = Math.max(
    Number(cfg.level.earlyExpBoost) || 0,
    DEFAULT_PET_CONFIG.level.earlyExpBoost,
  )
  if (target !== cfg.level.earlyExpBoost) {
    cfg.level.earlyExpBoost = target
    await savePetConfig(db, cfg)
  }
  await db
    .prepare(
      "INSERT INTO settings (key, value) VALUES ('pet_exp_boost_v3', '1') ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    )
    .run()
}

/* ---------------- 配置校验（后台保存时） ---------------- */

function validatePetConfig(cfg: PetConfig): string | null {
  const sum = RARITIES.reduce((s, r) => s + Number(cfg.gacha.rates[r] ?? 0), 0)
  if (!(Math.abs(sum - 1) < 0.001)) return '五档概率合计必须等于 100%'
  for (const r of RARITIES) {
    if (!Number.isFinite(cfg.gacha.rates[r]) || cfg.gacha.rates[r] < 0) return `${r} 的概率不合法`
  }
  if (!(cfg.gacha.singleCost >= 0) || !(cfg.gacha.tenCost >= 0)) return '抽取价格不能为负'
  if (!(cfg.gacha.tenAbandonRefundRate >= 0) || !(cfg.gacha.tenAbandonRefundRate <= 1)) {
    return '十连放弃返还比例要在 0~1 之间'
  }
  if (!(cfg.level.expPerLevel > 0)) return '经验系数必须大于 0'
  if (!(cfg.level.growthRate >= 0)) return '成长系数不能为负'
  if (!(cfg.battle.maxRounds > 0)) return '最大回合数必须大于 0'
  if (!(cfg.power.atkDefWeight >= 0)) return '战力权重不合法'
  if (!(cfg.battle.damageScale >= 0)) return '伤害倍数不合法'
  if (!(cfg.battle.dailyLimit >= 0)) return '每日对战次数不能为负'
  if (!(cfg.deify.minLevel >= 1) || !(cfg.deify.minPower >= 0)) return '封神门槛不合法'
  if (!(cfg.slots.max >= 1)) return '小窝格数不合法'
  if (!Array.isArray(cfg.slots.unlockCost) || cfg.slots.unlockCost.length < cfg.slots.max + 1) {
    return '扩位价格表长度不够'
  }
  if (!(cfg.naming.maxLength >= 1)) return '昵称长度不合法'
  return null
}

/* ---------------- 路由 ---------------- */

export interface PetActor {
  id: string
  name: string
  uid?: number | null
  verified: boolean
  role: string
  perms: string[]
}

export interface PetRouteInput {
  db: DB
  me: PetActor | null
  path: string
  method: string
  url: URL
  request: Request
}

/* ---------------- 每周天榜称号（每周一 00:00 北京时间结算 · 7 天有效） ---------------- */

function petWeekInfo(now = Date.now()): { weekKey: string; mondayStartUtc: number; nextMondayUtc: number } {
  const bj = new Date(now + 8 * 3600_000)
  const y = bj.getUTCFullYear()
  const m = bj.getUTCMonth()
  const d = bj.getUTCDate()
  const daysSinceMonday = (bj.getUTCDay() + 6) % 7
  const mondayStartUtc = Date.UTC(y, m, d) - 8 * 3600_000 - daysSinceMonday * 86_400_000
  const nextMondayUtc = mondayStartUtc + 7 * 86_400_000
  const weekKey = new Date(mondayStartUtc + 8 * 3600_000).toISOString().slice(0, 10)
  return { weekKey, mondayStartUtc, nextMondayUtc }
}

export function weeklyTitleForRank(rank: number): string {
  if (rank === 1) return '天榜·破晓执炬'
  if (rank === 2) return '天榜·守夜星辰'
  if (rank === 3) return '天榜·回声之刃'
  return '天榜·微光同行'
}

export function weeklyStyleForRank(rank: number): string {
  return rank <= 3 ? `tianbang${rank}` : 'tianbang4'
}

function parseJsonStringArray(raw: string | null | undefined): string[] {
  try {
    const v = JSON.parse(raw ?? '[]')
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

function parseJsonRecord(raw: string | null | undefined): Record<string, string> {
  try {
    const v = JSON.parse(raw ?? '{}')
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, string>) : {}
  } catch {
    return {}
  }
}

/** 结算规则版本：改榜单口径后可 +1，触发本周重新结算 */
const PET_WEEKLY_SETTLE_VERSION = '2'

function weeklySettleValue(weekKey: string): string {
  return `${weekKey}|v${PET_WEEKLY_SETTLE_VERSION}`
}

/** 每周一 00:00 后第一次访问时自动结算上一周的榜单（幂等，一周只结算一次） */
export async function ensurePetWeeklyTitles(db: DB): Promise<void> {
  const { weekKey, nextMondayUtc } = petWeekInfo()
  const settleValue = weeklySettleValue(weekKey)
  const cur = await db
    .prepare("SELECT value FROM settings WHERE key = 'pet_weekly_settle'")
    .first<{ value: string }>()
  if (cur?.value === settleValue) return

  await db
    .prepare("INSERT OR IGNORE INTO settings (key, value) VALUES ('pet_weekly_settle', '')")
    .run()
  const claim = await db
    .prepare("UPDATE settings SET value = ? WHERE key = 'pet_weekly_settle' AND value <> ?")
    .bind(settleValue, settleValue)
    .run()
  if (claim.changes === 0) return

  // 同一周重新结算（例如榜单口径变更）：先撤掉本周旧快照对应的称号，再重发
  const oldAwards = await db
    .prepare('SELECT user_id, title, expires_at FROM pet_weekly_titles WHERE week_key = ?')
    .bind(weekKey)
    .all<{ user_id: string; title: string; expires_at: string }>()
  for (const old of oldAwards) {
    const u = await db
      .prepare('SELECT titles, shown_titles, title_styles, title_expires FROM users WHERE id = ?')
      .bind(old.user_id)
      .first<{
        titles: string | null
        shown_titles: string | null
        title_styles: string | null
        title_expires: string | null
      }>()
    if (!u) continue
    const oldExp = parseJsonRecord(u.title_expires)
    // 只清理确实是这次周奖励发出去的（避免误删管理员/其它来源的同名称号）
    if (oldExp[old.title] !== old.expires_at) continue
    const oldTitles = parseJsonStringArray(u.titles).filter((t) => t !== old.title)
    const oldStyles = parseJsonRecord(u.title_styles)
    delete oldStyles[old.title]
    delete oldExp[old.title]
    const oldShown = parseJsonStringArray(u.shown_titles).filter((t) => t !== old.title)
    await db
      .prepare(
        'UPDATE users SET titles = ?, shown_titles = ?, title_styles = ?, title_expires = ? WHERE id = ?',
      )
      .bind(
        JSON.stringify(oldTitles),
        JSON.stringify(oldShown),
        JSON.stringify(oldStyles),
        JSON.stringify(oldExp),
        old.user_id,
      )
      .run()
  }
  await db.prepare('DELETE FROM pet_weekly_titles WHERE week_key = ?').bind(weekKey).run()

  const now = nowIso()
  const expiresAt = new Date(nextMondayUtc).toISOString()
  const top = await db
    .prepare(
      `SELECT p.id AS pet_id, p.owner_id, p.power FROM pets p
       WHERE p.id = (
         SELECT p2.id FROM pets p2 WHERE p2.owner_id = p.owner_id
         ORDER BY p2.power DESC, p2.level DESC, p2.created_at ASC, p2.id ASC LIMIT 1
       )
       ORDER BY p.power DESC, p.level DESC, p.created_at ASC LIMIT 20`,
    )
    .all<{ pet_id: string; owner_id: string; power: number }>()

  const seen = new Set<string>()
  for (let i = 0; i < top.length; i += 1) {
    const row = top[i]
    if (seen.has(row.owner_id)) continue // 同一账号只按最高名次发一个
    seen.add(row.owner_id)
    const rank = i + 1
    const title = weeklyTitleForRank(rank)
    const style = weeklyStyleForRank(rank)

    await db
      .prepare(
        `INSERT OR REPLACE INTO pet_weekly_titles
         (week_key, user_id, pet_id, rank, title, style, created_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(weekKey, row.owner_id, row.pet_id, rank, title, style, now, expiresAt)
      .run()

    const u = await db
      .prepare('SELECT titles, shown_titles, title_styles, title_expires FROM users WHERE id = ?')
      .bind(row.owner_id)
      .first<{
        titles: string | null
        shown_titles: string | null
        title_styles: string | null
        title_expires: string | null
      }>()
    if (!u) continue

    const titles = parseJsonStringArray(u.titles)
    if (!titles.includes(title)) titles.push(title)
    const styles = parseJsonRecord(u.title_styles)
    styles[title] = style
    const exp = parseJsonRecord(u.title_expires)
    exp[title] = expiresAt

    const shownAll = parseJsonStringArray(u.shown_titles)
    const liveShown = shownAll.filter((t) => !exp[t] || exp[t] > now)
    const shown = [title, ...liveShown.filter((t) => t !== title)].slice(0, 3)

    await db
      .prepare(
        'UPDATE users SET titles = ?, shown_titles = ?, title_styles = ?, title_expires = ? WHERE id = ?',
      )
      .bind(JSON.stringify(titles), JSON.stringify(shown), JSON.stringify(styles), JSON.stringify(exp), row.owner_id)
      .run()
  }
}

/* ---------------- 抽卡保底 ---------------- */

async function petPityTotalDraws(db: DB, userId: string): Promise<number> {
  const sinceRow = await db
    .prepare("SELECT value FROM settings WHERE key = 'pet_pity_count_since'")
    .first<{ value: string }>()
  const since = sinceRow?.value ?? null
  const row = since
    ? await db
        .prepare(
          "SELECT COALESCE(SUM(CASE kind WHEN 'ten' THEN 10 ELSE 1 END), 0) AS n FROM pet_draws WHERE user_id = ? AND kind IN ('single', 'ten') AND created_at >= ?",
        )
        .bind(userId, since)
        .first<{ n: number }>()
    : await db
        .prepare(
          "SELECT COALESCE(SUM(CASE kind WHEN 'ten' THEN 10 ELSE 1 END), 0) AS n FROM pet_draws WHERE user_id = ? AND kind IN ('single', 'ten')",
        )
        .bind(userId)
        .first<{ n: number }>()
  return Number(row?.n ?? 0)
}

function pityPoolFor(
  cfg: PetConfig,
  speciesPool: PetSpeciesRow[],
  which: 'random' | 'select',
): PetSpeciesRow[] {
  const ids =
    which === 'random' ? cfg.pity.randomSpeciesIds : cfg.pity.selectSpeciesIds
  if (Array.isArray(ids) && ids.length > 0) {
    const set = new Set(ids)
    return speciesPool.filter((s) => set.has(s.id))
  }
  const rarity = which === 'random' ? cfg.pity.randomRarity : cfg.pity.selectRarity
  return speciesPool.filter((s) => s.rarity === rarity)
}

function pityRarityFor(cfg: PetConfig, which: 'random' | 'select'): PetRarity {
  const raw = which === 'random' ? cfg.pity.randomRarity : cfg.pity.selectRarity
  return (RARITIES as string[]).includes(String(raw)) ? (raw as PetRarity) : 'collection'
}

function rollSpecForPity(cfg: PetConfig, species: PetSpeciesRow, rarity: PetRarity): PetSpec {
  const range = cfg.stats.initialRanges[rarity]
  const element = ELEMENTS[randomInt(0, ELEMENTS.length - 1)]
  const validGender =
    species.gender === 'female' || species.gender === 'male' || species.gender === 'neutral'
  const gender = validGender
    ? species.gender!
    : (['female', 'male', 'neutral'] as const)[randomInt(0, 2)]
  return {
    name: species.name,
    gender,
    element,
    rarity,
    atk: randomInt(range.atk[0], range.atk[1]),
    def: randomInt(range.def[0], range.def[1]),
    hp: randomInt(range.hp[0], range.hp[1]),
    intel: randomInt(range.intel[0], range.intel[1]),
    speciesId: species.id,
    level: Math.max(1, Math.floor(Number(species.base_level ?? 1) || 1)),
  }
}

/** 随机保底自动发放：累计抽数达到每 N 抽就送随机品质灵宠（小窝满/有十连未选时暂缓） */
async function autoClaimRandomPity(
  db: DB,
  userId: string,
  cfg: PetConfig,
  speciesPool: PetSpeciesRow[],
): Promise<PetRow[]> {
  if (!cfg.pity?.enabled) return []
  const total = await petPityTotalDraws(db, userId)
  const every = Math.max(1, Math.floor(Number(cfg.pity.randomEvery) || 100))
  const st = await db
    .prepare('SELECT random_claimed FROM pet_pity_state WHERE user_id = ?')
    .bind(userId)
    .first<{ random_claimed: number }>()
  let avail = Math.floor(total / every) - Number(st?.random_claimed ?? 0)
  if (avail <= 0) return []

  // 十连还没选完先不发，避免自动奖励占掉小窝导致从十连里选不了
  const pending = await db
    .prepare("SELECT 1 AS x FROM pet_batches WHERE user_id = ? AND status = 'pending' LIMIT 1")
    .bind(userId)
    .first<{ x: number }>()
  if (pending) return []

  const pool = pityPoolFor(cfg, speciesPool, 'random')
  if (pool.length === 0) return []

  let owned = await countPets(db, userId)
  const slots = await slotsFor(db, userId)
  const granted: PetRow[] = []
  const rarity = pityRarityFor(cfg, 'random')
  while (avail > 0 && owned < slots) {
    const species = pool[randomInt(0, pool.length - 1)]
    const pet = await insertPet(db, userId, rollSpecForPity(cfg, species, rarity), cfg)
    granted.push(pet)
    owned += 1
    avail -= 1
  }
  if (granted.length === 0) return granted
  await db
    .prepare(
      `INSERT INTO pet_pity_state (user_id, random_claimed, select_claimed, updated_at) VALUES (?, ?, 0, ?)
       ON CONFLICT(user_id) DO UPDATE SET random_claimed = random_claimed + excluded.random_claimed, updated_at = excluded.updated_at`,
    )
    .bind(userId, granted.length, nowIso())
    .run()
  return granted
}

async function petPityView(
  db: DB,
  userId: string,
  cfg: PetConfig,
  speciesPool: PetSpeciesRow[],
) {
  const total = await petPityTotalDraws(db, userId)
  const st = await db
    .prepare('SELECT random_claimed, select_claimed FROM pet_pity_state WHERE user_id = ?')
    .bind(userId)
    .first<{ random_claimed: number; select_claimed: number }>()
  const randomEvery = Math.max(1, Math.floor(Number(cfg.pity.randomEvery) || 100))
  const selectEvery = Math.max(1, Math.floor(Number(cfg.pity.selectEvery) || 150))
  const randomClaimed = Number(st?.random_claimed ?? 0)
  const selectClaimed = Number(st?.select_claimed ?? 0)
  const randomAvailable = Math.max(0, Math.floor(total / randomEvery) - randomClaimed)
  const selectAvailable = Math.max(0, Math.floor(total / selectEvery) - selectClaimed)
  return {
    enabled: Boolean(cfg.pity.enabled),
    totalDraws: total,
    random: {
      every: randomEvery,
      rarity: pityRarityFor(cfg, 'random'),
      available: randomAvailable,
      claimed: randomClaimed,
      progress: total % randomEvery,
    },
    select: {
      every: selectEvery,
      rarity: pityRarityFor(cfg, 'select'),
      available: selectAvailable,
      claimed: selectClaimed,
      progress: total % selectEvery,
    },
    selectPool: pityPoolFor(cfg, speciesPool, 'select').map((sp) => speciesView(sp)),
  }
}

/** 2026-12-27：清空保底历史累计，所有玩家从 0 抽重新记（旧 pet_draws 保留） */
export async function ensurePetPityCountReset(db: DB): Promise<void> {
  const mark = await db
    .prepare("SELECT value FROM settings WHERE key = 'pet_pity_count_reset_v1'")
    .first<{ value: string }>()
  if (mark?.value === '1') return
  const now = nowIso()
  await db
    .prepare(
      "INSERT INTO settings (key, value) VALUES ('pet_pity_count_since', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    )
    .bind(now)
    .run()
  await db.prepare('DELETE FROM pet_pity_state').run()
  await db
    .prepare(
      "INSERT INTO settings (key, value) VALUES ('pet_pity_count_reset_v1', '1') ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    )
    .run()
}

export async function handlePetRoutes(input: PetRouteInput): Promise<Response | null> {
  const { db, me, path, method, url, request } = input
  if (
    !path.startsWith('/pets') &&
    !path.startsWith('/admin/pets') &&
    !path.startsWith('/pet-species') &&
    !path.startsWith('/admin/pet-species') &&
    !path.startsWith('/admin/pet-items') &&
    path !== '/admin/grants'
  ) {
    return null
  }

  const cfg = await getPetConfig(db)
  await ensurePetWeeklyTitles(db)
  const spMap = await loadSpeciesMap(db)
  const speciesPool = activeSpeciesList(spMap)

  const needLogin = (): Response | null => (me ? null : fail('未登录', 401))
  const needVerified = (): Response | null => {
    if (!me) return fail('未登录', 401)
    if (!me.verified) return fail('只有认证成员才能玩灵宠', 403)
    return null
  }
  const isAdmin = Boolean(me && (me.role === 'admin' || me.role === 'superadmin'))

  /* ----- 公开：榜单 ----- */

  if (path === '/pets/leaderboard' && method === 'GET') {
    const scopeParam = url.searchParams.get('scope')
    const scope = scopeParam === 'deify' ? 'deify' : scopeParam === 'personal' ? 'personal' : 'power'

    if (scope === 'personal') {
      // 个人战力总榜：每个账号全部灵宠的战力之和，前 20
      const personal = await db
        .prepare(
          `SELECT p.owner_id, u.name AS owner_name, u.uid AS owner_uid,
                  SUM(p.power) AS total_power, COUNT(*) AS pet_count
           FROM pets p JOIN users u ON u.id = p.owner_id
           GROUP BY p.owner_id
           ORDER BY total_power DESC, MAX(p.power) DESC, MIN(p.created_at) ASC
           LIMIT 20`,
        )
        .all<{
          owner_id: string
          owner_name: string
          owner_uid: number | null
          total_power: number
          pet_count: number
        }>()
      return ok({
        scope,
        items: personal.map((r, i) => ({
          rank: i + 1,
          owner: { name: r.owner_name, uid: formatUid(r.owner_uid) },
          power: Number(r.total_power),
          petCount: Number(r.pet_count),
        })),
      })
    }

    type BoardRow = PetRow & { owner_name: string; owner_uid: number | null }
    const rows =
      scope === 'power'
        ? await db
            .prepare(
              `SELECT p.*, u.name AS owner_name, u.uid AS owner_uid
               FROM pets p JOIN users u ON u.id = p.owner_id
               WHERE p.id = (
                 SELECT p2.id FROM pets p2 WHERE p2.owner_id = p.owner_id
                 ORDER BY p2.power DESC, p2.level DESC, p2.created_at ASC, p2.id ASC LIMIT 1
               )
               ORDER BY p.power DESC, p.level DESC, p.created_at ASC LIMIT 20`,
            )
            .all<BoardRow>()
        : await db
            .prepare(
              `SELECT p.*, u.name AS owner_name, u.uid AS owner_uid
               FROM pets p JOIN users u ON u.id = p.owner_id
               WHERE p.deified_at IS NOT NULL
               ORDER BY p.power DESC, p.level DESC, p.deified_at ASC LIMIT 100`,
            )
            .all<BoardRow>()
    if (me && me.verified) {
      await bumpQuest(db, me.id, scope === 'power' ? 'view_power_rank' : 'view_deify_rank', 1, cfg)
    }
    const winfo = petWeekInfo()
    const weeklyRows = await db
      .prepare('SELECT user_id, title, style, rank FROM pet_weekly_titles WHERE week_key = ? AND expires_at > ?')
      .bind(winfo.weekKey, nowIso())
      .all<{ user_id: string; title: string; style: string; rank: number }>()
    const weeklyByUser = new Map(weeklyRows.map((w) => [w.user_id, w]))
    return ok({
      scope,
      weekly: { weekKey: winfo.weekKey, expiresAt: new Date(winfo.nextMondayUtc).toISOString() },
      items: rows.map((r, i) => ({
        rank: i + 1,
        ...petView(r, cfg, spMap),
        owner: { name: r.owner_name, uid: formatUid(r.owner_uid) },
        weeklyTitle:
          scope === 'power' && weeklyByUser.has(r.owner_id)
            ? {
                title: weeklyByUser.get(r.owner_id)!.title,
                style: weeklyByUser.get(r.owner_id)!.style,
                rank: weeklyByUser.get(r.owner_id)!.rank,
              }
            : null,
      })),
    })
  }

  /* ----- 查榜任务：进入榜单页时主动调用（不受 GET 缓存影响） ----- */

  if (path === '/pets/quests/view' && method === 'POST') {
    const denied = needVerified()
    if (denied) return denied
    if (!me) return fail('未登录', 401)
    const body = await readJson(request)
    const scope = String(body?.scope ?? '')
    if (scope !== 'power' && scope !== 'deify') return fail('scope 只能是 power 或 deify')
    await bumpQuest(db, me.id, scope === 'power' ? 'view_power_rank' : 'view_deify_rank', 1, cfg)
    return ok({ scope })
  }

  /* ----- 公开：某人主页展示的灵宠 ----- */

  const profileMatch = /^\/pets\/profile\/(\d{1,6})$/.exec(path)
  if (profileMatch && method === 'GET') {
    const raw = Number(profileMatch[1])
    const owner = await db
      .prepare('SELECT id, name, uid, verified FROM users WHERE uid = ?')
      .bind(raw)
      .first<{ id: string; name: string; uid: number | null; verified: number }>()
    if (!owner) return fail('找不到这个账号', 404)
    const shown = await db
      .prepare('SELECT * FROM pets WHERE owner_id = ? AND shown = 1 LIMIT 1')
      .bind(owner.id)
      .first<PetRow>()
    return ok({
      owner: { name: owner.name, uid: formatUid(owner.uid), verified: owner.verified === 1 },
      pet: shown ? petView(shown, cfg, spMap) : null,
    })
  }

  /* ----- 本人数据：/pets/me ----- */

  if (path === '/pets/me' && method === 'GET') {
    const denied = needLogin()
    if (denied) return denied
    if (!me) return fail('未登录', 401)

    // 每日首次打开灵宠界面 → 自动签到（1000 积分 + 经验丹×10 + 复活卡×10）
    const checkin = me.verified ? await doPetCheckin(db, me.id, cfg) : null

    // 历史漏发/异常情况的修复：全部新手任务完成后保底到 Lv.10
    await ensureNewbieLevel10(db, me.id, cfg)

    const rawPets = await db
      .prepare('SELECT * FROM pets WHERE owner_id = ? ORDER BY created_at ASC, id ASC')
      .bind(me.id)
      .all<PetRow>()
    const pets: PetRow[] = []
    for (const p of rawPets) pets.push(await ensureEnergy(db, await ensureDaily(db, p, cfg), cfg))
    await maybeOpenRoom(db, me.id, cfg)

    const room = await getRoom(db, me.id)
    const statRow = await db
      .prepare('SELECT points FROM user_stats WHERE user_id = ?')
      .bind(me.id)
      .first<{ points: number }>()

    const pending = await db
      .prepare(
        `SELECT b.id, b.items, b.created_at,
           COALESCE((SELECT d.cost FROM pet_draws d WHERE d.batch_id = b.id ORDER BY d.created_at DESC LIMIT 1), 0) AS cost
         FROM pet_batches b
         WHERE b.user_id = ? AND b.status = 'pending' ORDER BY b.created_at DESC`,
      )
      .bind(me.id)
      .all<{ id: string; items: string; created_at: string; cost: number }>()

    let batches: Array<{
      id: string
      createdAt: string
      cost: number
      refund: number
      items: ReturnType<typeof specView>[]
    }> = []
    for (const b of pending) {
      try {
        const items = JSON.parse(b.items) as PetSpec[]
        const cost = Number(b.cost ?? 0)
        batches.push({
          id: b.id,
          createdAt: b.created_at,
          cost,
          refund: Math.floor(cost * cfg.gacha.tenAbandonRefundRate),
          items: items.map((s) => specView(s, cfg, spMap)),
        })
      } catch {
        /* 数据坏了就跳过 */
      }
    }

    const invRows = await db
      .prepare(
        `SELECT i.item_id, i.count, t.name, t.description, t.kind, t.value, t.price, t.active, t.sort
         FROM pet_inventory i LEFT JOIN pet_items t ON t.id = i.item_id
         WHERE i.user_id = ? AND i.count > 0
         ORDER BY COALESCE(t.sort, 9999) ASC, i.item_id ASC`,
      )
      .bind(me.id)
      .all<{
        item_id: string
        count: number
        name: string | null
        description: string | null
        kind: string | null
        value: number | null
        price: number | null
        active: number | null
        sort: number | null
      }>()
    const inventory = invRows.map((r) => ({
      itemId: r.item_id,
      count: Number(r.count),
      name: r.name ?? r.item_id,
      description: r.description ?? '',
      kind: r.kind ?? '',
      value: Number(r.value ?? 0),
      price: Number(r.price ?? 0),
      active: r.active === 1,
    }))

    const quizRows = await db
      .prepare(
        'SELECT id, pet_id, payload FROM pet_random_quizzes WHERE user_id = ? AND resolved_at IS NULL AND created_at > ? ORDER BY created_at DESC LIMIT 20',
      )
      .bind(me.id, new Date(Date.now() - 24 * 3600_000).toISOString())
      .all<{ id: string; pet_id: string; payload: string }>()
    const quizzes = quizRows.flatMap((q) => {
      try {
        const ev = JSON.parse(q.payload) as PetRandomEventDef
        return [
          {
            id: q.id,
            petId: q.pet_id,
            name: ev.name,
            text: ev.text,
            options: Array.isArray(ev.options) ? ev.options : [],
          },
        ]
      } catch {
        return []
      }
    })

    const autoPityPets = await autoClaimRandomPity(db, me.id, cfg, speciesPool)
    const addGrantCountRow = await db
      .prepare('SELECT COUNT(*) AS n FROM pet_species_grants WHERE user_id = ? AND revoked_at IS NULL')
      .bind(me.id)
      .first<{ n: number }>()

    return ok({
      pets: [...pets, ...autoPityPets].map((p) => petView(p, cfg, spMap)),
      room: room
        ? { open: true, slotsUnlocked: Number(room.slots_unlocked), openedAt: room.opened_at }
        : { open: false, slotsUnlocked: 1, openedAt: null },
      starterClaimed: await hasStarter(db, me.id),
      points: Number(statRow?.points ?? 0),
      pendingBatches: batches,
      quests: await questView(db, me.id, cfg),
      config: cfg,
      isVerified: me.verified,
      checkin,
      inventory,
      quizzes,
      addGrantCount: Number(addGrantCountRow?.n ?? 0),
      pity: {
        ...(await petPityView(db, me.id, cfg, speciesPool)),
        autoGranted: autoPityPets.map((p) => petView(p, cfg, spMap)),
      },
    })
  }

  /* ----- 领取免费首只 ----- */

  if (path === '/pets/starter' && method === 'POST') {
    const denied = needVerified()
    if (denied) return denied
    if (!me) return fail('未登录', 401)
    if (await hasStarter(db, me.id)) return fail('第一只灵宠已经领过了', 400)
    const owned = await countPets(db, me.id)
    if (owned > 0) return fail('已经有了灵宠，不能再领首只', 400)

    const spec = rollSpec(cfg, speciesPool)
    const pet = await insertPet(db, me.id, spec, cfg, { shown: true })
    await db
      .prepare(
        'INSERT INTO pet_draws (id, user_id, batch_id, kind, rarity, cost, created_at) VALUES (?, ?, NULL, ?, ?, 0, ?)',
      )
      .bind(randomHex(8), me.id, 'starter', pet.rarity, nowIso())
      .run()
    await bumpQuest(db, me.id, 'starter', 1, cfg)
    const fresh = await petById(db, pet.id)
    return ok({ pet: petView(fresh ?? pet, cfg, spMap) })
  }

  /* ----- 抽卡 ----- */

  if (path === '/pets/draw' && method === 'POST') {
    const denied = needVerified()
    if (denied) return denied
    if (!me) return fail('未登录', 401)
    const body = await readJson(request)
    if (!body) return fail('请求格式不对')
    const mode = body.mode === 'ten' ? 'ten' : body.mode === 'single' ? 'single' : ''
    if (!mode) return fail('请选择单抽或十连')

    if (!(await hasStarter(db, me.id))) return fail('请先领取第一只灵宠', 400)
    const owned = await countPets(db, me.id)
    const slots = await slotsFor(db, me.id)
    if (owned >= slots) {
      return fail('灵宠小窝没有空位了，先解锁位置或放生一只', 400)
    }

    const cost = mode === 'single' ? cfg.gacha.singleCost : cfg.gacha.tenCost
    const paid = await spendPoints(db, me.id, cost)
    if (!paid) return fail('积分不够', 400)

    try {
      if (mode === 'single') {
        const spec = rollSpec(cfg, speciesPool)
        const pet = await insertPet(db, me.id, spec, cfg, { shown: owned === 0 })
        await db
          .prepare(
            'INSERT INTO pet_draws (id, user_id, batch_id, kind, rarity, cost, created_at) VALUES (?, ?, NULL, ?, ?, ?, ?)',
          )
          .bind(randomHex(8), me.id, 'single', pet.rarity, cost, nowIso())
          .run()
        await addLedger(db, me.id, -cost, 'draw', pet.id)
        return ok({ mode: 'single', pet: petView(pet, cfg, spMap), cost })
      }

      const items: PetSpec[] = []
      for (let i = 0; i < 10; i += 1) items.push(rollSpec(cfg, speciesPool))
      if (cfg.gacha.tenPity) {
        const minimalIndex = RARITIES.indexOf(cfg.gacha.tenPity)
        const hasHigh = items.some((s) => RARITIES.indexOf(s.rarity as PetRarity) >= minimalIndex)
        if (!hasHigh) items[9] = rollSpec(cfg, speciesPool, cfg.gacha.tenPity)
      }
      const batchId = randomHex(8)
      await db
        .prepare(
          'INSERT INTO pet_batches (id, user_id, items, status, created_at) VALUES (?, ?, ?, ?, ?)',
        )
        .bind(batchId, me.id, JSON.stringify(items), 'pending', nowIso())
        .run()
      await db
        .prepare(
          'INSERT INTO pet_draws (id, user_id, batch_id, kind, rarity, cost, created_at) VALUES (?, ?, ?, ?, NULL, ?, ?)',
        )
        .bind(randomHex(8), me.id, batchId, 'ten', cost, nowIso())
        .run()
      await addLedger(db, me.id, -cost, 'draw', batchId)
      return ok({
        mode: 'ten',
        cost,
        refund: Math.floor(cost * cfg.gacha.tenAbandonRefundRate),
        batch: { id: batchId, items: items.map((s) => specView(s, cfg, spMap)) },
      })
    } catch (err) {
      // 出错了把积分还回去
      await addPoints(db, me.id, cost)
      await addLedger(db, me.id, cost, 'draw_refund', null)
      throw err
    }
  }

  /* ----- 十连选一 ----- */

  if (path === '/pets/draw/choose' && method === 'POST') {
    const denied = needVerified()
    if (denied) return denied
    if (!me) return fail('未登录', 401)
    const body = await readJson(request)
    if (!body) return fail('请求格式不对')
    const batchId = String(body.batchId ?? '')
    const index = Number(body.index)
    if (!Number.isInteger(index) || index < 0 || index > 9) return fail('请选择一张卡')

    const batch = await db
      .prepare('SELECT * FROM pet_batches WHERE id = ? AND user_id = ?')
      .bind(batchId, me.id)
      .first<{ id: string; items: string; status: string }>()
    if (!batch) return fail('找不到这批抽取结果', 404)
    if (batch.status !== 'pending') return fail('这批已经选过了', 400)

    const owned = await countPets(db, me.id)
    const slots = await slotsFor(db, me.id)
    if (owned >= slots) return fail('灵宠小窝没有空位了，先解锁位置或放生一只', 400)

    let items: PetSpec[]
    try {
      items = JSON.parse(batch.items) as PetSpec[]
    } catch {
      return fail('抽取结果坏掉了', 500)
    }
    const spec = items[index]
    if (!spec) return fail('这张卡不存在', 400)

    const claimed = await db
      .prepare(
        "UPDATE pet_batches SET status = 'chosen', chosen_index = ? WHERE id = ? AND status = 'pending'",
      )
      .bind(index, batchId)
      .run()
    if (claimed.changes === 0) return fail('这批已经选过了', 400)

    const pet = await insertPet(db, me.id, spec, cfg, { shown: owned === 0 })
    await db
      .prepare('UPDATE pet_batches SET chosen_pet_id = ? WHERE id = ?')
      .bind(pet.id, batchId)
      .run()
    return ok({ pet: petView(pet, cfg, spMap) })
  }

  /* ----- 十连全部放弃：返还 10% 积分 ----- */

  if (path === '/pets/draw/abandon' && method === 'POST') {
    const denied = needVerified()
    if (denied) return denied
    if (!me) return fail('未登录', 401)
    const body = await readJson(request)
    if (!body) return fail('请求格式不对')
    const batchId = String(body.batchId ?? '')

    const batch = await db
      .prepare('SELECT id, status FROM pet_batches WHERE id = ? AND user_id = ?')
      .bind(batchId, me.id)
      .first<{ id: string; status: string }>()
    if (!batch) return fail('找不到这批抽取结果', 404)
    if (batch.status !== 'pending') return fail('这批已经处理过了', 400)

    const draw = await db
      .prepare(
        "SELECT cost FROM pet_draws WHERE batch_id = ? AND user_id = ? AND kind = 'ten' LIMIT 1",
      )
      .bind(batchId, me.id)
      .first<{ cost: number }>()
    const cost = Number(draw?.cost ?? cfg.gacha.tenCost)
    const refund = Math.floor(cost * cfg.gacha.tenAbandonRefundRate)

    const claimed = await db
      .prepare(
        "UPDATE pet_batches SET status = 'abandoned' WHERE id = ? AND user_id = ? AND status = 'pending'",
      )
      .bind(batchId, me.id)
      .run()
    if (claimed.changes === 0) return fail('这批已经处理过了', 400)

    if (refund > 0) {
      await addPoints(db, me.id, refund)
      await addLedger(db, me.id, refund, 'draw_abandon_refund', batchId)
    }
    return ok({ refunded: refund })
  }

  /* ----- 灵宠图鉴 ----- */

  if (path === '/pets/codex' && method === 'GET') {
    const rows = await db
      .prepare(
        `SELECT * FROM pet_species
         ORDER BY CASE rarity WHEN 'common' THEN 1 WHEN 'rare' THEN 2 WHEN 'epic' THEN 3
           WHEN 'legend' THEN 4 WHEN 'collection' THEN 5 ELSE 6 END, sort ASC, created_at ASC`,
      )
      .all<PetSpeciesRow>()
    const ownedRows = me
      ? await db
          .prepare(
            'SELECT species_id, COUNT(*) AS c FROM pets WHERE owner_id = ? AND species_id IS NOT NULL GROUP BY species_id',
          )
          .bind(me.id)
          .all<{ species_id: string; c: number }>()
      : []
    const ownedMap = new Map(ownedRows.map((r) => [r.species_id, Number(r.c)]))
    const items = rows.map((sp) => ({
      ...speciesView(sp)!,
      active: sp.active === 1,
      owned: ownedMap.has(sp.id),
      ownedCount: ownedMap.get(sp.id) ?? 0,
    }))
    return ok({
      total: items.length,
      collected: rows.filter((sp) => ownedMap.has(sp.id)).length,
      items,
    })
  }

  /* ----- 抽卡保底领取 ----- */

  if (path === '/pets/pity/claim-random' && method === 'POST') {
    const denied = needVerified()
    if (denied) return denied
    if (!me) return fail('未登录', 401)
    if (!cfg.pity.enabled) return fail('保底机制未开启', 400)
    const pv = await petPityView(db, me.id, cfg, speciesPool)
    if (pv.random.available < 1) return fail('保底抽数还不够，继续抽卡吧', 400)
    const pool = pityPoolFor(cfg, speciesPool, 'random')
    if (pool.length === 0) return fail('管理员还没有配置随机保底灵宠池', 400)
    const owned = await countPets(db, me.id)
    const slots = await slotsFor(db, me.id)
    if (owned >= slots) return fail('灵宠小窝没有空位了，先解锁位置或放生一只', 400)
    const species = pool[randomInt(0, pool.length - 1)]
    const rarity = pityRarityFor(cfg, 'random')
    const pet = await insertPet(db, me.id, rollSpecForPity(cfg, species, rarity), cfg)
    await db
      .prepare(
        `INSERT INTO pet_pity_state (user_id, random_claimed, select_claimed, updated_at) VALUES (?, 1, 0, ?)
         ON CONFLICT(user_id) DO UPDATE SET random_claimed = random_claimed + 1, updated_at = excluded.updated_at`,
      )
      .bind(me.id, nowIso())
      .run()
    return ok({
      pet: petView(pet, cfg, spMap),
      pity: await petPityView(db, me.id, cfg, speciesPool),
    })
  }

  if (path === '/pets/pity/claim-select' && method === 'POST') {
    const denied = needVerified()
    if (denied) return denied
    if (!me) return fail('未登录', 401)
    if (!cfg.pity.enabled) return fail('保底机制未开启', 400)
    const body = await readJson(request)
    if (!body) return fail('请求格式不对')
    const speciesId = String(body.speciesId ?? '')
    const pv = await petPityView(db, me.id, cfg, speciesPool)
    if (pv.select.available < 1) return fail('自选保底抽数还不够，继续抽卡吧', 400)
    const pool = pityPoolFor(cfg, speciesPool, 'select')
    const species = pool.find((sp) => sp.id === speciesId)
    if (!species) return fail('这个灵宠不在自选保底池里', 400)
    const owned = await countPets(db, me.id)
    const slots = await slotsFor(db, me.id)
    if (owned >= slots) return fail('灵宠小窝没有空位了，先解锁位置或放生一只', 400)
    const rarity = pityRarityFor(cfg, 'select')
    const pet = await insertPet(db, me.id, rollSpecForPity(cfg, species, rarity), cfg)
    await db
      .prepare(
        `INSERT INTO pet_pity_state (user_id, random_claimed, select_claimed, updated_at) VALUES (?, 0, 1, ?)
         ON CONFLICT(user_id) DO UPDATE SET select_claimed = select_claimed + 1, updated_at = excluded.updated_at`,
      )
      .bind(me.id, nowIso())
      .run()
    return ok({
      pet: petView(pet, cfg, spMap),
      pity: await petPityView(db, me.id, cfg, speciesPool),
    })
  }

  /* ----- 灵宠商店 ----- */

  if (path === '/pets/shop' && method === 'GET') {
    const rows = await db
      .prepare('SELECT * FROM pet_items WHERE active = 1 ORDER BY sort ASC, created_at ASC')
      .all<PetItemRow>()
    const purchased = me
      ? await db
          .prepare('SELECT item_id, bought FROM pet_item_purchases WHERE user_id = ?')
          .bind(me.id)
          .all<{ item_id: string; bought: number }>()
      : []
    const boughtMap = new Map(purchased.map((p) => [p.item_id, Number(p.bought)]))
    return ok({
      items: rows.map((it) => {
        const bought = Number(boughtMap.get(it.id) ?? 0)
        return {
          ...petItemView(it),
          bought,
          limitLeft: it.limit_enabled === 1 ? Math.max(0, Number(it.limit_count) - bought) : null,
        }
      }),
    })
  }

  if (path === '/pets/shop/buy' && method === 'POST') {
    const denied = needVerified()
    if (denied) return denied
    if (!me) return fail('未登录', 401)
    const body = await readJson(request)
    if (!body) return fail('请求格式不对')
    const itemId = String(body.itemId ?? '')
    const countNum = Number(body.count ?? 1)
    if (!Number.isInteger(countNum) || countNum < 1 || countNum > 99) {
      return fail('数量必须是 1~99 的整数')
    }
    const count = countNum
    const item = await db
      .prepare('SELECT * FROM pet_items WHERE id = ? AND active = 1')
      .bind(itemId)
      .first<PetItemRow>()
    if (!item) return fail('这个道具不在售')

    let leftBefore = 0
    if (item.limit_enabled === 1) {
      const br = await db
        .prepare('SELECT bought FROM pet_item_purchases WHERE user_id = ? AND item_id = ?')
        .bind(me.id, itemId)
        .first<{ bought: number }>()
      const bought = Number(br?.bought ?? 0)
      leftBefore = Math.max(0, Number(item.limit_count) - bought)
      if (leftBefore <= 0) return fail(`每人限购 ${item.limit_count} 个，你已经买满了`, 400)
      if (count > leftBefore) return fail(`每人限购 ${item.limit_count} 个，你还能买 ${leftBefore} 个`, 400)
    }

    const cost = Number(item.price) * count
    if (cost > 0) {
      const paid = await spendPoints(db, me.id, cost)
      if (!paid) return fail('积分不够', 400)
    }

    if (item.limit_enabled === 1) {
      const nowBuy = nowIso()
      const claimed = await db
        .prepare(
          `INSERT INTO pet_item_purchases (user_id, item_id, bought, updated_at) VALUES (?, ?, ?, ?)
           ON CONFLICT(user_id, item_id) DO UPDATE SET bought = bought + excluded.bought, updated_at = excluded.updated_at
           WHERE bought + excluded.bought <= ?`,
        )
        .bind(me.id, itemId, count, nowBuy, Number(item.limit_count))
        .run()
      if (claimed.changes === 0) {
        // 并发下超过限购：把刚才扣掉的积分退回去
        if (cost > 0) {
          await addPoints(db, me.id, cost)
          await addLedger(db, me.id, cost, 'shop_buy_refund', itemId)
        }
        return fail('限购数量不足，请刷新后重试', 400)
      }
    }

    await addInventory(db, me.id, itemId, count)
    if (cost > 0) await addLedger(db, me.id, -cost, 'shop_buy', itemId)
    const inv = await db
      .prepare('SELECT count FROM pet_inventory WHERE user_id = ? AND item_id = ?')
      .bind(me.id, itemId)
      .first<{ count: number }>()
    const nextBought = item.limit_enabled === 1
      ? Number(
          (
            await db
              .prepare('SELECT bought FROM pet_item_purchases WHERE user_id = ? AND item_id = ?')
              .bind(me.id, itemId)
              .first<{ bought: number }>()
          )?.bought ?? 0,
        )
      : undefined
    return ok({
      itemId,
      count: Number(inv?.count ?? count),
      spent: cost,
      ...(nextBought !== undefined
        ? { bought: nextBought, limitLeft: Math.max(0, Number(item.limit_count) - nextBought) }
        : {}),
    })
  }

  /* ----- 使用道具 ----- */

  const useMatch = /^\/pets\/([a-z0-9]+)\/use$/.exec(path)
  if (useMatch && method === 'POST') {
    const denied = needVerified()
    if (denied) return denied
    if (!me) return fail('未登录', 401)
    const body = await readJson(request)
    if (!body) return fail('请求格式不对')
    const itemId = String(body.itemId ?? '')
    let pet = await petById(db, useMatch[1])
    if (!pet || pet.owner_id !== me.id) return fail('找不到这只灵宠', 404)
    pet = await ensureEnergy(db, pet, cfg)
    const item = await db
      .prepare('SELECT * FROM pet_items WHERE id = ?')
      .bind(itemId)
      .first<PetItemRow>()
    if (!item) return fail('没有这个道具')
    const inv = await db
      .prepare('SELECT count FROM pet_inventory WHERE user_id = ? AND item_id = ?')
      .bind(me.id, itemId)
      .first<{ count: number }>()
    const held = Number(inv?.count ?? 0)
    if (held < 1) return fail('仓库里没有这个道具')

    const countNum = Number(body.count ?? 1)
    if (!Number.isInteger(countNum) || countNum < 1) return fail('使用数量必须是正整数')
    const count = countNum
    if (count > held) return fail('仓库里没有这么多道具')

    if (item.kind === 'exp_pill') {
      if (pet.status === 'dead') return fail('这只灵宠已经死亡，先用复活卡复活')
      if (!(await spendInventory(db, me.id, itemId, count))) return fail('道具不够')

      let cur = pet
      let used = 0
      for (let i = 0; i < count; i += 1) {
        const cap = cfg.level.caps[cur.rarity as PetRarity] ?? 0
        if (cap > 0 && cur.level >= cap) break
        cur = await giveExp(db, cur, Number(item.value), cfg)
        used += 1
      }
      if (used === 0) {
        await addInventory(db, me.id, itemId, count)
        return fail('已经是当前稀有度满级，不需要经验丹')
      }
      if (used < count) await addInventory(db, me.id, itemId, count - used)
      return ok({
        pet: petView(cur, cfg, spMap),
        itemId,
        used,
        remaining: held - used,
      })
    }

    if (item.kind === 'energy_pill_low' || item.kind === 'energy_pill_high') {
      if (pet.status === 'dead') return fail('这只灵宠已经死亡，先用复活卡复活')
      const cap = energyCapOf(cfg)
      if (pet.energy >= cap) return fail('精力已经满了，不需要精力丹')
      if (!(await spendInventory(db, me.id, itemId, count))) return fail('道具不够')

      let cur = pet
      let used = 0
      for (let i = 0; i < count; i += 1) {
        if (cur.energy >= cap) break
        const add =
          item.kind === 'energy_pill_low'
            ? Math.max(1, Math.round((cap * Number(item.value)) / 100))
            : cap
        const nextEnergy = Math.min(cap, cur.energy + add)
        const at = nowIso()
        await db
          .prepare('UPDATE pets SET energy = ?, energy_at = ?, updated_at = ? WHERE id = ?')
          .bind(nextEnergy, at, at, cur.id)
          .run()
        cur = { ...cur, energy: nextEnergy, energy_at: at }
        used += 1
      }
      if (used === 0) {
        await addInventory(db, me.id, itemId, count)
        return fail('精力已经满了，不需要精力丹')
      }
      if (used < count) await addInventory(db, me.id, itemId, count - used)

      let buffApplied = false
      if (item.kind === 'energy_pill_high' && randomFloat() < cfg.energyBuff.chance) {
        const until = new Date(Date.now() + cfg.energyBuff.minutes * 60_000).toISOString()
        await db
          .prepare('UPDATE pets SET buff_kind = ?, buff_until = ?, buff_mult = ?, updated_at = ? WHERE id = ?')
          .bind('insight', until, cfg.energyBuff.multiplier, nowIso(), cur.id)
          .run()
        cur = { ...cur, buff_kind: 'insight', buff_until: until, buff_mult: cfg.energyBuff.multiplier }
        buffApplied = true
      }

      return ok({
        pet: petView(cur, cfg, spMap),
        itemId,
        used,
        remaining: held - used,
        buffApplied,
      })
    }

    if (item.kind === 'revive') {
      if (count !== 1) return fail('复活卡一次只能用 1 张')
      if (pet.status !== 'dead') return fail('只有死亡的灵宠才能使用复活卡')
      if (!(await spendInventory(db, me.id, itemId, 1))) return fail('道具不够')
      await db
        .prepare("UPDATE pets SET status = 'alive', updated_at = ? WHERE id = ?")
        .bind(nowIso(), pet.id)
        .run()
      const fresh = await petById(db, pet.id)
      return ok({
        pet: fresh ? petView(fresh, cfg, spMap) : null,
        itemId,
        used: 1,
        remaining: held - 1,
      })
    }

    if (item.kind === 'cleanse') {
      if (count !== 1) return fail('清心涤尘丹一次只能用 1 颗')
      if (pet.status === 'dead') return fail('这只灵宠已经死亡，清心涤尘丹不能复活它')
      const active = activePetEffects(pet)
      const left = active.filter((e) => e.kind !== 'debuff')
      const badMood = pet.mood === 'bad' || pet.mood === 'awful'
      if (left.length === active.length && !badMood) {
        return fail('没有需要清除的负面效果')
      }
      if (!(await spendInventory(db, me.id, itemId, 1))) return fail('道具不够')
      await db
        .prepare('UPDATE pets SET effects = ?, mood = ?, updated_at = ? WHERE id = ?')
        .bind(JSON.stringify(left), badMood ? 'normal' : pet.mood, nowIso(), pet.id)
        .run()
      const fresh = await petById(db, pet.id)
      return ok({
        pet: fresh ? petView(fresh, cfg, spMap) : null,
        itemId,
        used: 1,
        remaining: held - 1,
      })
    }

    return fail('这个道具暂时没有可用的效果')
  }

  /* ----- 解锁小窝位置 ----- */

  if (path === '/pets/slots/unlock' && method === 'POST') {
    const denied = needVerified()
    if (denied) return denied
    if (!me) return fail('未登录', 401)
    const room = await getRoom(db, me.id)
    if (!room) return fail('灵宠小窝还没开放（第一只灵宠到 10 级才开放）', 400)
    const current = Number(room.slots_unlocked)
    if (current >= cfg.slots.max) return fail('灵宠小窝已经满格了', 400)
    const next = current + 1
    const cost = Number(cfg.slots.unlockCost[next] ?? 100 * (next - 1))
    const paid = await spendPoints(db, me.id, cost)
    if (!paid) return fail('积分不够', 400)
    const upd = await db
      .prepare(
        'UPDATE pet_rooms SET slots_unlocked = ?, updated_at = ? WHERE user_id = ? AND slots_unlocked = ?',
      )
      .bind(next, nowIso(), me.id, current)
      .run()
    if (upd.changes === 0) {
      await addPoints(db, me.id, cost)
      return fail('操作冲突，请重试', 409)
    }
    await addLedger(db, me.id, -cost, 'slot', String(next))
    return ok({ slotsUnlocked: next, cost })
  }

  /* ----- 战报 ----- */

  const battleView = /^\/pets\/battles\/([a-z0-9]+)$/.exec(path)
  if (battleView && method === 'GET') {
    const denied = needLogin()
    if (denied) return denied
    if (!me) return fail('未登录', 401)
    const row = await db
      .prepare('SELECT * FROM pet_battles WHERE id = ?')
      .bind(battleView[1])
      .first<{
        id: string
        attacker_user_id: string
        defender_user_id: string
        attacker_pet_id: string
        defender_pet_id: string
        winner_side: string
        log: string
        reward: string | null
        created_at: string
      }>()
    if (!row) return fail('找不到这份战报', 404)
    if (row.attacker_user_id !== me.id && row.defender_user_id !== me.id && me.role !== 'admin' && me.role !== 'superadmin') {
      return fail('没有权限查看', 403)
    }
    const attackPet = await petById(db, row.attacker_pet_id)
    const defendPet = await petById(db, row.defender_pet_id)
    const attackerUser = await db
      .prepare('SELECT name, uid FROM users WHERE id = ?')
      .bind(row.attacker_user_id)
      .first<{ name: string; uid: number | null }>()
    const defenderUser = await db
      .prepare('SELECT name, uid FROM users WHERE id = ?')
      .bind(row.defender_user_id)
      .first<{ name: string; uid: number | null }>()
    const trial = row.defender_user_id === '__trial__'
    return ok({
      id: row.id,
      winnerSide: row.winner_side,
      createdAt: row.created_at,
      attacker: {
        user: { name: attackerUser?.name ?? '', uid: formatUid(attackerUser?.uid ?? null) },
        pet: attackPet ? petView(attackPet, cfg, spMap) : null,
      },
      defender: {
        user: trial
          ? { name: '试炼木桩', uid: '' }
          : { name: defenderUser?.name ?? '', uid: formatUid(defenderUser?.uid ?? null) },
        pet: defendPet ? petView(defendPet, cfg, spMap) : null,
      },
      log: JSON.parse(row.log),
      reward: row.reward ? JSON.parse(row.reward) : null,
    })
  }

  /* ----- 灵宠详情 / 行动 / 改名 / 展示 / 放生 / 对战 ----- */

  const actionMatch = /^\/pets\/([a-z0-9]+)\/action$/.exec(path)
  if (actionMatch && method === 'POST') {
    const denied = needVerified()
    if (denied) return denied
    if (!me) return fail('未登录', 401)
    const body = await readJson(request)
    if (!body) return fail('请求格式不对')
    const kind = String(body.kind ?? '')
    if (kind !== 'meditate' && kind !== 'train' && kind !== 'explore') return fail('没有这个行动')
    let pet = await petById(db, actionMatch[1])
    if (!pet || pet.owner_id !== me.id) return fail('找不到这只灵宠', 404)
    if (pet.status === 'dead') return fail('这只灵宠已经死亡，暂时不能行动', 400)
    pet = await ensureDaily(db, pet, cfg)
    pet = await ensureEnergy(db, pet, cfg)

    const act = kind === 'meditate' ? cfg.actions.meditate : kind === 'train' ? cfg.actions.train : cfg.actions.explore
    const last = await db
      .prepare(
        'SELECT created_at FROM pet_actions WHERE pet_id = ? AND kind = ? ORDER BY created_at DESC LIMIT 1',
      )
      .bind(pet.id, kind)
      .first<{ created_at: string }>()
    if (last && Date.now() - new Date(last.created_at).getTime() < act.cooldownSec * 1000) {
      const remain = Math.ceil((act.cooldownSec * 1000 - (Date.now() - new Date(last.created_at).getTime())) / 1000)
      return fail(`冷却中，还要等 ${remain} 秒`)
    }
    // 等级越高，行动所需的精力越少
    const cost = energyCostOf(act.energy, pet.level, cfg)
    if (pet.energy < cost) return fail('精力不足，等一会儿会自动恢复，或用精力丹', 400)

    const nowPaid = nowIso()
    const paid = await db
      .prepare(
        'UPDATE pets SET energy = energy - ?, energy_at = ?, updated_at = ? WHERE id = ? AND owner_id = ? AND energy >= ? AND status = ?',
      )
      .bind(cost, nowPaid, nowPaid, pet.id, me.id, cost, 'alive')
      .run()
    if (paid.changes === 0) return fail('精力不足或状态变化，请刷新重试', 400)
    pet = { ...pet, energy: pet.energy - cost, energy_at: nowPaid }

    const moodMul = cfg.mood.multipliers[pet.mood as PetMood] ?? 1
    const buffMul = activeBuffMult(pet)
    const effectMul = activePetEffects(pet).reduce((m, e) => m * (Number(e.expMul) || 1), 1)
    const gainMul = moodMul * buffMul * effectMul
    // 前期升级快（低等级额外经验），后期速度放缓（level^expLevelExponent）
    const earlyBase = Math.max(
      0,
      1 - pet.level / Math.max(1, Number(cfg.level.earlyExpBoostMaxLevel ?? 100)),
    )
    const earlyMul = 1 + Math.max(0, Number(cfg.level.earlyExpBoost ?? 0)) * earlyBase
    const levelExpBase = Math.pow(
      pet.level,
      Number(cfg.level.expLevelExponent ?? 1) || 1,
    )
    const levelFactor = 1 + pet.level / 100
    const gains: Record<string, number | string> = {}
    let expGain = 0

    if (kind === 'meditate') {
      const add = Math.max(1, round(randomInt(cfg.actions.meditate.intelMin, cfg.actions.meditate.intelMax) * levelFactor * moodMul * earlyMul))
      gains.intel = add
      await db
        .prepare('UPDATE pets SET intel = intel + ?, updated_at = ? WHERE id = ?')
        .bind(add, nowIso(), pet.id)
        .run()
      expGain = round(levelExpBase * cfg.actions.meditate.expMul * gainMul * earlyMul)
    } else if (kind === 'train') {
      const which = randomFloat() < 0.5 ? 'atk' : 'def'
      const add = Math.max(
        1,
        round(randomInt(cfg.actions.train.atkMin, cfg.actions.train.atkMax) * levelFactor * moodMul * earlyMul),
      )
      gains[which] = add
      await db
        .prepare(`UPDATE pets SET ${which} = ${which} + ?, updated_at = ? WHERE id = ?`)
        .bind(add, nowIso(), pet.id)
        .run()
      expGain = round(levelExpBase * cfg.actions.train.expMul * gainMul * earlyMul)
    } else {
      expGain = round(levelExpBase * cfg.actions.explore.expMul * gainMul * earlyMul)
      const event = pickWeighted(
        Object.fromEntries(cfg.exploreEvents.map((e) => [e.kind, e.chance])) as Record<string, number>,
      )
      gains.event = event
      if (event === 'find') {
        const which = (['atk', 'def', 'hp', 'intel'] as const)[randomInt(0, 3)]
        const statGain = Math.max(1, round(randomInt(1, 2) * levelFactor * moodMul * earlyMul))
        gains[which] = statGain
        await db
          .prepare(`UPDATE pets SET ${which} = ${which} + ?, updated_at = ? WHERE id = ?`)
          .bind(statGain, nowIso(), pet.id)
          .run()
      } else if (event === 'mishap') {
        const idx = MOODS.indexOf(pet.mood as PetMood)
        const nextMood = MOODS[Math.min(MOODS.length - 1, idx + 1)] ?? 'bad'
        gains.mood = nextMood
        await db.prepare('UPDATE pets SET mood = ?, updated_at = ? WHERE id = ?').bind(nextMood, nowIso(), pet.id).run()
        pet = { ...pet, mood: nextMood }
      } else if (event === 'boon') {
        expGain = expGain * 2
        gains.expDouble = 1
      }
    }

    await db
      .prepare(
        'INSERT INTO pet_actions (id, pet_id, user_id, kind, gains, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .bind(randomHex(8), pet.id, me.id, kind, JSON.stringify(gains), nowIso())
      .run()

    // 重读（智力/攻防等已改），再加经验（会升级 + 重算战力 + 检查封神）
    let fresh = await petById(db, pet.id)
    if (!fresh) return fail('找不到这只灵宠', 404)
    fresh = await giveExp(db, fresh, expGain, cfg)

    await bumpQuest(db, me.id, kind, 1, cfg)

    // 随机事件：冥想 / 修炼 / 探险都可能触发（低概率）
    let eventPayload: Record<string, unknown> | null = null
    const re = cfg.randomEvents
    if (
      re &&
      Array.isArray(re.events) &&
      re.events.length > 0 &&
      randomFloat() < Math.max(0, Math.min(1, Number(re.chance) || 0))
    ) {
      const cooldownMinutes = Math.max(0, Number(re.cooldownMinutes ?? 0))
      let candidates = re.events.filter((ev0) => Math.max(0, Number(ev0.weight) || 0) > 0)
      if (cooldownMinutes > 0 && candidates.length > 0) {
        const since = new Date(Date.now() - cooldownMinutes * 60_000).toISOString()
        const recent = await db
          .prepare('SELECT DISTINCT event_id FROM pet_event_log WHERE pet_id = ? AND created_at > ?')
          .bind(fresh.id, since)
          .all<{ event_id: string }>()
        const used = new Set(recent.map((r) => r.event_id))
        candidates = candidates.filter((ev0) => !used.has(ev0.id))
      }

      let totalWeight = 0
      for (const ev0 of candidates) totalWeight += Math.max(0, Number(ev0.weight) || 0)
      let rollWeight = randomFloat() * totalWeight
      let picked: PetRandomEventDef | null = null
      for (const ev0 of candidates) {
        const w = Math.max(0, Number(ev0.weight) || 0)
        if (rollWeight < w) {
          picked = ev0
          break
        }
        rollWeight -= w
      }
      if (!picked && candidates.length > 0) picked = candidates[0]

      if (picked) {
        await db
          .prepare(
            'INSERT INTO pet_event_log (id, pet_id, user_id, event_id, created_at) VALUES (?, ?, ?, ?, ?)',
          )
          .bind(randomHex(8), fresh.id, me.id, String(picked.id ?? ''), nowIso())
          .run()

        if (picked.kind === 'quiz') {
          const quizId = randomHex(8)
          await db
            .prepare(
              'INSERT INTO pet_random_quizzes (id, pet_id, user_id, payload, created_at) VALUES (?, ?, ?, ?, ?)',
            )
            .bind(quizId, fresh.id, me.id, JSON.stringify(picked), nowIso())
            .run()
          eventPayload = {
            type: 'quiz',
            id: quizId,
            petId: fresh.id,
            name: picked.name,
            text: picked.text,
            options: Array.isArray(picked.options) ? picked.options : [],
          }
        } else if (picked.outcome) {
          await addPetEffect(db, fresh, picked.outcome, picked.kind === 'debuff' ? 'debuff' : 'buff')
          fresh = (await petById(db, fresh.id)) ?? fresh
          eventPayload = {
            type: 'effect',
            name: picked.name,
            kind: picked.kind,
            text: picked.text,
            effect: picked.outcome,
          }
        }
      }
    }

    return ok({
      pet: petView(fresh, cfg, spMap),
      gains: { ...gains, exp: expGain },
      energy: fresh.energy,
      event: eventPayload,
    })
  }

  /* ----- 随机事件：答题 ----- */

  if (path === '/pets/quiz-answer' && method === 'POST') {
    const denied = needVerified()
    if (denied) return denied
    if (!me) return fail('未登录', 401)
    const body = await readJson(request)
    if (!body) return fail('请求格式不对')
    const id = String(body.id ?? '')
    const choice = Number(body.choice)
    const row = await db
      .prepare('SELECT * FROM pet_random_quizzes WHERE id = ? AND user_id = ?')
      .bind(id, me.id)
      .first<{
        id: string
        pet_id: string
        user_id: string
        payload: string
        resolved_at: string | null
      }>()
    if (!row) return fail('找不到这个随机事件', 404)
    if (row.resolved_at) return fail('这个随机事件已经答过了', 409)
    let ev: PetRandomEventDef
    try {
      ev = JSON.parse(row.payload) as PetRandomEventDef
    } catch {
      return fail('随机事件数据损坏了', 500)
    }
    const options = Array.isArray(ev.options) ? ev.options : []
    if (!Number.isInteger(choice) || choice < 0 || choice >= options.length) {
      return fail('请选择一个选项', 400)
    }
    const pet = await petById(db, row.pet_id)
    if (!pet || pet.owner_id !== me.id) return fail('找不到这只灵宠', 404)
    const correct = choice === Number(ev.answer)
    const out = correct ? ev.success : ev.failure
    const claimed = await db
      .prepare(
        'UPDATE pet_random_quizzes SET resolved_at = ?, result = ? WHERE id = ? AND resolved_at IS NULL',
      )
      .bind(nowIso(), JSON.stringify({ correct, name: out?.name ?? '' }), id)
      .run()
    if (claimed.changes === 0) return fail('这个随机事件已经答过了', 409)
    if (out) await addPetEffect(db, pet, out, correct ? 'buff' : 'debuff')
    const fresh = await petById(db, pet.id)
    return ok({
      correct,
      kind: correct ? 'buff' : 'debuff',
      name: out?.name ?? '',
      expMul: out?.expMul ?? 1,
      minutes: out?.minutes ?? 0,
      pet: fresh ? petView(fresh, cfg, spMap) : null,
    })
  }

  const renameMatch = /^\/pets\/([a-z0-9]+)\/rename$/.exec(path)
  if (renameMatch && method === 'POST') {
    // 玩家不能自由改名：改名要走后续的「改名卡」道具，该道具还没做
    const denied = needVerified()
    if (denied) return denied
    return fail('改名需要使用「改名卡」，该道具还没开放', 400)
  }

  const displayMatch = /^\/pets\/([a-z0-9]+)\/display$/.exec(path)
  if (displayMatch && method === 'POST') {
    const denied = needVerified()
    if (denied) return denied
    if (!me) return fail('未登录', 401)
    const body = await readJson(request)
    const show = body?.show !== false
    const pet = await petById(db, displayMatch[1])
    if (!pet || pet.owner_id !== me.id) return fail('找不到这只灵宠', 404)
    if (show) {
      await db.prepare('UPDATE pets SET shown = 0 WHERE owner_id = ?').bind(me.id).run()
      await db.prepare('UPDATE pets SET shown = 1, updated_at = ? WHERE id = ?').bind(nowIso(), pet.id).run()
    } else {
      await db.prepare('UPDATE pets SET shown = 0, updated_at = ? WHERE id = ?').bind(nowIso(), pet.id).run()
    }
    return ok({ id: pet.id, shown: show })
  }

  const releaseMatch = /^\/pets\/([a-z0-9]+)\/release$/.exec(path)
  if (releaseMatch && method === 'POST') {
    const denied = needVerified()
    if (denied) return denied
    if (!me) return fail('未登录', 401)
    const pet = await petById(db, releaseMatch[1])
    if (!pet || pet.owner_id !== me.id) return fail('找不到这只灵宠', 404)
    await db.prepare('DELETE FROM pets WHERE id = ? AND owner_id = ?').bind(pet.id, me.id).run()
    return ok({ released: true })
  }

  const battleMatch = /^\/pets\/([a-z0-9]+)\/battle$/.exec(path)
  if (battleMatch && method === 'POST') {
    const denied = needVerified()
    if (denied) return denied
    if (!me) return fail('未登录', 401)
    const body = await readJson(request)
    if (!body) return fail('请求格式不对')
    const attackerRaw = await petById(db, battleMatch[1])
    if (!attackerRaw || attackerRaw.owner_id !== me.id) return fail('找不到你的这只灵宠', 404)
    if (attackerRaw.status === 'dead') return fail('你的灵宠已经死亡，不能出战', 400)
    const attacker = await ensureDaily(db, attackerRaw, cfg)
    const attackerSide = battleSide(attacker)

    const trial = body.trial === true || body.targetPetId === 'trial'
    let defender: PetRow | null = null
    let defenderUserId: string | null = null
    let defenderSide: BattleSide
    let defenderName = ''

    if (trial) {
      defenderSide = {
        id: 'trial',
        name: '试炼木桩',
        level: 1,
        atk: 1,
        def: 0,
        hp: 10,
        maxHp: 10,
        intel: 0,
        element: 'earth',
        power: 0,
        rarity: 'common',
      }
      defenderUserId = '__trial__'
    } else {
      const targetId = String(body.targetPetId ?? '')
      defender = await petById(db, targetId)
      if (!defender) return fail('找不到对手的灵宠', 404)
      if (defender.owner_id === me.id) return fail('不能挑战自己的灵宠', 400)
      if (defender.status === 'dead') return fail('对手的灵宠已经死亡，不能挑战', 400)
      if (defender.shown !== 1) return fail('对方没有展示这只灵宠', 400)
      defender = await ensureDaily(db, defender, cfg)
      defenderUserId = defender.owner_id
      defenderSide = battleSide(defender)
    }
    defenderName = defenderSide.name

    if (!trial) {
      const start = dayStartIso()
      const mine = await db
        .prepare(
          "SELECT COUNT(*) AS n FROM pet_battles WHERE attacker_user_id = ? AND created_at >= ? AND defender_user_id <> '__trial__'",
        )
        .bind(me.id, start)
        .first<{ n: number }>()
      if (Number(mine?.n ?? 0) >= cfg.battle.dailyLimit) {
        return fail('今天挑战次数用完了，明天再来', 400)
      }
      const same = await db
        .prepare(
          "SELECT COUNT(*) AS n FROM pet_battles WHERE attacker_user_id = ? AND defender_user_id = ? AND created_at >= ? AND defender_user_id <> '__trial__'",
        )
        .bind(me.id, defenderUserId, start)
        .first<{ n: number }>()
      if (Number(same?.n ?? 0) >= cfg.battle.sameOpponentPerDay) {
        return fail('今天已经挑战过他了', 400)
      }
    }

    const result = simulateBattle(attackerSide, defenderSide, cfg)
    const winnerSide = result.winnerSide
    const winnerPetId = winnerSide === 'attacker' ? attacker.id : defender?.id ?? null
    const loserPetId = winnerSide === 'attacker' ? defender?.id ?? null : attacker.id

    // 胜者奖励
    const winnerOwner = winnerSide === 'attacker' ? me.id : defenderUserId
    // 按 PRD：胜者经验 = 对手等级 × winExpMul（对手 = 输的那只）
    const loserPet = winnerSide === 'attacker' ? defender : attacker
    const expGain = (loserPet?.level ?? 1) * cfg.battle.winExpMul
    let pointsGain = 0
    if (!trial) {
      pointsGain = cfg.battle.winPoints
      await addPoints(db, winnerOwner ?? me.id, pointsGain)
      await addLedger(db, winnerOwner ?? me.id, pointsGain, 'battle_reward', null)
    }

    // 胜者加经验
    if (winnerPetId) {
      const winnerPet = await petById(db, winnerPetId)
      if (winnerPet && winnerPet.status !== 'dead') await giveExp(db, winnerPet, expGain, cfg)
    }
    // 败者死亡
    if (loserPetId) {
      await db.prepare("UPDATE pets SET status = 'dead', updated_at = ? WHERE id = ?").bind(nowIso(), loserPetId).run()
    }

    const battleId = randomHex(8)
    const reward = { exp: expGain, points: pointsGain, winnerSide }
    await db
      .prepare(
        `INSERT INTO pet_battles (id, attacker_user_id, defender_user_id, attacker_pet_id, defender_pet_id,
           winner_side, log, reward, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        battleId,
        me.id,
        defenderUserId ?? '__trial__',
        attacker.id,
        defender ? defender.id : 'trial',
        winnerSide,
        JSON.stringify(result),
        JSON.stringify(reward),
        nowIso(),
      )
      .run()

    if (!trial && defenderUserId && defenderUserId !== me.id) {
      await db
        .prepare(
          `INSERT INTO notifications (id, user_id, type, target_type, target_id, actor_name, body, category, created_at)
           VALUES (?, ?, 'pet_battle', 'pet_battle', ?, ?, ?, 'system', ?)`,
        )
        .bind(
          randomHex(8),
          defenderUserId,
          battleId,
          me.name,
          `${me.name} 的灵宠「${attacker.name}」挑战了你的「${defenderName}」`,
          nowIso(),
        )
        .run()
    }

    await bumpQuest(db, me.id, 'first_battle', 1, cfg)

    return ok({
      id: battleId,
      winnerSide,
      log: result,
      reward,
      attackerName: attacker.name,
      defenderName,
    })
  }

  /* ----- 品种（外观）：公开图片 ----- */

  const speciesImg = /^\/pet-species\/([a-z0-9]+)\/image$/.exec(path)
  if (speciesImg && method === 'GET') {
    const sp = await db
      .prepare('SELECT * FROM pet_species WHERE id = ?')
      .bind(speciesImg[1])
      .first<PetSpeciesRow>()
    if (!sp?.image_key) return fail('这个品种还没有图片', 404)
    const file = await pickStorage(db).get(sp.image_key)
    if (!file) return fail('图片不在了', 404)
    return new Response(file.data as unknown as BodyInit, {
      headers: { 'content-type': file.mime, 'cache-control': 'public, max-age=604800' },
    })
  }

  /* ----- 管理员：全服发放（积分 / 会员积分 / 商城商品） ----- */

  if (path === '/admin/grants' && method === 'GET') {
    if (!isAdmin) return fail('没有权限', 403)
    if (!me || (me.role !== 'superadmin' && !me.perms.includes('users:edit'))) {
      return fail('没有这个权限', 403)
    }
    const rows = await db
      .prepare(
        `SELECT g.*, u.name AS creator_name FROM asset_grants g
         LEFT JOIN users u ON u.id = g.created_by
         ORDER BY g.created_at DESC LIMIT 50`,
      )
      .all<{
        id: string
        created_by: string
        asset: string
        amount: number
        product_id: string | null
        product_title: string | null
        scope: string
        note: string
        recipients: number
        created_at: string
        creator_name: string | null
      }>()
    const totalRow = await db.prepare('SELECT COUNT(*) AS n FROM users').first<{ n: number }>()
    const verRow = await db
      .prepare('SELECT COUNT(*) AS n FROM users WHERE verified = 1')
      .first<{ n: number }>()
    return ok({
      items: rows.map((r) => ({
        id: r.id,
        asset: r.asset,
        amount: Number(r.amount),
        productId: r.product_id,
        productTitle: r.product_title,
        scope: r.scope,
        note: r.note,
        recipients: Number(r.recipients),
        createdAt: r.created_at,
        creatorName: r.creator_name ?? '',
      })),
      userTotal: Number(totalRow?.n ?? 0),
      verifiedTotal: Number(verRow?.n ?? 0),
    })
  }

  if (path === '/admin/grants' && method === 'POST') {
    if (!isAdmin) return fail('没有权限', 403)
    if (!me || (me.role !== 'superadmin' && !me.perms.includes('users:edit'))) {
      return fail('没有这个权限', 403)
    }
    const body = await readJson(request)
    if (!body) return fail('请求格式不对')
    const asset = String(body.asset ?? '')
    if (!['points', 'member_points', 'product'].includes(asset)) return fail('资产类型不对')
    const amountNum = Number(body.amount)
    if (!Number.isInteger(amountNum) || amountNum < 1) return fail('数量必须是正整数')
    if (amountNum > 1_000_000) return fail('数量太大了')
    const amount = amountNum
    const scope = body.scope === 'verified' ? 'verified' : 'all'
    const scopeSql = scope === 'verified' ? 'verified = 1' : '1 = 1'
    const note = String(body.note ?? '').trim().slice(0, 200)
    const now = nowIso()

    const countRow = await db
      .prepare(`SELECT COUNT(*) AS n FROM users WHERE ${scopeSql}`)
      .first<{ n: number }>()
    const recipients = Number(countRow?.n ?? 0)
    if (recipients === 0) return fail('没有符合条件的用户')

    let productId: string | null = null
    let productTitle: string | null = null

    if (asset === 'points' || asset === 'member_points') {
      const column = asset === 'points' ? 'points' : 'member_points'
      // 确保每个人在 user_stats 里都有行
      await db
        .prepare(
          `INSERT INTO user_stats (user_id, points, member_points, updated_at)
           SELECT id, 0, 0, ? FROM users
           WHERE ${scopeSql} AND id NOT IN (SELECT user_id FROM user_stats)`,
        )
        .bind(now)
        .run()
      await db
        .prepare(
          `UPDATE user_stats SET ${column} = ${column} + ?, updated_at = ?
           WHERE user_id IN (SELECT id FROM users WHERE ${scopeSql})`,
        )
        .bind(amount, now)
        .run()
    } else {
      if (amount > 100) return fail('商城商品每人最多发 100 件')
      const pid = String(body.productId ?? '')
      const product = await db
        .prepare('SELECT id, title, kind, value, duration_days FROM products WHERE id = ?')
        .bind(pid)
        .first<{
          id: string
          title: string
          kind: string
          value: string | null
          duration_days: number
        }>()
      if (!product) return fail('找不到这个商品')
      productId = product.id
      productTitle = product.title
      const rows = await db
        .prepare(`SELECT id FROM users WHERE ${scopeSql}`)
        .all<{ id: string }>()
      const expires =
        product.duration_days > 0
          ? new Date(Date.now() + product.duration_days * 86400_000).toISOString()
          : null
      // 每 10 人一批（10 行 × 8 个绑定参数 = 80，D1 每条 SQL 上限 100 个参数）
      for (let copy = 0; copy < amount; copy += 1) {
        for (let i = 0; i < rows.length; i += 10) {
          const chunk = rows.slice(i, i + 10)
          const sql = `INSERT INTO purchases (id, user_id, product_id, title, kind, value, created_at, expires_at)
            VALUES ${chunk.map(() => '(?, ?, ?, ?, ?, ?, ?, ?)').join(', ')}`
          const binds: (string | null)[] = []
          for (const u of chunk) {
            binds.push(
              randomHex(8),
              u.id,
              product.id,
              product.title,
              product.kind,
              product.value,
              now,
              expires,
            )
          }
          await db.prepare(sql).bind(...binds).run()
        }
      }
    }

    const grantId = randomHex(8)
    await db
      .prepare(
        `INSERT INTO asset_grants (id, created_by, asset, amount, product_id, product_title,
           scope, note, recipients, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(grantId, me.id, asset, amount, productId, productTitle, scope, note, recipients, now)
      .run()

    return ok({
      id: grantId,
      recipients,
      asset,
      amount,
      scope,
      productId,
      productTitle,
      note,
    })
  }

  /* ----- 管理员：灵宠商店道具 ----- */

  if (path === '/admin/pet-items' && method === 'GET') {
    if (!isAdmin) return fail('没有权限', 403)
    const rows = await db
      .prepare('SELECT * FROM pet_items ORDER BY sort ASC, created_at ASC')
      .all<PetItemRow>()
    return ok({ items: rows.map(petItemView) })
  }

  if (path === '/admin/pet-items' && method === 'POST') {
    if (!isAdmin) return fail('没有权限', 403)
    if (!me || (me.role !== 'superadmin' && !me.perms.includes('content:publish'))) {
      return fail('没有这个权限', 403)
    }
    const body = await readJson(request)
    if (!body) return fail('请求格式不对')
    const name = String(body.name ?? '').trim()
    const description = String(body.description ?? '').trim().slice(0, 200)
    const kind = String(body.kind ?? '')
    if (!['exp_pill', 'revive', 'energy_pill_low', 'energy_pill_high', 'cleanse'].includes(kind)) {
      return fail('道具效果类型不合法')
    }
    const value = Math.max(0, Math.floor(Number(body.value) || 0))
    const price = Math.max(0, Math.floor(Number(body.price) || 0))
    const sort = Number.isFinite(Number(body.sort)) ? Number(body.sort) : 0
    const active = body.active === undefined ? 1 : body.active ? 1 : 0
    const idInput = String(body.id ?? '')
    const now = nowIso()

    if (idInput) {
      const old = await db.prepare('SELECT * FROM pet_items WHERE id = ?').bind(idInput).first<PetItemRow>()
      if (!old) return fail('找不到这个道具', 404)
      const nextName = name || old.name
      if (nextName.length > 20) return fail('道具名最多 20 个字')
      const limitEnabled =
        body.limitEnabled === undefined ? old.limit_enabled : body.limitEnabled ? 1 : 0
      const rawLimit =
        body.limitCount === undefined ? old.limit_count : Math.floor(Number(body.limitCount) || 0)
      const limitCount = Math.max(0, rawLimit)
      if (limitEnabled === 1 && limitCount < 1) return fail('开启限购时，限购数量至少为 1')
      await db
        .prepare(
          'UPDATE pet_items SET name = ?, description = ?, kind = ?, value = ?, price = ?, active = ?, sort = ?, limit_enabled = ?, limit_count = ?, updated_at = ? WHERE id = ?',
        )
        .bind(nextName, description, kind, value, price, active, sort, limitEnabled, limitCount, now, idInput)
        .run()
      const fresh = await db.prepare('SELECT * FROM pet_items WHERE id = ?').bind(idInput).first<PetItemRow>()
      return ok({ item: petItemView(fresh!) })
    }

    if (!name) return fail('道具名不能为空')
    if (name.length > 20) return fail('道具名最多 20 个字')
    const newId = randomHex(8)
    const limitEnabled = body.limitEnabled ? 1 : 0
    const limitCount = Math.max(0, Math.floor(Number(body.limitCount) || 0))
    if (limitEnabled === 1 && limitCount < 1) return fail('开启限购时，限购数量至少为 1')
    await db
      .prepare(
        `INSERT INTO pet_items (id, name, description, kind, value, price, active, sort, limit_enabled, limit_count, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(newId, name, description, kind, value, price, active, sort, limitEnabled, limitCount, now, now)
      .run()
    const row = await db.prepare('SELECT * FROM pet_items WHERE id = ?').bind(newId).first<PetItemRow>()
    return ok({ item: petItemView(row!) })
  }

  const adminItemOne = /^\/admin\/pet-items\/([a-z0-9]+)$/.exec(path)
  if (adminItemOne && method === 'DELETE') {
    if (!isAdmin) return fail('没有权限', 403)
    if (!me || (me.role !== 'superadmin' && !me.perms.includes('content:publish'))) {
      return fail('没有这个权限', 403)
    }
    const owned = await db
      .prepare('SELECT COUNT(*) AS n FROM pet_inventory WHERE item_id = ? AND count > 0')
      .bind(adminItemOne[1])
      .first<{ n: number }>()
    if (Number(owned?.n ?? 0) > 0) {
      return fail('有玩家的仓库里还有这个道具，先停用不能删除', 400)
    }
    await db.prepare('DELETE FROM pet_items WHERE id = ?').bind(adminItemOne[1]).run()
    return ok({ deleted: true })
  }

  /* ----- 管理员：给账号授予「提交新图鉴品种」权限 ----- */

  if (path === '/admin/pet-species-grants' && method === 'GET') {
    if (!isAdmin) return fail('没有权限', 403)
    if (!me || (me.role !== 'superadmin' && !me.perms.includes('content:publish'))) {
      return fail('没有这个权限', 403)
    }
    const rows = await db
      .prepare(
        `SELECT g.*, u.name AS user_name, u.uid AS user_uid
         FROM pet_species_grants g JOIN users u ON u.id = g.user_id
         WHERE g.revoked_at IS NULL ORDER BY g.created_at DESC LIMIT 200`,
      )
      .all<{
        id: string
        user_id: string
        note: string
        created_at: string
        user_name: string
        user_uid: number | null
      }>()
    return ok({
      grants: rows.map((g) => ({
        id: g.id,
        userId: g.user_id,
        userName: g.user_name,
        userUid: formatUid(g.user_uid),
        note: g.note,
        createdAt: g.created_at,
      })),
    })
  }

  if (path === '/admin/pet-species-grants/users' && method === 'GET') {
    if (!isAdmin) return fail('没有权限', 403)
    if (!me || (me.role !== 'superadmin' && !me.perms.includes('content:publish'))) {
      return fail('没有这个权限', 403)
    }
    const rows = await db
      .prepare('SELECT id, name, uid, verified FROM users ORDER BY uid ASC LIMIT 1000')
      .all<{ id: string; name: string; uid: number | null; verified: number }>()
    return ok({
      users: rows.map((u) => ({
        id: u.id,
        name: u.name,
        uid: formatUid(u.uid),
        verified: u.verified === 1,
      })),
    })
  }

  if (path === '/admin/pet-species-grants' && method === 'POST') {
    if (!isAdmin) return fail('没有权限', 403)
    if (!me || (me.role !== 'superadmin' && !me.perms.includes('content:publish'))) {
      return fail('没有这个权限', 403)
    }
    const body = await readJson(request)
    if (!body) return fail('请求格式不对')
    const userId = String(body.userId ?? '')
    const note = String(body.note ?? '').trim().slice(0, 60)
    if (!userId) return fail('请选择要授权的账号')
    const userRow = await db
      .prepare('SELECT id, name, uid FROM users WHERE id = ?')
      .bind(userId)
      .first<{ id: string; name: string; uid: number | null }>()
    if (!userRow) return fail('找不到这个账号', 404)
    const exists = await db
      .prepare('SELECT id FROM pet_species_grants WHERE user_id = ? AND revoked_at IS NULL LIMIT 1')
      .bind(userId)
      .first<{ id: string }>()
    if (exists) return fail('这个账号已经有添加灵宠品种的权限了')
    const id = randomHex(8)
    const now = nowIso()
    await db
      .prepare(
        'INSERT INTO pet_species_grants (id, user_id, note, created_by, created_at) VALUES (?, ?, ?, ?, ?)',
      )
      .bind(id, userId, note, me.id, now)
      .run()
    return ok({
      grant: {
        id,
        userId,
        userName: userRow.name,
        userUid: formatUid(userRow.uid),
        note,
        createdAt: now,
      },
    })
  }

  const adminSpeciesGrantOne = /^\/admin\/pet-species-grants\/([a-z0-9]+)$/.exec(path)
  if (adminSpeciesGrantOne && method === 'DELETE') {
    if (!isAdmin) return fail('没有权限', 403)
    if (!me || (me.role !== 'superadmin' && !me.perms.includes('content:publish'))) {
      return fail('没有这个权限', 403)
    }
    await db
      .prepare('UPDATE pet_species_grants SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL')
      .bind(nowIso(), adminSpeciesGrantOne[1])
      .run()
    return ok({ revoked: true })
  }

  /* ----- 被授权账号：提交新的图鉴品种 ----- */

  if (path === '/pets/species-submit' && method === 'GET') {
    const denied = needVerified()
    if (denied) return denied
    if (!me) return fail('未登录', 401)
    const grantRows = await db
      .prepare(
        'SELECT id, note, created_at FROM pet_species_grants WHERE user_id = ? AND revoked_at IS NULL ORDER BY created_at DESC',
      )
      .bind(me.id)
      .all<{ id: string; note: string; created_at: string }>()
    const mine = await db
      .prepare('SELECT * FROM pet_species WHERE submitted_by = ? ORDER BY created_at DESC')
      .bind(me.id)
      .all<PetSpeciesRow>()
    return ok({
      canSubmit: grantRows.length > 0,
      grants: grantRows.map((g) => ({ id: g.id, note: g.note, createdAt: g.created_at })),
      submissions: mine.map(speciesAdminView),
    })
  }

  if (path === '/pets/species-submit' && method === 'POST') {
    const denied = needVerified()
    if (denied) return denied
    if (!me) return fail('未登录', 401)
    const grant = await db
      .prepare('SELECT id FROM pet_species_grants WHERE user_id = ? AND revoked_at IS NULL LIMIT 1')
      .bind(me.id)
      .first<{ id: string }>()
    if (!grant) return fail('没有添加灵宠品种的权限', 403)
    const body = await readJson(request)
    if (!body) return fail('请求格式不对')
    const name = String(body.name ?? '').trim()
    if (!name) return fail('品种名不能为空')
    if (name.length > 20) return fail('品种名最多 20 个字')
    const description = String(body.description ?? '').trim().slice(0, 120)
    const rawRarity = String(body.rarity ?? '')
    if (rawRarity !== '' && !RARITIES.includes(rawRarity as PetRarity)) {
      return fail('稀有度不合法')
    }
    const rawGender = String(body.gender ?? '')
    if (rawGender !== '' && !['female', 'male', 'neutral'].includes(rawGender)) {
      return fail('性别不合法')
    }
    const baseLevel = Math.floor(Number(body.baseLevel ?? 1))
    if (!Number.isFinite(baseLevel) || baseLevel < 1 || baseLevel > 1000) {
      return fail('初始等级要是 1~1000 的整数')
    }
    const image = body.image as { mime?: unknown; content?: unknown; name?: unknown } | undefined
    const mime = String(image?.mime ?? '').toLowerCase()
    const content = String(image?.content ?? '')
    if (!content) return fail('请上传灵宠图片')
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(mime)) {
      return fail('图片只支持 JPG、PNG 或 WebP')
    }
    const raw = Buffer.from(content, 'base64')
    if (raw.length === 0) return fail('图片内容为空')
    if (raw.length > 1_000_000) return fail('图片超过 1MB')

    const id = randomHex(8)
    const now = nowIso()
    await db
      .prepare(
        `INSERT INTO pet_species (id, name, description, active, sort, rarity, gender, base_level, submitted_by, created_at, updated_at)
         VALUES (?, ?, ?, 1, 0, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        id,
        name,
        description,
        rawRarity || null,
        rawGender || null,
        baseLevel,
        me.id,
        now,
        now,
      )
      .run()
    const storage = pickStorage(db)
    const key = `pet-species:${id}`
    await storage.put({
      key,
      data: raw,
      mime,
      name: String(image?.name ?? 'species').slice(0, 80),
    })
    await db
      .prepare('UPDATE pet_species SET image_key = ?, updated_at = ? WHERE id = ?')
      .bind(key, nowIso(), id)
      .run()
    const row = await db
      .prepare('SELECT * FROM pet_species WHERE id = ?')
      .bind(id)
      .first<PetSpeciesRow>()
    return ok({ species: speciesAdminView(row!) })
  }

  /* ----- 管理员：品种管理 ----- */

  if (path === '/admin/pet-species' && method === 'GET') {
    if (!isAdmin) return fail('没有权限', 403)
    const rows = await db
      .prepare('SELECT * FROM pet_species ORDER BY sort ASC, created_at ASC')
      .all<PetSpeciesRow>()
    return ok({ items: rows.map(speciesAdminView) })
  }

  if (path === '/admin/pet-species' && method === 'POST') {
    if (!isAdmin) return fail('没有权限', 403)
    if (!me || (me.role !== 'superadmin' && !me.perms.includes('content:publish'))) {
      return fail('没有这个权限', 403)
    }
    const body = await readJson(request)
    if (!body) return fail('请求格式不对')
    const id = String(body.id ?? '')
    const name = String(body.name ?? '').trim()
    const description = String(body.description ?? '').trim().slice(0, 120)
    const sortNum = Number(body.sort)
    const sort = Number.isFinite(sortNum) ? sortNum : 0
    const rawRarity = body.rarity === undefined ? undefined : String(body.rarity ?? '')
    if (rawRarity !== undefined && rawRarity !== '' && !RARITIES.includes(rawRarity as PetRarity)) {
      return fail('稀有度只能是普通/稀有/史诗/传说/典藏或留空')
    }
    const rarityValue = rawRarity === undefined ? undefined : rawRarity === '' ? null : rawRarity
    const rawGender = body.gender === undefined ? undefined : String(body.gender ?? '')
    if (rawGender !== undefined && rawGender !== '' && !['female', 'male', 'neutral'].includes(rawGender)) {
      return fail('性别只能是雌/雄/中性或留空')
    }
    const genderValue = rawGender === undefined ? undefined : rawGender === '' ? null : rawGender
    const rawBaseLevel = body.baseLevel === undefined ? undefined : Math.floor(Number(body.baseLevel))
    if (rawBaseLevel !== undefined && (!Number.isFinite(rawBaseLevel) || rawBaseLevel < 1 || rawBaseLevel > 1000)) {
      return fail('初始等级要是 1~1000 的整数')
    }
    const now = nowIso()

    if (id) {
      const old = await db
        .prepare('SELECT * FROM pet_species WHERE id = ?')
        .bind(id)
        .first<PetSpeciesRow>()
      if (!old) return fail('找不到这个品种', 404)
      const nextName = name || old.name
      if (nextName.length > 20) return fail('品种名最多 20 个字')
      const nextActive = body.active === undefined ? old.active : body.active ? 1 : 0
      const nextRarity = rarityValue === undefined ? old.rarity : rarityValue
      const nextGender = genderValue === undefined ? old.gender : genderValue
      await db
        .prepare(
          'UPDATE pet_species SET name = ?, description = ?, active = ?, sort = ?, rarity = ?, gender = ?, updated_at = ? WHERE id = ?',
        )
        .bind(nextName, description, nextActive, sort, nextRarity, nextGender, now, id)
        .run()
      const fresh = await db
        .prepare('SELECT * FROM pet_species WHERE id = ?')
        .bind(id)
        .first<PetSpeciesRow>()
      return ok({ species: speciesAdminView(fresh!) })
    }

    if (!name) return fail('品种名不能为空')
    if (name.length > 20) return fail('品种名最多 20 个字')
    const newId = randomHex(8)
    await db
      .prepare(
        `INSERT INTO pet_species (id, name, description, active, sort, rarity, gender, base_level, created_at, updated_at)
         VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(newId, name, description, sort, rarityValue ?? null, genderValue ?? null, rawBaseLevel ?? 1, now, now)
      .run()
    const row = await db
      .prepare('SELECT * FROM pet_species WHERE id = ?')
      .bind(newId)
      .first<PetSpeciesRow>()
    return ok({ species: speciesAdminView(row!) })
  }

  const speciesImgAdmin = /^\/admin\/pet-species\/([a-z0-9]+)\/image$/.exec(path)
  if (speciesImgAdmin && (method === 'POST' || method === 'DELETE')) {
    if (!isAdmin) return fail('没有权限', 403)
    if (!me || (me.role !== 'superadmin' && !me.perms.includes('content:publish'))) {
      return fail('没有这个权限', 403)
    }
    const sp = await db
      .prepare('SELECT * FROM pet_species WHERE id = ?')
      .bind(speciesImgAdmin[1])
      .first<PetSpeciesRow>()
    if (!sp) return fail('找不到这个品种', 404)
    const storage = pickStorage(db)
    const key = `pet-species:${sp.id}`

    if (method === 'DELETE') {
      if (sp.image_key) await storage.delete(sp.image_key)
      await db
        .prepare('UPDATE pet_species SET image_key = NULL, updated_at = ? WHERE id = ?')
        .bind(nowIso(), sp.id)
        .run()
      return ok({ hasImage: false })
    }

    const body = await readJson(request)
    if (!body) return fail('请求格式不对')
    const mime = String(body.mime ?? '').toLowerCase()
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(mime)) {
      return fail('品种图片只支持 JPG、PNG 或 WebP')
    }
    const content = String(body.content ?? '')
    if (!content) return fail('图片内容为空')
    const raw = Buffer.from(content, 'base64')
    if (raw.length === 0) return fail('图片内容为空')
    if (raw.length > 1_000_000) return fail('图片超过 1MB')
    const name = String(body.name ?? 'species').slice(0, 80)
    await storage.put({ key, data: raw, mime, name })
    await db
      .prepare('UPDATE pet_species SET image_key = ?, updated_at = ? WHERE id = ?')
      .bind(key, nowIso(), sp.id)
      .run()
    return ok({ hasImage: true })
  }

  const speciesOne = /^\/admin\/pet-species\/([a-z0-9]+)$/.exec(path)
  if (speciesOne && method === 'DELETE') {
    if (!isAdmin) return fail('没有权限', 403)
    if (!me || (me.role !== 'superadmin' && !me.perms.includes('content:publish'))) {
      return fail('没有这个权限', 403)
    }
    const sp = await db
      .prepare('SELECT * FROM pet_species WHERE id = ?')
      .bind(speciesOne[1])
      .first<PetSpeciesRow>()
    if (!sp) return fail('找不到这个品种', 404)
    const used = await db
      .prepare('SELECT COUNT(*) AS n FROM pets WHERE species_id = ?')
      .bind(sp.id)
      .first<{ n: number }>()
    if (Number(used?.n ?? 0) > 0) {
      return fail('还有灵宠是这个品种，先把它停用，不能删除', 400)
    }
    if (sp.image_key) await pickStorage(db).delete(sp.image_key)
    await db.prepare('DELETE FROM pet_species WHERE id = ?').bind(sp.id).run()
    return ok({ deleted: true })
  }

  /* ----- 管理员 ----- */

  if (path === '/admin/pets/config' && method === 'GET') {
    if (!isAdmin) return fail('没有权限', 403)
    return ok({ config: cfg })
  }

  if (path === '/admin/pets/config' && method === 'POST') {
    if (!isAdmin) return fail('没有权限', 403)
    if (!me || (me.role !== 'superadmin' && !me.perms.includes('content:publish'))) {
      return fail('没有这个权限', 403)
    }
    const body = await readJson(request)
    if (!body) return fail('请求格式不对')
    const patch = (body.config ?? body) as Record<string, unknown>
    const merged = deepMerge(cfg, patch)
    const error = validatePetConfig(merged)
    if (error) return fail(error, 400)
    await savePetConfig(db, merged)
    return ok({ config: merged })
  }

  if (path === '/admin/pets' && method === 'GET') {
    if (!isAdmin) return fail('没有权限', 403)
    const q = (url.searchParams.get('q') ?? '').trim()
    const limit = Math.min(200, Math.max(1, Number(url.searchParams.get('limit')) || 20))
    const offset = Math.max(0, Number(url.searchParams.get('offset')) || 0)
    const like = `%${q}%`
    const rows = await db
      .prepare(
        `SELECT p.*, u.name AS owner_name, u.uid AS owner_uid
         FROM pets p LEFT JOIN users u ON u.id = p.owner_id
         WHERE (? = '' OR p.name LIKE ? OR u.name LIKE ? OR u.uid LIKE ?)
         ORDER BY p.created_at DESC LIMIT ? OFFSET ?`,
      )
      .bind(q, like, like, like, limit, offset)
      .all<PetRow & { owner_name: string | null; owner_uid: number | null }>()
    const countRow = await db
      .prepare(
        `SELECT COUNT(*) AS n FROM pets p LEFT JOIN users u ON u.id = p.owner_id
         WHERE (? = '' OR p.name LIKE ? OR u.name LIKE ? OR u.uid LIKE ?)`,
      )
      .bind(q, like, like, like)
      .first<{ n: number }>()
    return ok({
      items: rows.map((r) => ({
        ...petView(r, cfg, spMap),
        owner: { name: r.owner_name ?? '', uid: formatUid(r.owner_uid) },
      })),
      total: Number(countRow?.n ?? 0),
      offset,
      limit,
    })
  }

  const adminPetMatch = /^\/admin\/pets\/([a-z0-9]+)$/.exec(path)
  if (adminPetMatch && method === 'DELETE') {
    if (!isAdmin) return fail('没有权限', 403)
    const pet = await petById(db, adminPetMatch[1])
    if (!pet) return fail('找不到这只灵宠', 404)
    await db.prepare('DELETE FROM pets WHERE id = ?').bind(pet.id).run()
    return ok({ released: true })
  }
  if (adminPetMatch && method === 'POST') {
    if (!isAdmin) return fail('没有权限', 403)
    const body = await readJson(request)
    if (!body) return fail('请求格式不对')
    const pet = await petById(db, adminPetMatch[1])
    if (!pet) return fail('找不到这只灵宠', 404)

    // 所有细节数值都可以由管理员直接改；只改传了的字段
    const next: PetRow = { ...pet }
    const intField = (value: unknown): number | null => {
      const n = Number(value)
      if (!Number.isFinite(n)) return null
      return Math.max(0, Math.floor(n))
    }

    if (body.name !== undefined) {
      const name = String(body.name ?? '').trim()
      if (!name) return fail('名字不能为空')
      if (name.length > cfg.naming.maxLength) return fail(`名字最多 ${cfg.naming.maxLength} 个字`)
      next.name = name
    }
    if (body.gender !== undefined) {
      if (!['female', 'male', 'neutral'].includes(String(body.gender))) return fail('性别不合法')
      next.gender = String(body.gender)
    }
    if (body.element !== undefined) {
      if (!ELEMENTS.includes(String(body.element) as PetElement)) return fail('元素不合法')
      next.element = String(body.element)
    }
    if (body.rarity !== undefined) {
      if (!RARITIES.includes(String(body.rarity) as PetRarity)) return fail('稀有度不合法')
      next.rarity = String(body.rarity)
    }
    if (body.level !== undefined) {
      const level = Number(body.level)
      if (!Number.isInteger(level) || level < 1) return fail('等级必须是 ≥1 的整数')
      const cap = cfg.level.caps[next.rarity as PetRarity] ?? 0
      if (cap > 0 && level > cap) return fail(`该稀有度最高 ${cap} 级`)
      next.level = level
    }
    if (body.exp !== undefined) {
      const exp = intField(body.exp)
      if (exp === null) return fail('经验不合法')
      next.exp = exp
    }
    for (const [key, col] of [
      ['atk', 'atk'],
      ['def', 'def'],
      ['hp', 'hp'],
      ['intel', 'intel'],
      ['baseAtk', 'base_atk'],
      ['baseDef', 'base_def'],
      ['baseHp', 'base_hp'],
      ['baseIntel', 'base_intel'],
      ['energyMax', 'energy_max'],
    ] as const) {
      if (body[key] !== undefined) {
        const v = intField(body[key])
        if (v === null) return fail(`${key} 不合法`)
        ;(next as unknown as Record<string, number>)[col] = v
      }
    }
    if (body.energy !== undefined) {
      const v = intField(body.energy)
      if (v === null) return fail('精力不合法')
      next.energy = v
    }
    if (next.energy_max < 1) next.energy_max = 1
    if (next.energy > next.energy_max) next.energy = next.energy_max
    if (body.mood !== undefined) {
      if (!MOODS.includes(String(body.mood) as PetMood)) return fail('心情不合法')
      next.mood = String(body.mood)
    }
    if (body.status !== undefined) {
      if (body.status !== 'alive' && body.status !== 'dead') return fail('状态不合法')
      next.status = String(body.status)
    }
    if (body.speciesId !== undefined) {
      const sid = body.speciesId === null || body.speciesId === '' ? null : String(body.speciesId)
      if (sid && !spMap.has(sid)) return fail('找不到这个品种')
      next.species_id = sid
    }
    if (body.deified !== undefined) {
      next.deified_at = body.deified ? pet.deified_at ?? nowIso() : null
    }

    next.power = powerOf(next, cfg)
    // 达标就自动封神（没手动取消的话）
    if (!next.deified_at && maybeDeified(next.level, next.rarity as PetRarity, next.power, cfg)) {
      next.deified_at = nowIso()
    }

    // 「展示」要保证全服每个主人最多一只
    if (body.shown === true) {
      await db.prepare('UPDATE pets SET shown = 0 WHERE owner_id = ?').bind(pet.owner_id).run()
      next.shown = 1
    } else if (body.shown === false) {
      next.shown = 0
    }

    await db
      .prepare(
        `UPDATE pets SET name = ?, gender = ?, element = ?, rarity = ?, level = ?, exp = ?,
           atk = ?, def = ?, hp = ?, intel = ?, energy = ?, energy_max = ?, mood = ?, status = ?,
           power = ?, base_atk = ?, base_def = ?, base_hp = ?, base_intel = ?, species_id = ?,
           deified_at = ?, shown = ?, updated_at = ?
         WHERE id = ?`,
      )
      .bind(
        next.name,
        next.gender,
        next.element,
        next.rarity,
        next.level,
        next.exp,
        next.atk,
        next.def,
        next.hp,
        next.intel,
        next.energy,
        next.energy_max,
        next.mood,
        next.status,
        next.power,
        next.base_atk,
        next.base_def,
        next.base_hp,
        next.base_intel,
        next.species_id,
        next.deified_at,
        next.shown,
        nowIso(),
        next.id,
      )
      .run()
    await maybeOpenRoom(db, next.owner_id, cfg)

    const fresh = await petById(db, pet.id)
    return ok({ pet: fresh ? petView(fresh, cfg, spMap) : null })
  }

  return null
}

/* ---------------- 抽卡结果里的「未落地」卡（与 petView 同形） ---------------- */

function specView(spec: PetSpec, cfg: PetConfig, spMap?: SpeciesMap) {
  return {
    id: '',
    name: spec.name,
    gender: spec.gender,
    element: spec.element,
    rarity: spec.rarity,
    level: 1,
    exp: 0,
    expNext: expNeeded(1, cfg),
    atk: spec.atk,
    def: spec.def,
    hp: spec.hp,
    intel: spec.intel,
    power: powerOf(spec, cfg),
    form: formOf(1, spec.rarity as PetRarity, cfg),
    status: 'alive',
    shown: false,
    species: spec.speciesId
      ? speciesView(spMap?.get(spec.speciesId)) ?? {
          id: spec.speciesId,
          name: null,
          description: '',
          imageUrl: null,
        }
      : null,
  }
}
