import type { DB } from './db'
import { SCHEMA_SQL } from './schema'
import {
  generateKey,
  hashPassword,
  randomHex,
  sha256Hex,
  verifyPassword,
} from './crypto'
import { validateContent } from '../src/data/validate'
import { BOOKSHELF_REQUIRED_AGREEMENTS, LEGAL_DOCS, LEGAL_VERSION } from '../src/data/legal'
import { pickStorage } from './storage'
import {
  canVote,
  getVoteEvent,
  getVoteOptions,
  grantActionVote,
  grantLoginVote,
  grantVoteTicket,
  insertVoteEvent,
  localPeriod,
  parseVoteRules,
  voteBalance,
  voteCounts,
  voteEventView,
  votePhase,
  type VoteEventRow,
  type VoteOptionRow,
} from './votes'
import {
  allocateUid,
  describeSpec,
  describeUid,
  formatUid,
  normaliseSpec,
  type IdSpec,
} from './uid'
import { ensurePetBalanceV2, ensurePetBalanceV3, ensurePetBalanceV4, ensurePetEnergyRules, ensurePetExpBoostV3, ensurePetGrowthRebalance, ensurePetItemsSeed, ensurePetPityCountReset, ensurePetSpeciesSeed, handlePetRoutes } from './pets'

export interface Env {
  db: DB
  /** 首次创建管理员用的口令，部署时用 secret 注入 */
  adminCode: string
  /** 测试环境可以把自动建总管理员关掉 */
  disableBootstrapSuper?: string
}

export type AdminPerm =
  | 'content'
  | 'users'
  | 'keys'
  | 'comments'
  | 'content:home'
  | 'content:about'
  | 'content:members'
  | 'content:works'
  | 'content:changelog'
  | 'content:publish'
  | 'users:view'
  | 'users:edit'
  | 'users:delete'
  | 'users:uid'
  | 'keys:issue'
  | 'keys:revoke'
  | 'comments:review'
  | 'reports:review'

export interface User {
  id: string
  /** 固定的数字账号 ID，注册后不再变化 */
  uid: number | null
  name: string
  avatar: string | null
  /** 管理员发过的所有称号 */
  titles: string[]
  /** 自己选择展示的称号（最多 3 个） */
  shownTitles: string[]
  /** 称号框样式，管理员指定 */
  badgeStyle: string | null
  /** 个性签名 */
  signature: string | null
  /** 是否隐藏身份徽章（只显示自己选的称号） */
  hideBadge: boolean
  /** 头像框 */
  avatarFrame: string | null
  /** 赞助到期时间（null 表示不是赞助者） */
  sponsorUntil: string | null
  /** 主页外观：normal / sponsor / vip / svip */
  profileStyle: string | null
  /** 管理员发放的高级/顶级外观 */
  skinVip: boolean
  skinSvip: boolean
  skinVipUntil: string | null
  skinSvipUntil: string | null
  /** 每个称号单独的外观（称号 → 铭牌） */
  titleStyles: Record<string, string>
  /** 已拥有的铭牌 */
  plates: string[]
  /** 隐私设置 */
  privacy: {
    showFollowing: boolean
    showFollowers: boolean
    showPopularity: boolean
    showPosts: boolean
  }
  /** 称号/铭牌的到期时间 */
  titleExpires: Record<string, string>
  plateExpires: Record<string, string>
  /** 头像框到期时间 */
  avatarFrameUntil: string | null
  avatarFrameExpired: boolean
  role: 'superadmin' | 'admin' | 'member' | 'visitor'
  verified: boolean
  /** 分管理员的权限；总管理员恒为全部 */
  perms: AdminPerm[]
  /** 警告次数与处罚到期时间 */
  warnings: number
  interactionUntil: string | null
  publishUntil: string | null
  frozenUntil: string | null
}

interface UserRow {
  id: string
  uid: number | null
  name: string
  avatar: string | null
  title: string | null
  titles: string | null
  shown_titles: string | null
  badge_style: string | null
  signature: string | null
  hide_badge: number | null
  title_styles: string | null
  plates: string | null
  avatar_frame: string | null
  avatar_frame_until: string | null
  title_expires: string | null
  plate_expires: string | null
  privacy: string | null
  sponsor_until: string | null
  sponsor_since: string | null
  profile_style: string | null
  skin_vip: number | null
  skin_svip: number | null
  skin_vip_until: string | null
  skin_svip_until: string | null
  member_id: string | null
  primary_device_id: string | null
  warnings: number | null
  last_warning_at: string | null
  interaction_until: string | null
  publish_until: string | null
  frozen_until: string | null
  perms: string | null
  password_hash: string
  salt: string
  role: string
  verified: number
  created_at: string
}

const SESSION_DAYS = 30
const MAX_COMMENT = 200
const MAX_FILE = 2 * 1024 * 1024

/* ---------------- 响应 ---------------- */

/**
 * 极简内存限流：同一个键在窗口期内最多 N 次。
 * Worker 的每个实例独立计数，够挡住手动连点，不追求精确。
 */
const buckets = new Map<string, number[]>()

function tooFast(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now()
  const hits = (buckets.get(key) ?? []).filter((t) => now - t < windowMs)
  if (hits.length >= limit) {
    buckets.set(key, hits)
    return true
  }
  hits.push(now)
  buckets.set(key, hits)
  if (buckets.size > 5000) buckets.clear()
  return false
}

/** 允许的来源：网站自己 + 安卓壳（Capacitor 默认 https://localhost） */
const ALLOWED_ORIGINS = new Set([
  'https://localhost',
  'http://localhost',
  'capacitor://localhost',
])

function corsHeaders(origin: string | null): Record<string, string> {
  if (!origin) return {}
  const ok = ALLOWED_ORIGINS.has(origin) || origin.endsWith('.yacc2026.pages.dev')
  if (!ok) return {}
  return {
    'access-control-allow-origin': origin,
    'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS',
    'access-control-allow-headers': 'content-type, authorization',
    'access-control-max-age': '86400',
    vary: 'origin',
  }
}

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  })

const ok = (data: unknown = {}) => json({ ok: true, data })
const fail = (error: string, status = 400) => json({ ok: false, error }, status)

/* ---------------- schema 只建一次 ---------------- */

const schemas = new WeakMap<DB, Promise<void>>()

/** 结构版本：每次加字段就改这里，改过之后老库会重新跑一遍补列 */
const SCHEMA_VERSION = '2026-12-28a'
const STARTUP_REPAIR_KEY = 'migrate:startup-repairs'
const STARTUP_REPAIR_VERSION = '2026-12-18c'

function ensureSchema(db: DB, createSuper = true): Promise<void> {
  let promise = schemas.get(db)
  if (!promise) {
    const statements = SCHEMA_SQL.split(';')
      .map((s) => s.trim())
      .filter(Boolean)
    promise = (async () => {
      // 先确认数据库版本：已经升级过的库不再在冷启动时跑上百条 CREATE TABLE
      let mark: { value?: string } | null = null
      try {
        mark = await db
          .prepare("SELECT value FROM settings WHERE key = 'schema_version'")
          .first<{ value: string }>()
      } catch {
        // 新库还没有 settings 表，继续执行完整建表
      }
      if (mark?.value === SCHEMA_VERSION) {
        await ensureSuperadmin(db, createSuper)
        await ensureChangelogSeed(db)
        await ensurePetSpeciesSeed(db)
        await ensurePetBalanceV2(db)
        await ensurePetBalanceV3(db)
        await ensurePetBalanceV4(db)
        await ensurePetItemsSeed(db)
        await ensurePetEnergyRules(db)
        await ensurePetGrowthRebalance(db)
        await ensurePetExpBoostV3(db)
        await ensurePetPityCountReset(db)
        const repairMark = await db
          .prepare('SELECT value FROM settings WHERE key = ?')
          .bind(STARTUP_REPAIR_KEY)
          .first<{ value: string }>()
        if (repairMark?.value !== STARTUP_REPAIR_VERSION) {
          await repairSystemMessageTargets(db)
          await repairFollowNotifications(db)
          await repairShadowFollows(db)
          await db
            .prepare(
              `INSERT INTO settings (key, value) VALUES (?, ?)
               ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
            )
            .bind(STARTUP_REPAIR_KEY, STARTUP_REPAIR_VERSION)
            .run()
        }
        return
      }

      try {
        // D1 / 本地 SQLite 都支持一次执行多条建表语句，减少冷启动的数据库往返
        await db.exec(SCHEMA_SQL)
      } catch {
        for (const sql of statements) {
          await db.prepare(sql).run()
        }
      }

      // 老库补列：新库这两条会报「duplicate column」，忽略
      for (const sql of [
        'ALTER TABLE sessions ADD COLUMN device TEXT',
        'ALTER TABLE sessions ADD COLUMN device_id TEXT',
        'ALTER TABLE login_requests ADD COLUMN device_id TEXT',
        'ALTER TABLE posts ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0',
        'ALTER TABLE users ADD COLUMN uid INTEGER',
        'ALTER TABLE users ADD COLUMN avatar TEXT',
        'ALTER TABLE users ADD COLUMN signup_ip TEXT',
        'ALTER TABLE activation_keys ADD COLUMN spec TEXT',
        'ALTER TABLE users ADD COLUMN perms TEXT',
        'ALTER TABLE users ADD COLUMN title TEXT',
        'ALTER TABLE users ADD COLUMN titles TEXT',
        'ALTER TABLE users ADD COLUMN shown_titles TEXT',
        'ALTER TABLE users ADD COLUMN badge_style TEXT',
        'ALTER TABLE users ADD COLUMN signature TEXT',
        'ALTER TABLE users ADD COLUMN hide_badge INTEGER NOT NULL DEFAULT 0',
        'ALTER TABLE users ADD COLUMN title_styles TEXT',
        'ALTER TABLE users ADD COLUMN avatar_frame TEXT',
        'ALTER TABLE users ADD COLUMN sponsor_until TEXT',
        'ALTER TABLE users ADD COLUMN profile_style TEXT',
        'ALTER TABLE users ADD COLUMN skin_vip INTEGER NOT NULL DEFAULT 0',
        'ALTER TABLE users ADD COLUMN skin_svip INTEGER NOT NULL DEFAULT 0',
        'ALTER TABLE products ADD COLUMN image TEXT',
        'ALTER TABLE users ADD COLUMN plates TEXT',
        'ALTER TABLE users ADD COLUMN avatar_frame_until TEXT',
        'ALTER TABLE users ADD COLUMN title_expires TEXT',
        'ALTER TABLE users ADD COLUMN plate_expires TEXT',
        'ALTER TABLE users ADD COLUMN privacy TEXT',
        'ALTER TABLE users ADD COLUMN sponsor_since TEXT',
        'ALTER TABLE users ADD COLUMN skin_vip_until TEXT',
        'ALTER TABLE system_messages ADD COLUMN target_ids TEXT',
        "ALTER TABLE system_messages ADD COLUMN style TEXT NOT NULL DEFAULT 'normal'",
        'ALTER TABLE system_messages ADD COLUMN signature TEXT',
        "ALTER TABLE notifications ADD COLUMN category TEXT NOT NULL DEFAULT 'social'",
        'ALTER TABLE users ADD COLUMN skin_svip_until TEXT',
        'ALTER TABLE user_stats ADD COLUMN member_points INTEGER NOT NULL DEFAULT 0',
        'ALTER TABLE user_stats ADD COLUMN daily_kinds TEXT',
        'ALTER TABLE users ADD COLUMN member_id TEXT',
        'ALTER TABLE comments ADD COLUMN parent_id TEXT',
        'ALTER TABLE comments ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0',
        'ALTER TABLE comments ADD COLUMN reply_to_name TEXT',
        'ALTER TABLE comments ADD COLUMN image TEXT',
        'ALTER TABLE chapter_comments ADD COLUMN image TEXT',
        'ALTER TABLE users ADD COLUMN signup_keyless INTEGER NOT NULL DEFAULT 0',
        'ALTER TABLE users ADD COLUMN novel_review_exempt INTEGER NOT NULL DEFAULT 0',
        'ALTER TABLE novels ADD COLUMN category TEXT NOT NULL DEFAULT \'\'',
        'ALTER TABLE novels ADD COLUMN views INTEGER NOT NULL DEFAULT 0',
        'ALTER TABLE novel_chapters ADD COLUMN review_note TEXT',
        'ALTER TABLE system_message_responses ADD COLUMN snapshot TEXT',
        'ALTER TABLE users ADD COLUMN primary_device_id TEXT',
        'ALTER TABLE users ADD COLUMN warnings INTEGER NOT NULL DEFAULT 0',
        'ALTER TABLE users ADD COLUMN last_warning_at TEXT',
        'ALTER TABLE users ADD COLUMN interaction_until TEXT',
        'ALTER TABLE users ADD COLUMN publish_until TEXT',
        'ALTER TABLE users ADD COLUMN frozen_until TEXT',
        'ALTER TABLE novels ADD COLUMN cover_key TEXT',
        'ALTER TABLE follows ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0',
        "ALTER TABLE auth_devices ADD COLUMN mode TEXT NOT NULL DEFAULT 'concurrent'",
        'ALTER TABLE auth_devices ADD COLUMN last_seen_at TEXT',
        'ALTER TABLE pets ADD COLUMN species_id TEXT',
        'ALTER TABLE pets ADD COLUMN energy_at TEXT',
        'ALTER TABLE pets ADD COLUMN buff_kind TEXT',
        'ALTER TABLE pets ADD COLUMN buff_until TEXT',
        'ALTER TABLE pets ADD COLUMN buff_mult REAL',
        'ALTER TABLE pets ADD COLUMN effects TEXT',
        'ALTER TABLE pet_items ADD COLUMN limit_enabled INTEGER NOT NULL DEFAULT 0',
        'ALTER TABLE pet_items ADD COLUMN limit_count INTEGER NOT NULL DEFAULT 0',
        'ALTER TABLE pet_species ADD COLUMN image_url TEXT',
        'ALTER TABLE pet_species ADD COLUMN rarity TEXT',
        'ALTER TABLE pet_species ADD COLUMN gender TEXT',
        'ALTER TABLE pet_species ADD COLUMN base_level INTEGER NOT NULL DEFAULT 1',
        'ALTER TABLE pet_species ADD COLUMN submitted_by TEXT',
      ]) {
        try {
          await db.prepare(sql).run()
        } catch {
          /* 列已存在 */
        }
      }
      await normaliseLegacyUids(db)
      await backfillPrimaryDevices(db)
      // 历史无密钥账号：当时注册都没有 verified，且不是 bootstrap 管理员
      await db
        .prepare(
          `UPDATE users SET signup_keyless = 1
           WHERE verified = 0 AND COALESCE(signup_ip, '') <> 'bootstrap'`,
        )
        .run()
      await db
        .prepare("UPDATE novels SET category = '其他' WHERE COALESCE(category, '') = ''")
        .run()
      await ensureSuperadmin(db, createSuper)
      await ensureChangelogSeed(db)
      await repairSystemMessageTargets(db)
      await repairFollowNotifications(db)
      await repairShadowFollows(db)
      await db
        .prepare(
          `INSERT INTO settings (key, value) VALUES (?, ?)
           ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
        )
        .bind(STARTUP_REPAIR_KEY, STARTUP_REPAIR_VERSION)
        .run()
      await ensureStoreSeed(db)
      await ensurePetSpeciesSeed(db)
      await ensurePetBalanceV2(db)
      await ensurePetBalanceV3(db)
      await ensurePetBalanceV4(db)
      await ensurePetItemsSeed(db)
      await ensurePetEnergyRules(db)
      await ensurePetGrowthRebalance(db)
      await ensurePetExpBoostV3(db)
      await ensurePetPityCountReset(db)
      await ensureIdentityTitles(db)
      await db
        .prepare(
          "INSERT INTO settings (key, value) VALUES ('schema_version', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        )
        .bind(SCHEMA_VERSION)
        .run()
    })().catch((err) => {
      schemas.delete(db)
      throw err
    })
    schemas.set(db, promise)
  }
  return promise
}

/* ---------------- 小工具 ---------------- */

function cleanName(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const name = value.trim()
  if (name.length < 2 || name.length > 12) return null
  return name
}

function cleanPassword(value: unknown): string | null {
  if (typeof value !== 'string') return null
  if (value.length < 6 || value.length > 72) return null
  return value
}

const nowIso = () => new Date().toISOString()

function toUser(row: UserRow): User {
  return {
    id: row.id,
    uid: row.uid ?? null,
    name: row.name,
    avatar: row.avatar ?? null,
    titles: parseTitles(row.titles, row.title).filter((t) => {
      try {
        const exp = row.title_expires ? (JSON.parse(row.title_expires) as Record<string, string>) : {}
        return !exp[t] || exp[t] > nowIso()
      } catch {
        return true
      }
    }),
    shownTitles: parseShown(row.shown_titles, row.titles, row.title, row.title_expires as string | null),
    badgeStyle: row.badge_style ?? null,
    signature: row.signature ?? null,
    hideBadge: Number(row.hide_badge ?? 0) === 1,
    avatarFrame: row.avatar_frame ?? null,
    sponsorUntil: row.sponsor_until ?? null,
    profileStyle: row.profile_style ?? null,
    skinVip: Number(row.skin_vip ?? 0) === 1,
    skinSvip: Number(row.skin_svip ?? 0) === 1,
    skinVipUntil: row.skin_vip_until ?? null,
    skinSvipUntil: row.skin_svip_until ?? null,
    titleStyles: parseTitleStyles(row.title_styles),
    privacy: parsePrivacy(row.privacy),
    titleExpires: (() => {
      try {
        return JSON.parse(row.title_expires ?? '{}') as Record<string, string>
      } catch {
        return {}
      }
    })(),
    plateExpires: (() => {
      try {
        return JSON.parse(row.plate_expires ?? '{}') as Record<string, string>
      } catch {
        return {}
      }
    })(),
    plates: (() => {
      let exp: Record<string, string> = {}
      try {
        exp = row.plate_expires ? (JSON.parse(row.plate_expires) as Record<string, string>) : {}
      } catch {
        exp = {}
      }
      return parsePlates(row.plates).filter((pl) => !exp[pl] || exp[pl] > nowIso())
    })(),
    avatarFrameUntil: row.avatar_frame_until ?? null,
    avatarFrameExpired: Boolean(
      row.avatar_frame_until && row.avatar_frame_until < nowIso(),
    ),
    role:
      row.role === 'superadmin'
        ? 'superadmin'
        : row.role === 'admin'
          ? 'admin'
          : 'visitor',
    verified: row.verified === 1,
    perms: parsePerms(row.perms),
    warnings: Number(row.warnings ?? 0),
    interactionUntil: row.interaction_until ?? null,
    publishUntil: row.publish_until ?? null,
    frozenUntil: row.frozen_until ?? null,
  }
}

const ALL_PERMS: AdminPerm[] = [
  'content',
  'users',
  'keys',
  'comments',
  'content:home',
  'content:about',
  'content:members',
  'content:works',
  'content:changelog',
  'content:publish',
  'users:view',
  'users:edit',
  'users:delete',
  'users:uid',
  'reports:review',
  'keys:issue',
  'keys:revoke',
  'comments:review',
]

/** 旧的粗粒度权限等价于它下面所有细分权限 */
const LEGACY_MAP: Record<string, AdminPerm[]> = {
  content: [
    'content:home',
    'content:about',
    'content:members',
    'content:works',
    'content:changelog',
    'content:publish',
  ],
  users: ['users:view', 'users:edit', 'users:delete', 'users:uid', 'reports:review'],
  keys: ['keys:issue', 'keys:revoke'],
  comments: ['comments:review'],
}

const MAX_TITLES = 10
const MAX_SHOWN = 3

/** 解析称号列表；兼容只有一个称号的老数据 */
function parseTitles(raw: string | null | undefined, legacy: string | null): string[] {
  if (raw) {
    try {
      const list = JSON.parse(raw)
      if (Array.isArray(list)) {
        return list.filter((x): x is string => typeof x === 'string').slice(0, MAX_TITLES)
      }
    } catch {
      /* 忽略 */
    }
  }
  return legacy ? [legacy] : []
}

/** 行为积分（只有登录按天给，其余按次） */
const POINT_RULES: Record<string, number> = {
  login: 10,
  post: 5,
  comment: 3,
  follow: 2,
}

/** 积分 → 等级：1 级 0 分，之后每级所需积分递增 */
function levelOf(points: number): number {
  return Math.floor(Math.sqrt(Math.max(0, points) / 40)) + 1
}

async function getStats(
  db: DB,
  userId: string,
): Promise<{ points: number; level: number; visits: number; gifts: number }> {
  const row = await db
    .prepare('SELECT points, visits, gifts FROM user_stats WHERE user_id = ?')
    .bind(userId)
    .first<{ points: number; visits: number; gifts: number }>()
  const points = Number(row?.points ?? 0)
  return {
    points,
    level: levelOf(points),
    visits: Number(row?.visits ?? 0),
    gifts: Number(row?.gifts ?? 0),
  }
}

async function awardPoints(db: DB, userId: string, kind: string): Promise<void> {
  const task = await db
    .prepare('SELECT points, daily_limit, active FROM point_tasks WHERE kind = ?')
    .bind(kind)
    .first<{ points: number; daily_limit: number; active: number }>()
  const delta = numberOf(task?.points, POINT_RULES[kind] ?? 0)
  if (!delta || Number(task?.active ?? 1) !== 1) return

  // 每日次数限制
  const today = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10)
  const row = await db
    .prepare('SELECT daily_kinds FROM user_stats WHERE user_id = ?')
    .bind(userId)
    .first<{ daily_kinds: string | null }>()
  let daily: Record<string, number> = {}
  try {
    const parsed = JSON.parse(row?.daily_kinds ?? '{}') as Record<string, unknown>
    if (parsed.__date === today) {
      daily = parsed as Record<string, number>
    }
  } catch {
    daily = {}
  }
  const limit = numberOf(task?.daily_limit, 1)
  const used = numberOf(daily[kind], 0)
  if (limit > 0 && used >= limit) return
  daily[kind] = used + 1
  ;(daily as unknown as { __date: string }).__date = today

  await db
    .prepare(
      `INSERT INTO user_stats (user_id, points, daily_kinds, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET points = points + ?, daily_kinds = ?, updated_at = ?`,
    )
    .bind(userId, delta, JSON.stringify(daily), nowIso(), delta, JSON.stringify(daily), nowIso())
    .run()
}

function numberOf(value: unknown, fallback: number): number {
  const n = Number(value)
  return Number.isFinite(n) ? n : fallback
}

const BADGE_STYLES = [
  'crew',
  'member',
  'vip',
  'svip',
  'gold',
  'emerald',
  'silver',
  'neon',
  'rosy',
  'plain',
  'tianbang1',
  'tianbang2',
  'tianbang3',
  'tianbang4',
]

/** 身份称号与铭牌固定搭配 */
const IDENTITY_PLATES: Record<string, string> = {
  管理员: 'admin',
  剧组成员: 'crew',
  认证成员: 'member',
}

const DEFAULT_PRIVACY = {
  showFollowing: true,
  showFollowers: true,
  showPopularity: true,
  showPosts: true,
}

function parsePrivacy(raw: string | null | undefined) {
  if (!raw) return { ...DEFAULT_PRIVACY }
  try {
    const obj = JSON.parse(raw) as Record<string, unknown>
    return {
      showFollowing: obj.showFollowing !== false,
      showFollowers: obj.showFollowers !== false,
      showPopularity: obj.showPopularity !== false,
      showPosts: obj.showPosts !== false,
    }
  } catch {
    return { ...DEFAULT_PRIVACY }
  }
}

function parsePlates(raw: string | null | undefined): string[] {
  if (!raw) return []
  try {
    const list = JSON.parse(raw) as unknown[]
    return list.filter((x): x is string => typeof x === 'string')
  } catch {
    return []
  }
}

function parseTitleStyles(raw: string | null | undefined): Record<string, string> {
  if (!raw) return {}
  try {
    const obj = JSON.parse(raw) as Record<string, unknown>
    const out: Record<string, string> = {}
    for (const [k, v] of Object.entries(obj)) {
      if (typeof v === 'string' && BADGE_STYLES.includes(v)) out[k] = v
    }
    return out
  } catch {
    return {}
  }
}

function parseShown(
  raw: string | null | undefined,
  titlesRaw: string | null | undefined,
  legacy: string | null,
  expiresRaw?: string | null,
): string[] {
  const titlesAll = parseTitles(titlesRaw, legacy)
  let exp: Record<string, string> = {}
  if (expiresRaw) {
    try {
      exp = JSON.parse(expiresRaw) as Record<string, string>
    } catch {
      exp = {}
    }
  }
  const all = titlesAll.filter((t) => !exp[t] || exp[t] > nowIso())
  if (raw) {
    try {
      const list = JSON.parse(raw)
      if (Array.isArray(list)) {
        const picked = list.filter((x): x is string => typeof x === 'string')
        const valid = picked.filter((t) => all.includes(t)).slice(0, MAX_SHOWN)
        if (valid.length > 0) return valid
      }
    } catch {
      /* 忽略 */
    }
  }
  return all.slice(0, 1)
}

function parsePerms(raw: string | null | undefined): AdminPerm[] {
  if (!raw) return []
  try {
    const list = JSON.parse(raw)
    if (!Array.isArray(list)) return []
    return list.filter((x): x is AdminPerm => ALL_PERMS.includes(x as AdminPerm))
  } catch {
    return []
  }
}

/** 论坛里只显示大类身份，不展示具体分工和季数 */
function shortBadge(role: string | null, uid: number | null): string {
  if (role === 'admin' || role === 'superadmin') return '管理员'
  const code = formatUid(uid)
  if (code[0] === '1') return '剧组成员'
  if (code[0] === '2') return '认证成员'
  return '普通访客'
}

/** 徽章的种类，用来区分颜色和角标 */
function badgeKind(role: string | null, uid: number | null): string {
  if (role === 'admin' || role === 'superadmin') return 'admin'
  const code = formatUid(uid)
  if (code[0] === '1') return 'crew'
  if (code[0] === '2') return 'member'
  return 'guest'
}

function can(me: User | null, perm: AdminPerm): boolean {
  if (!me) return false
  if (me.role === 'superadmin') return true
  if (me.role !== 'admin') return false
  if (me.perms.includes(perm)) return true
  // 拥有粗粒度权限 = 拥有它下面的所有细分权限
  for (const [parent, children] of Object.entries(LEGACY_MAP)) {
    if (children.includes(perm) && me.perms.includes(parent as AdminPerm)) return true
  }
  return false
}

/**
 * 老版本用的是 6 位流水号，这里统一重排成新的五位规则。
 * 老账号先按「剧组成员 · 导演 · 两季都参与」占位，之后可以在后台改。
 */
export async function normaliseLegacyUids(db: DB): Promise<void> {
  // 1) 老版本的 6 位流水号 → 剧组成员
  const rows = await db
    .prepare('SELECT id FROM users WHERE uid IS NULL OR uid >= 100000 ORDER BY created_at ASC')
    .all<{ id: string }>()
  for (const row of rows) {
    const uid = await allocateUid(db, { kind: 'crew', role: 1, season: 9 })
    await db.prepare('UPDATE users SET uid = ? WHERE id = ?').bind(uid, row.id).run()
  }

  // 2) 普通访客从 0xxxx 改成 3xxxx
  //    这一步只做一次：否则管理员手动设的 00001 会被反复改掉
  const migrated = await db
    .prepare('SELECT value FROM settings WHERE key = ?')
    .bind(GUEST_MIGRATION_KEY)
    .first<{ value: string }>()
  if (!migrated) {
    const guests = await db
      .prepare(
        "SELECT id FROM users WHERE uid < 10000 AND role = 'visitor' AND verified = 0 ORDER BY uid ASC",
      )
      .all<{ id: string }>()
    for (const row of guests) {
      const uid = await allocateUid(db, { kind: 'guest' })
      await db.prepare('UPDATE users SET uid = ? WHERE id = ?').bind(uid, row.id).run()
    }
    await db
      .prepare(
        'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      )
      .bind(GUEST_MIGRATION_KEY, '1')
      .run()
  }
}

/**
 * 保证系统里始终有一个总管理员。
 * 老版本建的管理员只有 role='admin'、没有权限字段，升级后会变成「什么都不能管」，
 * 这里把它们中的第一个提升为总管理员。
 * 优先级：名字叫 yacc-admin 的 → 最早创建的管理员。
 */
const GUEST_MIGRATION_KEY = 'migrate:guest-uid-v3'
/** 1.1.x 的正式更新日志（以此为准，覆盖旧数据） */
const CHANGELOG_CANON = [
  {
    version: '1.1.29',
    date: '2026-12-18',
    items: [
      '书架作品新增浏览量，在书架和作品详情中展示',
    ],
  },
  {
    version: '1.1.28',
    date: '2026-12-18',
    items: [
      '平板横屏翻页改为左右半页翻页动画，正文仍为单页排版，修复翻页时下一页文字漏出',
      '自动翻页在打开阅读设置时暂停；章节末尾可直接进入上一章、下一章',
    ],
  },
  {
    version: '1.1.27',
    date: '2026-12-18',
    items: [
      '书架分类改为按主题 / 文本类型归类，作者标签只在作品简介中展示',
      '修复阅读设置上下滑动时误触字号，以及平板字体切换不生效的问题',
      '平板翻页页宽铺满屏幕，翻页改为 3D 翻页效果',
    ],
  },
  {
    version: '1.1.26',
    date: '2026-12-16',
    items: [
      '评论区支持发一张图片，未点击时显示为小图，点击后查看大图',
      '评论可以是纯文字、文字配图或只发一张图片',
      '章节评论也同步支持发一张图片',
    ],
  },
  {
    version: '1.1.25',
    date: '2026-12-16',
    items: [
      '阅读页章节末尾新增点赞，点赞后会实时显示数量',
    ],
  },
  {
    version: '1.1.24',
    date: '2026-12-16',
    items: [
      '修复阅读页「阅读设置」点击后弹层被阅读层遮挡、没有反应的问题',
      '阅读设置新增字体、段间距、首行缩进、页边距和亮度调节',
      '字号范围扩大，自动翻页间隔可调，设置会自动保存',
    ],
  },
  {
    version: '1.1.23',
    date: '2026-12-13',
    items: [
      '平板内容区铺满屏幕，不再保留左右空白，并拉开首页介绍框与推荐、活动之间的间距',
      '平板首页推荐与活动改为双栏，论坛横屏双列，轮播改为 16:9 舞台',
      '平板首页大标题收缩后会保持在页面正中',
    ],
  },
  {
    version: '1.1.22',
    date: '2026-12-12',
    items: [
      '平板使用独立宽版布局并保留底部 tab，不再误用桌面侧栏',
      '修复首页推荐轮播横滑时底部 tab 抖动，拖动后不再误触进入作品详情',
      '书架长章节编辑自动跟随文末，发布内容中的手动换行按原样保留',
      '「我的」页重新分组；成员主页的「帖子」标签会展示论坛帖子',
    ],
  },
  {
    version: '1.1.21',
    date: '2026-12-12',
    items: [
      '忘记密码支持恢复码、已登录设备、设备批准和管理员临时密码四种方式',
      '恢复码一次性使用；所有找回方式完成后旧设备退出登录',
      '登录页密码框下新增「忘记密码？」入口',
    ],
  },
  {
    version: '1.1.20',
    date: '2026-12-11',
    items: [
      '系统消息稳定送达，社交与系统消息统一在「全部 / 系统」显示并实时刷新',
      '关注提醒可进入对方主页，互关后显示「互关」标志',
      '全站支持 @ 成员，成员选择器支持昵称/ID 搜索与模糊匹配，被提及会收到提醒',
      '公告、活动、关于等官方内容中的 @ 昵称也可点击跳转',
    ],
  },
  {
    version: '1.1.18',
    date: '2026-12-10',
    items: [
      '封面上传支持双指开合缩放、单指拖动和重置，裁剪更自由',
      '头像上传也改成同样的双指缩放与拖动方式',
      '封面会自动压缩到合适大小，确认后再上传',
    ],
  },
  {
    version: '1.1.17',
    date: '2026-12-10',
    items: [
      '书架支持自定义封面：上传 JPG/PNG/WebP，自动裁成 3:4 并压缩',
      '可以恢复成按书名自动生成的封面',
      '自定义封面会同步显示在书架、详情和继续阅读',
    ],
  },
  {
    version: '1.1.16',
    date: '2026-12-10',
    items: [
      '书架支持导入 .docx：自动按标题拆章，导入前可以预览、改名、调顺序',
      '只支持 .docx；老的 .doc 需要先在 Word/WPS 里另存为 .docx',
      'Word 里的图片暂不导入，只保留文字内容',
    ],
  },
  {
    version: '1.1.15',
    date: '2026-12-10',
    items: [
      '帖子、评论、书架作品和章节、用户主页新增举报入口',
      '举报后会收到处理结果，违规账号可能被警告、限制互动、暂停发布或冻结',
      '处罚会通知用户，并立即限制对应操作；冻结账号会退出所有设备',
    ],
  },
  {
    version: '1.1.14',
    date: '2026-12-10',
    items: [
      '书架发布前必须同意《书架创作者协议》和《隐私政策》',
      '新增《用户服务协议》《隐私政策》《书架创作者协议》《书架内容规范》',
      '书架只接受原创或已获授权的内容，禁止盗用、抄袭和搬运网络内容',
    ],
  },
  {
    version: '1.1.13',
    date: '2026-12-10',
    items: [
      '针对希沃白板等大屏设备优化显示：自动修正过窄视口和界面缩放',
      '老设备自动切换性能模式，减少毛玻璃和动画，加载和滑动手感更顺',
      '外观设置新增「显示检测与界面缩放」，可以手动调整',
    ],
  },
  {
    version: '1.1.12',
    date: '2026-12-10',
    items: [
      '新设备登录需要已有设备批准，可以选择「同时登录」或「单机登录」',
      '批准过的设备会被记住，下次登录直接进入，不再重复申请',
      '注册用的设备成为主设备，可以移除其他设备或把主设备转让出去',
    ],
  },
  {
    version: '1.1.11',
    date: '2026-12-09',
    items: [
      '打开网站更快：内容和登录状态同时加载，不用一个等一个',
      '常用页面会先显示上次看过的内容，再在后台悄悄更新',
      '下拉刷新会清掉本地缓存，重新从服务器拉取',
    ],
  },
  {
    version: '1.1.10',
    date: '2026-12-08',
    items: [
      '底栏恢复五个标签，论坛回到正中间，快速发帖按钮也回到正中',
      '书架收进「作品」页，顶部可以一键切换影视作品和书架',
      '消息、书架、商城、个人主页等常用页面加载更快，会先显示上次的内容',
    ],
  },
  {
    version: '1.1.9',
    date: '2026-12-08',
    items: [
      '新增「书架」：可以在站内发布和阅读小说、文章',
      '书架支持搜书名、按标签筛选，以及最新/最热/最近更新排序',
      '作品页有封面、简介和目录，可以点赞、收藏；没有封面时按书名自动生成',
      '阅读页支持滚动/翻页、字号、行高和四种背景，能自动翻页并记住读到哪',
      '章节能评论，书架收藏和继续阅读在「我的」里也能找到',
      '认证成员可以在「我的创作」里新建作品、按章编辑并提交',
    ],
  },
  {
    version: '1.1.8',
    date: '2026-12-07',
    items: [
      '消息中心把消息分为「社交」和「系统」两栏，未读消息一眼能看到',
      '点开系统消息就能看全文，需要填写的内容可以直接回复',
      '回复会连同当时的消息一起存档，7 天内还能修改',
    ],
  },
  {
    version: '1.1.7',
    date: '2026-11-28',
    items: [
      '新增关注与粉丝列表，点头像旁的关注/粉丝数字就能查看',
      '账号设置里新增隐私设置：可决定列表、人气和帖子是否对外可见',
      '导航栏标题缩放的动画更顺滑，滚动停下不再抖动',
      '评论与回复里过长的昵称改为单行省略，排版更整齐',
    ],
  },
  {
    version: '1.1.6',
    date: '2026-11-28',
    items: [
      '合作伙伴主页换成极光主题，多层光效缓慢流动',
      '合作伙伴列表改为与成员一致的卡片，圆角更大',
      '外观新增主题色（含纯白与自定义调色盘）与毛玻璃透明度',
      '个人主页重新排版：头像居左，数据与关注在右侧',
    ],
  },
  {
    version: '1.1.5',
    date: '2026-11-28',
    items: [
      '下拉刷新重做：顶部圆环跟随手指，拉够松手即可刷新',
      '积分商城可查看是否已装备，并支持一键卸下',
      '论坛与评论区的头像框不再被裁切',
      '文字排版修复，长标题不再被圆角遮住',
    ],
  },
  {
    version: '1.1.4',
    date: '2026-11-24',
    items: [
      '首页推荐改为叠卡式轮播，左右滑动都跟手',
      '公告改为进站弹出，看过之后不再打扰',
      '新增最近访客，只有本人能看到',
    ],
  },
  {
    version: '1.1.3',
    date: '2026-11-24',
    items: [
      '成员页新增「合作伙伴」入口，展示支持我们的伙伴',
      '合作伙伴主页外观可在账号设置里挑选',
      '论坛展示的称号与铭牌和主页保持一致',
    ],
  },
  {
    version: '1.1.2',
    date: '2026-11-24',
    items: [
      '新增积分商城：可用积分兑换铭牌与头像框',
      '每日登录、首次发帖、首次看作品都会获得积分',
      '头像可以套上金色、霓虹或银灰头像框',
    ],
  },
  {
    version: '1.1.1',
    date: '2026-11-24',
    items: [
      '桌面端侧边导航补上论坛入口',
      '首页铃铛随标题大小同步缩放，滚动更顺',
      '论坛的加号会随页面状态变为发帖按钮',
    ],
  },
  {
    version: '1.1.0',
    date: '2026-11-23',
    items: [
      '个人主页全新改版：资料与帖子分区展示',
      '新增等级与积分：每日登录与活跃行为累积，名字后显示等级',
      '新增个性签名与最近访客，互相关注会显示「互相关注」',
      '新增人气值：由主页访问与关注情况综合计算',
      '论坛新增显眼的发帖入口',
    ],
  },
]


const CHANGELOG_KEY = 'migrate:changelog-v23'

/** 后台管理账号已有的关注关系默认全部隐藏，避免出现在粉丝列表和计数里 */
async function repairShadowFollows(db: DB): Promise<void> {
  await db
    .prepare(
      `UPDATE follows SET hidden = 1
       WHERE hidden = 0 AND follower_id IN (
         SELECT id FROM users WHERE name = 'yacc-admin' COLLATE NOCASE
       )`,
    )
    .run()
}

/** 把早期的关注提醒文案和跳转目标补齐；新通知本身已经正确，不会被重复改写 */
export async function repairFollowNotifications(db: DB): Promise<void> {
  const rows = await db
    .prepare(
      `SELECT id, actor_name, target_type FROM notifications
       WHERE type = 'follow'
         AND (body = '关注了你，去打个招呼吧'
              OR target_type IS NULL OR target_type = '')`,
    )
    .all<{ id: string; actor_name: string | null; target_type: string | null }>()
  for (const row of rows) {
    let targetId: string | null = null
    if (row.actor_name) {
      const actor = await db
        .prepare('SELECT uid FROM users WHERE name = ? COLLATE NOCASE')
        .bind(row.actor_name)
        .first<{ uid: number | null }>()
      if (actor?.uid != null) targetId = String(actor.uid)
    }
    await db
      .prepare(
        `UPDATE notifications
         SET body = ?, target_type = 'user', target_id = COALESCE(target_id, ?)
         WHERE id = ?`,
      )
      .bind('点开可以查看 TA 的主页', targetId, row.id)
      .run()
  }
}

async function deleteSystemMessageCascade(db: DB, id: string): Promise<void> {
  await db.prepare('DELETE FROM system_message_files WHERE message_id = ?').bind(id).run()
  await db.prepare('DELETE FROM system_message_responses WHERE message_id = ?').bind(id).run()
  await db.prepare('DELETE FROM system_message_targets WHERE message_id = ?').bind(id).run()
  await db.prepare('DELETE FROM system_messages WHERE id = ?').bind(id).run()
}

async function dispatchSystemMessage(
  db: DB,
  id: string,
): Promise<{ sent: number } | { error: string }> {
  const msg = await db
    .prepare('SELECT id, status, target_type, target_id, target_ids FROM system_messages WHERE id = ?')
    .bind(id)
    .first<{
      id: string
      status: string
      target_type: string
      target_id: string | null
      target_ids: string | null
    }>()
  if (!msg) return { error: '找不到这条消息' }
  if (msg.status === 'withdrawn') return { error: '这条消息已经撤回' }

  let users: { id: string }[] = []
  let many: string[] = []
  try {
    many = JSON.parse(msg.target_ids ?? '[]') as string[]
  } catch {
    many = []
  }
  if (msg.target_type === 'users') {
    if (many.length === 0) return { error: '没有选择收件人' }
    users = many.map((x) => ({ id: x }))
  } else if (msg.target_type === 'user' && msg.target_id) {
    users = [{ id: msg.target_id }]
  } else if (msg.target_type === 'school' || msg.target_type === 'crew') {
    const rows =
      msg.target_type === 'school'
        ? await db
            .prepare('SELECT id FROM users WHERE uid >= 20000 AND uid < 30000')
            .all<{ id: string }>()
        : await db
            .prepare('SELECT id FROM users WHERE uid >= 10000 AND uid < 20000')
            .all<{ id: string }>()
    users = rows
  } else {
    const rows = await db.prepare('SELECT id FROM users').all<{ id: string }>()
    users = rows
  }
  if (users.length === 0) return { error: '没有找到收件人，请检查发送对象或成员身份' }

  for (const user of users) {
    await db
      .prepare(
        `INSERT INTO system_message_targets (message_id, user_id) VALUES (?, ?)
         ON CONFLICT(message_id, user_id) DO NOTHING`,
      )
      .bind(id, user.id)
      .run()
  }
  await db
    .prepare(`UPDATE system_messages SET status = 'sent', sent_at = ? WHERE id = ?`)
    .bind(nowIso(), id)
    .run()
  return { sent: users.length }
}

/**
 * 修复历史系统消息：早期按学校/剧组发送时收件人查询写错，消息状态是已发送但没有收件记录。
 * 启动时补一次，不影响已经正常投递的消息。
 */
export async function repairSystemMessageTargets(db: DB): Promise<void> {
  const rows = await db
    .prepare(
      `SELECT m.id, m.target_type, m.target_id, m.target_ids
       FROM system_messages m
       WHERE m.status = 'sent'
         AND NOT EXISTS (
           SELECT 1 FROM system_message_targets t WHERE t.message_id = m.id
         )`,
    )
    .all<{
      id: string
      target_type: string
      target_id: string | null
      target_ids: string | null
    }>()
  for (const row of rows) {
    let userIds: string[] = []
    if (row.target_type === 'all') {
      const users = await db.prepare('SELECT id FROM users').all<{ id: string }>()
      userIds = users.map((u) => u.id)
    } else if (row.target_type === 'school' || row.target_type === 'crew') {
      const users =
        row.target_type === 'school'
          ? await db
              .prepare('SELECT id FROM users WHERE uid >= 20000 AND uid < 30000')
              .all<{ id: string }>()
          : await db
              .prepare('SELECT id FROM users WHERE uid >= 10000 AND uid < 20000')
              .all<{ id: string }>()
      userIds = users.map((u) => u.id)
    } else if (row.target_type === 'user' && row.target_id) {
      userIds = [row.target_id]
    } else if (row.target_type === 'users') {
      try {
        const parsed = JSON.parse(row.target_ids ?? '[]') as unknown
        if (Array.isArray(parsed)) {
          userIds = parsed.filter((id): id is string => typeof id === 'string')
        }
      } catch {
        userIds = []
      }
    }
    for (const userId of [...new Set(userIds)]) {
      await db
        .prepare(
          `INSERT INTO system_message_targets (message_id, user_id) VALUES (?, ?)
           ON CONFLICT(message_id, user_id) DO NOTHING`,
        )
        .bind(row.id, userId)
        .run()
    }
  }
}

/** 站点历次更新（面向访客，不含管理端功能） */
const CHANGELOG_SEED = [
  {
    version: '1.1.6',
    date: '2026-11-28',
    items: [
      '合作伙伴主页全新视觉：极光背景、细碎星点',
      '合作伙伴名单改称「官方合作伙伴」并显示合作年份',
    ],
  },
  {
    version: '1.1.5',
    date: '2026-11-28',
    items: [
      '外观新增主题色，含纯白与自定义调色盘',
      '个人主页排版重排：头像居左，数据与关注在右',
    ],
  },
  {
    version: '1.1.4',
    date: '2026-11-28',
    items: [
      '下拉刷新重做：顶部圆环跟随手指，拉够松手即刷新',
      '商城物品可查看装备状态，支持一键卸下',
      '论坛头像不再被裁切，头像框完整显示',
    ],
  },
  {
    version: '1.1.4',
    date: '2026-11-24',
    items: [
      '首页推荐改为叠卡式轮播，一张张翻过去',
      '公告改为进站弹出，看过之后不再打扰',
      '调整了文字排版，长标题不再被卡片边框裁掉',
    ],
  },
  {
    version: '1.1.3',
    date: '2026-11-24',
    items: [
      '成员页可以给支持的伙伴打赏「赞助」标识',
      '个人主页新增赞助者身份展示',
      '主页外观可以在账号设置里挑选',
    ],
  },
  {
    version: '1.1.2',
    date: '2026-11-24',
    items: [
      '新增积分商城：可用积分兑换铭牌与头像框',
      '每日登录、首次发帖、首次看片都会获得积分',
      '头像可以套上金色、霓虹或银灰头像框',
    ],
  },
  {
    version: '1.1.1',
    date: '2026-11-24',
    items: [
      '修复了桌面端导航缺少论坛入口的问题',
      '首页铃铛会跟随标题大小变化，滚动更顺',
      '论坛的加号会随页面状态变为发帖按钮',
    ],
  },
  {
    version: '1.0.20',
    date: '2026-11-23',
    items: [
      '全新的铭牌外观：可分别挑选不同风格的称号铭牌',
      '认证徽章区分蓝底（剧组）与金底（学校认证）',
      '铭牌带有细腻流光，VIP 与 SVIP 各有专属造型',
    ],
  },
  {
    version: '1.0.19',
    date: '2026-11-23',
    items: [
      '再次提升加载速度：本地缓存自动清理，长期使用不卡顿',
      '内容与消息的刷新更省电，切回前台才更新',
    ],
  },
  {
    version: '1.0.18',
    date: '2026-11-23',
    items: [
      '新的开屏动画：深色底 + 白色标识，进入更顺滑',
      '网页图标、手机主屏图标统一为同一枚标识',
      '安卓版支持侧滑返回上一级',
    ],
  },
  {
    version: '1.0.17',
    date: '2026-11-22',
    items: [
      '称号可以添加多个，并各自选择展示的外观',
      '个人主页新增关注、粉丝与获赞',
      '被关注时会收到消息提醒',
    ],
  },
  {
    version: '1.0.16',
    date: '2026-11-22',
    items: [
      '论坛上线：可以发帖、配图、点赞与评论',
      '帖子支持楼中楼回复，评论可直接在列表里展开',
      '首页新增论坛入口，只展示最新动态',
    ],
  },
  {
    version: '1.0.15',
    date: '2026-11-22',
    items: [
      '新增 YACC 论坛：可以发帖、配图、点赞和评论',
      '帖子支持评论区与楼中楼回复',
      '首页新增论坛入口，只展示最新动态',
      '个人主页新增关注、粉丝与获赞',
      '被关注时会收到消息提醒',
    ],
  },
  {
    version: '1.0.14',
    date: '2026-11-22',
    items: [
      '大幅提升加载速度：评论、帖子、个人主页优先显示本地缓存',
      '页面内容自动同步，无需手动刷新',
      '重做加载动画，不再出现一排灰色方块',
      '修复偶尔自动退出登录的问题',
    ],
  },
  {
    version: '1.0.13',
    date: '2026-11-22',
    items: [
      '一个账号默认只能在一台设备上登录',
      '在新设备登录时，原设备会收到授权请求',
      '确认过的设备下次登录不再重复请求',
      '可以在设备管理里让其他设备下线',
    ],
  },
  {
    version: '1.0.12',
    date: '2026-11-22',
    items: [
      '新增安卓 App，可安装到桌面全屏使用',
      '新增开屏动画，启动不再白屏',
      '支持侧滑返回上一级',
      'App 版本自动跟随网站更新',
    ],
  },
  {
    version: '1.0.11',
    date: '2026-11-21',
    items: [
      '适配电脑：宽屏下使用左侧导航，内容更舒展',
      '桌面端弹窗改为居中显示',
      '手机端保持原有布局',
      '成员页与账号打通，可直接进入成员的个人主页',
    ],
  },
  {
    version: '1.0.10',
    date: '2026-11-21',
    items: [
      '评论区重做：支持回复、楼中楼展示与折叠',
      '评论可以点赞，被回复时会收到消息',
      '评论改为更简洁的时间与排版样式',
      '全站不再使用 S2 · E3 这类英文标记，改为中文标注',
    ],
  },
  {
    version: '1.0.9',
    date: '2026-11-21',
    items: [
      '账号可以拥有多个称号，并自行选择展示',
      '头像支持直接上传并裁剪',
      '个人主页与成员页打通，可展示参演作品',
      '新增消息中心，集中查看回复与关注',
    ],
  },
]

/**
 * 把历次更新补进线上内容里，只做一次。
 * 已经存在的版本以线上为准，不覆盖。
 */
export async function ensureChangelogSeed(db: DB): Promise<void> {
  // 冷启动频繁时不必每次都把整份内容文档解析一遍；标准清单版本变化时才重跑
  const revision = CHANGELOG_CANON[0]?.version ?? '1'
  const mark = await db
    .prepare('SELECT value FROM settings WHERE key = ?')
    .bind(CHANGELOG_KEY)
    .first<{ value: string }>()
  if (mark?.value === revision) return

  const latest = await db
    .prepare('SELECT version, content FROM documents ORDER BY version DESC LIMIT 1')
    .first<{ version: number; content: string }>()

  if (latest) {
    try {
      const doc = JSON.parse(latest.content) as {
        changelog?: Array<{ version: string; date: string; items: string[] }>
      }
      // 旧编号去掉，同一版本只留一条，并按版本号从新到旧排
      const LEGACY = new Set(['1.6.0', '1.5.0', '1.4.0', '1.3.0', '1.2.0', '1.1.0'])
      const byVersion = new Map<string, { version: string; date: string; items: string[] }>()
      // 1.1.x 顺延：旧 1.1.1 改为 1.1.0，后续依次下移
      const RENUMBER: Record<string, string> = {
        '1.1.4': '1.1.3',
        '1.1.3': '1.1.2',
        '1.1.2': '1.1.1',
        '1.1.1': '1.1.0',
      }
      // 1.1.19 是管理员后台修复；旧 1.1.24–1.1.40 已合并进 1.1.21–1.1.23
      // 这里只清理旧的中间版本，未来新增的 1.1.41+ 会正常保留
      const HIDDEN_VERSIONS = new Set(['1.1.19'])
      const KEPT_COMPACTED = new Set(['1.1.21', '1.1.22', '1.1.23'])
      const isCompactedOut = (version: string) => {
        const match = /^1\.1\.(\d+)$/.exec(version)
        if (!match) return false
        const n = Number(match[1])
        return n >= 21 && n <= 40 && !KEPT_COMPACTED.has(version)
      }
      const ADMIN_WORDS = /管理员|管理端|后台管理/
      for (const entry of Array.isArray(doc.changelog) ? doc.changelog : []) {
        if (
          LEGACY.has(entry.version) ||
          HIDDEN_VERSIONS.has(entry.version) ||
          entry.version === '1.1.40' ||
          (entry.version === '1.1.27' && entry.date === '2026-12-16') ||
          (isCompactedOut(entry.version) && String(entry.date) < '2026-12-13')
        ) {
          continue
        }
        const version = RENUMBER[entry.version] ?? entry.version
        const prev = byVersion.get(version)
        if (!prev) {
          byVersion.set(version, { ...entry, version })
        } else {
          // 同一版本合并条目
          const merged = new Set([...prev.items, ...entry.items])
          byVersion.set(version, {
            version,
            date: prev.date > entry.date ? prev.date : entry.date,
            items: Array.from(merged),
          })
        }
      }
      for (const entry of CHANGELOG_SEED) {
        if (!byVersion.has(entry.version)) byVersion.set(entry.version, entry)
      }
      // 以版本号为唯一键覆盖标准清单：同一版本只可能留下一条。
      // 旧写法把「比 1.1.6 新的 1.1.x」先保留、再拼上标准清单，1.1.7 之后会重复。
      for (const entry of CHANGELOG_CANON) byVersion.set(entry.version, entry)
      const originalJson = JSON.stringify(Array.isArray(doc.changelog) ? doc.changelog : [])
      doc.changelog = Array.from(byVersion.values()).sort((a, b) => {
        const pa = a.version.split('.').map((n) => Number(n) || 0)
        const pb = b.version.split('.').map((n) => Number(n) || 0)
        for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
          const d = (pb[i] ?? 0) - (pa[i] ?? 0)
          if (d !== 0) return d
        }
        return 0
      })
      // 公开日志只写用户能操作到的变化；管理端、警告处罚后台等一律不出现
      for (const entry of byVersion.values()) {
        if (entry.version === '1.1.15') {
          entry.items = entry.items.map((item) =>
            item.includes('管理端')
              ? '举报后会收到处理结果，违规账号可能被警告、限制互动、暂停发布或冻结'
              : item,
          )
        }
        if (entry.version === '1.1.17') {
          entry.items = entry.items.map((item) =>
            item.includes('审核列表')
              ? '自定义封面会同步显示在书架、详情和继续阅读'
              : item,
          )
        }
        if (entry.version === '1.0.0') {
          entry.items = entry.items.filter(
            (item) => !/管理员|导出内容包|完整备份/.test(item),
          )
        }
        entry.items = entry.items.filter((item) => !ADMIN_WORDS.test(item))
      }
      // 只有内容真的变了才写入新版本，避免每次冷启动都产生一条
      if (JSON.stringify(doc.changelog) !== originalJson) {
        await db
          .prepare('INSERT INTO documents (content, published_at, published_by) VALUES (?, ?, ?)')
          .bind(JSON.stringify(doc), nowIso(), null)
          .run()
      }
    } catch {
      /* 内容坏了就跳过，不阻断启动 */
    }
  }

  // 自动迁移写入的版本（published_by 为空）只保留最新一条，避免版本历史被刷屏
  const newestAuto = await db
    .prepare('SELECT MAX(version) AS v FROM documents WHERE published_by IS NULL')
    .first<{ v: number | null }>()
  if (newestAuto?.v) {
    await db
      .prepare('DELETE FROM documents WHERE published_by IS NULL AND version < ?')
      .bind(newestAuto.v)
      .run()
  }

  await db
    .prepare(
      'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    )
    .bind(CHANGELOG_KEY, revision)
    .run()
}

/** 首次启动时总管理员的初始密码（登录后请尽快修改） */
const DEFAULT_SUPER_PASSWORD = 'yacc2026-yu'


/** 默认任务与商品（只在新库补一次） */
/** 老账号补上身份称号（只跑一次） */
async function ensureIdentityTitles(db: DB): Promise<void> {
  const mark = await db
    .prepare("SELECT value FROM settings WHERE key = 'identity_titles'")
    .first<{ value: string }>()
  if (mark?.value === '1') return

  const rows = await db
    .prepare('SELECT id, uid, role, titles, shown_titles FROM users')
    .all<{
      id: string
      uid: number | null
      role: string
      titles: string | null
      shown_titles: string | null
    }>()

  for (const row of rows) {
    const code = formatUid(row.uid)
    const identity =
      row.role === 'admin' || row.role === 'superadmin'
        ? '管理员'
        : code.startsWith('1')
          ? '剧组成员'
          : code.startsWith('2')
            ? '认证成员'
            : null
    if (!identity) continue
    let titles: string[] = []
    try {
      titles = row.titles ? (JSON.parse(row.titles) as string[]) : []
    } catch {
      titles = []
    }
    if (titles.includes(identity)) continue
    const next = [...titles, identity]
    let shown: string[] = []
    try {
      shown = row.shown_titles ? (JSON.parse(row.shown_titles) as string[]) : []
    } catch {
      shown = []
    }
    await db
      .prepare('UPDATE users SET titles = ?, shown_titles = ? WHERE id = ?')
      .bind(
        JSON.stringify(next),
        JSON.stringify(shown.length > 0 ? shown : [identity]),
        row.id,
      )
      .run()
  }

  await db
    .prepare("INSERT INTO settings (key, value) VALUES ('identity_titles', '1') ON CONFLICT(key) DO UPDATE SET value = '1'")
    .run()
}

async function ensureStoreSeed(db: DB): Promise<void> {
  const mark = await db
    .prepare("SELECT value FROM settings WHERE key = 'store_seed'")
    .first<{ value: string }>()
  if (mark?.value === '1') return

  const tasks: Array<[string, string, number, number]> = [
    ['login', '每日登录', 10, 1],
    ['post', '每日首次发帖', 5, 1],
    ['browse', '每日首次浏览作品', 3, 1],
    ['comment', '发表评论', 3, 5],
  ]
  for (const [kind, title, points, limit] of tasks) {
    await db
      .prepare(
        `INSERT INTO point_tasks (kind, title, points, daily_limit, active)
         VALUES (?, ?, ?, ?, 1) ON CONFLICT(kind) DO NOTHING`,
      )
      .bind(kind, title, points, limit)
      .run()
  }

  const products: Array<[string, string, string, number, string, string, number]> = [
    ['p-name-7', '专属铭牌 7 天', '任选一款铭牌，展示 7 天', 120, 'nameplate', 'vip', 7],
    ['p-name-30', '专属铭牌 30 天', '任选一款铭牌，展示 30 天', 400, 'nameplate', 'vip', 30],
    ['p-frame-7', '头像框 7 天', '头像外圈装饰，展示 7 天', 100, 'avatar_frame', 'ring-gold', 7],
    ['p-frame-30', '头像框 30 天', '头像外圈装饰，展示 30 天', 320, 'avatar_frame', 'ring-gold', 30],
  ]
  for (const [id, title, desc, price, kind, value, days] of products) {
    await db
      .prepare(
        `INSERT INTO products (id, title, description, price, currency, kind, value, duration_days, active, sort, created_at)
         VALUES (?, ?, ?, ?, 'points', ?, ?, ?, 1, 0, ?) ON CONFLICT(id) DO NOTHING`,
      )
      .bind(id, title, desc, price, kind, value, days, nowIso())
      .run()
  }

  await db
    .prepare("INSERT INTO settings (key, value) VALUES ('store_seed', '1') ON CONFLICT(key) DO UPDATE SET value = '1'")
    .run()
}

export async function ensureSuperadmin(db: DB, create = true): Promise<void> {
  const named = await db
    .prepare("SELECT id, role FROM users WHERE name = ? COLLATE NOCASE")
    .bind('yacc-admin')
    .first<{ id: string; role: string }>()

  if (named) {
    if (named.role !== 'superadmin') {
      await db
        .prepare("UPDATE users SET role = 'superadmin', perms = NULL WHERE id = ?")
        .bind(named.id)
        .run()
    }
    return
  }

  // 没有 yacc-admin 就补建一个，保证随时能进后台
  if (!create) return
  const salt = randomHex(16)
  const passwordHash = await hashPassword(DEFAULT_SUPER_PASSWORD, salt)
  const uid = await allocateUid(db, { kind: 'guest' })
  await db
    .prepare(
      `INSERT INTO users (id, uid, name, password_hash, salt, role, perms, verified, created_at, signup_ip)
       VALUES (?, ?, ?, ?, ?, 'superadmin', NULL, 1, ?, 'bootstrap')`,
    )
    .bind(randomHex(8), uid, 'yacc-admin', passwordHash, salt, nowIso())
    .run()
}

/** 取客户端 IP（Cloudflare 会带 cf-connecting-ip） */
function clientIp(request: Request): string {
  return (
    request.headers.get('cf-connecting-ip') ||
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    'unknown'
  )
}

const MAX_COMMENT_IMAGE_CHARS = 220_000

/** 评论最多一张图；只接受压缩后的 data URL。 */
function commentImageValue(raw: unknown): { image: string | null; error?: string } {
  if (raw === undefined || raw === null || raw === '') return { image: null }
  if (typeof raw !== 'string') return { image: null, error: '图片格式不对' }
  const image = raw.trim()
  if (!image) return { image: null }
  if (!/^data:image\/(png|jpeg|jpg|webp);base64,/i.test(image)) {
    return { image: null, error: '只支持 JPG、PNG 或 WebP 图片' }
  }
  if (image.length > MAX_COMMENT_IMAGE_CHARS) return { image: null, error: '这张图太大了，换一张' }
  return { image }
}

async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const text = await request.text()
    if (!text) return {}
    if (text.length > MAX_FILE) return null
    const parsed = JSON.parse(text)
    return typeof parsed === 'object' && parsed !== null
      ? (parsed as Record<string, unknown>)
      : null
  } catch {
    return null
  }
}

/* ---------------- 会话 ---------------- */

/** 每天第一次登录 +10 分，连续登录天数累加 */
async function touchCheckin(db: DB, userId: string): Promise<void> {
  const today = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10)
  const row = await db
    .prepare('SELECT last_checkin, streak FROM user_stats WHERE user_id = ?')
    .bind(userId)
    .first<{ last_checkin: string | null; streak: number }>()
  if (row?.last_checkin === today) return
  const yesterday = new Date(Date.now() + 8 * 3600_000 - 86400_000).toISOString().slice(0, 10)
  const streak = row?.last_checkin === yesterday ? Number(row.streak) + 1 : 1
  await db
    .prepare(
      `INSERT INTO user_stats (user_id, points, last_checkin, streak, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         points = points + ?,
         last_checkin = ?,
         streak = ?,
         updated_at = ?`,
    )
    .bind(userId, POINT_RULES.login, today, streak, nowIso(), POINT_RULES.login, today, streak, nowIso())
    .run()
}

/**
 * 设备标识：优先用客户端持久化的随机 ID；老客户端只有设备名时用 name: 前缀兜底。
 * 这样同一套逻辑可以同时照顾新老数据，也不会把「手机」和「平板」混成一个。
 */
function deviceKeyOf(device: string, deviceId: string): string {
  return deviceId || (device ? `name:${device}` : '')
}

const RECOVERY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

function newRecoveryCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8))
  const chars = Array.from(bytes).map((b) => RECOVERY_ALPHABET[b % RECOVERY_ALPHABET.length])
  return `YACC-${chars.slice(0, 4).join('')}-${chars.slice(4).join('')}`
}

function cleanRecoveryCode(value: unknown): string {
  return typeof value === 'string'
    ? value.trim().toUpperCase().replace(/\s+/g, '')
    : ''
}

async function createSession(
  db: DB,
  userId: string,
  device = '',
  deviceId = '',
): Promise<string> {
  // 同一台设备只保留最新会话；其他设备是否保留交给登录/授权流程判断
  if (deviceId) {
    await db
      .prepare('DELETE FROM sessions WHERE user_id = ? AND device_id = ?')
      .bind(userId, deviceId)
      .run()
  } else if (device) {
    await db
      .prepare(
        "DELETE FROM sessions WHERE user_id = ? AND IFNULL(device_id, '') = '' AND IFNULL(device, '') = ?",
      )
      .bind(userId, device)
      .run()
  } else {
    // 完全没有设备信息的老登录方式：保持单设备行为
    await db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(userId).run()
  }
  const token = randomHex(32)
  const tokenHash = await sha256Hex(token)
  const expires = new Date(Date.now() + SESSION_DAYS * 86400_000).toISOString()
  await db
    .prepare(
      'INSERT INTO sessions (token_hash, user_id, device, device_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)',
    )
    .bind(tokenHash, userId, device, deviceId, nowIso(), expires)
    .run()
  await touchCheckin(db, userId)
  return token
}

/** 当前请求来自哪台设备（用会话里的 device_id 还原设备标识） */
async function currentSessionDevice(
  db: DB,
  request: Request,
): Promise<{ key: string; name: string } | null> {
  const header = request.headers.get('authorization') ?? ''
  const raw = header.replace(/^Bearer\s+/i, '').trim()
  if (!raw) return null
  const row = await db
    .prepare('SELECT device_id, device FROM sessions WHERE token_hash = ?')
    .bind(await sha256Hex(raw))
    .first<{ device_id: string | null; device: string | null }>()
  if (!row) return null
  return {
    key: row.device_id || (row.device ? `name:${row.device}` : ''),
    name: row.device ?? '',
  }
}

/** 单机模式下，把其他设备全部下线，只保留指定设备 */
async function dropOtherSessions(db: DB, userId: string, keepKey: string): Promise<void> {
  if (!keepKey) {
    await db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(userId).run()
    return
  }
  await db
    .prepare(
      'DELETE FROM sessions WHERE user_id = ? AND (device_id IS NULL OR device_id <> ?)',
    )
    .bind(userId, keepKey)
    .run()
}

async function upsertAuthDevice(
  db: DB,
  userId: string,
  key: string,
  name: string,
  mode: 'primary' | 'concurrent' | 'exclusive',
): Promise<void> {
  if (!key) return
  await db
    .prepare(
      `INSERT INTO auth_devices (user_id, device_id, name, mode, created_at, last_seen_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, device_id) DO UPDATE SET
         name = excluded.name,
         mode = excluded.mode,
         last_seen_at = excluded.last_seen_at`,
    )
    .bind(userId, key, name, mode, nowIso(), nowIso())
    .run()
}

/** 给老账号补主设备：优先用它最早记住/登录过的设备 */
async function backfillPrimaryDevices(db: DB): Promise<void> {
  const users = await db
    .prepare('SELECT id FROM users WHERE primary_device_id IS NULL OR primary_device_id = \'\'')
    .all<{ id: string }>()
  for (const user of users) {
    const known = await db
      .prepare(
        `SELECT device_id, name, created_at FROM auth_devices
         WHERE user_id = ? AND device_id IS NOT NULL AND device_id <> ''
         ORDER BY created_at DESC LIMIT 1`,
      )
      .bind(user.id)
      .first<{ device_id: string; name: string | null; created_at: string }>()
    let key = known?.device_id ?? ''
    let name = known?.name ?? ''
    if (!key) {
      const session = await db
        .prepare(
          `SELECT device_id, device, created_at FROM sessions
           WHERE user_id = ? ORDER BY created_at DESC LIMIT 1`,
        )
        .bind(user.id)
        .first<{ device_id: string | null; device: string | null; created_at: string }>()
      if (session) {
        key = session.device_id || (session.device ? `name:${session.device}` : '')
        name = session.device ?? ''
      }
    }
    if (!key) continue
    await db.prepare('UPDATE users SET primary_device_id = ? WHERE id = ?').bind(key, user.id).run()
    await upsertAuthDevice(db, user.id, key, name, 'primary')
  }
}

async function currentUser(db: DB, request: Request): Promise<User | null> {
  const header = request.headers.get('authorization') ?? ''
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : ''
  if (!token) return null
  const tokenHash = await sha256Hex(token)
  const row = await db
    .prepare(
      `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.expires_at > ?`,
    )
    .bind(tokenHash, nowIso())
    .first<UserRow>()
  if (!row) return null
  // 冻结账号不能继续使用旧会话
  if (row.frozen_until && row.frozen_until > nowIso()) return null
  return toUser(row)
}

/** 后台管理账号：浏览、关注、点赞、回复等社交动作不产生任何提示 */
function isShadowAdmin(user: { name?: string | null } | null | undefined): boolean {
  return Boolean(user?.name && user.name.toLowerCase() === 'yacc-admin')
}

function restrictionActive(value: string | null | undefined): boolean {
  return Boolean(value && value > nowIso())
}

function restrictionLabel(value: string | null | undefined): string {
  if (!value) return ''
  if (value.startsWith('9999')) return '长期'
  return value.slice(0, 10)
}

const MENTION_RE =
  /(^|[^\w@])@([^\s@，。！？、,.!?：:；;（）()【】\[\]“”"'《》<>]{2,12})/g

/** 从一段文字里提取 @ 的昵称（去重，最多 20 个） */
function extractMentionNames(text: string): string[] {
  const names: string[] = []
  const seen = new Set<string>()
  MENTION_RE.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = MENTION_RE.exec(text)) && names.length < 20) {
    const name = match[2]
    if (!seen.has(name)) {
      seen.add(name)
      names.push(name)
    }
  }
  return names
}

/** 一次查询把一批文字里的 @ 昵称映射到用户 */
async function mentionProfiles(
  db: DB,
  texts: string[],
): Promise<Map<string, { name: string; uid: string }>> {
  const names = [...new Set(texts.flatMap(extractMentionNames))].slice(0, 50)
  if (names.length === 0) return new Map()
  const rows = await db
    .prepare(
      `SELECT name, uid FROM users WHERE name IN (${names.map(() => '?').join(',')})`,
    )
    .bind(...names)
    .all<{ name: string; uid: number | null }>()
  return new Map(rows.map((row) => [row.name, { name: row.name, uid: formatUid(row.uid) }]))
}

function mentionsOf(
  text: string,
  profiles: Map<string, { name: string; uid: string }>,
): Array<{ name: string; uid: string }> {
  return extractMentionNames(text)
    .map((name) => profiles.get(name))
    .filter((item): item is { name: string; uid: string } => Boolean(item))
}

/** 管理员直接修改作品时静默写入作者通知。 */
async function notifyAdminNovelEdit(
  db: DB,
  novelId: string,
  authorId: string,
  actorId: string,
  actorName: string,
  what: string,
): Promise<void> {
  if (authorId === actorId) return
  const novel = await db
    .prepare('SELECT title FROM novels WHERE id = ?')
    .bind(novelId)
    .first<{ title: string }>()
  if (!novel) return
  await db
    .prepare(
      `INSERT INTO notifications
         (id, user_id, type, target_type, target_id, actor_name, body, category, created_at)
       VALUES (?, ?, 'edit', 'novel', ?, ?, ?, 'system', ?)`,
    )
    .bind(
      randomHex(8),
      authorId,
      novelId,
      actorName,
      `管理员修改了你的作品《${novel.title}》的${what}`,
      nowIso(),
    )
    .run()
}

/** 给被 @ 的人发通知；同一条内容里重复 @ 只提醒一次 */
async function notifyMentions(
  db: DB,
  input: {
    text: string
    actorId: string
    actorName: string
    targetType: string
    targetId: string
  },
): Promise<void> {
  if (isShadowAdmin({ name: input.actorName })) return
  const names = extractMentionNames(input.text).slice(0, 5)
  if (names.length === 0) return
  const rows = await db
    .prepare(
      `SELECT id, name FROM users WHERE name IN (${names.map(() => '?').join(',')})`,
    )
    .bind(...names)
    .all<{ id: string; name: string }>()
  const excerpt = input.text.replace(/\s+/g, ' ').trim().slice(0, 100)
  for (const row of rows) {
    if (row.id === input.actorId) continue
    await db
      .prepare(
        `INSERT INTO notifications
           (id, user_id, type, target_type, target_id, actor_name, body, category, created_at)
         VALUES (?, ?, 'mention', ?, ?, ?, ?, 'social', ?)`,
      )
      .bind(
        randomHex(8),
        row.id,
        input.targetType,
        input.targetId,
        input.actorName,
        excerpt,
        nowIso(),
      )
      .run()
  }
}

/** 和我互相关注的人：我关注了对方，对方也关注了我 */
async function mutualFollowSet(db: DB, meId: string | null | undefined): Promise<Set<string>> {
  if (!meId) return new Set()
  const [outgoing, incoming] = await Promise.all([
    db
      .prepare('SELECT followee_id AS id FROM follows WHERE follower_id = ? AND hidden = 0')
      .bind(meId)
      .all<{ id: string }>(),
    db
      .prepare('SELECT follower_id AS id FROM follows WHERE followee_id = ? AND hidden = 0')
      .bind(meId)
      .all<{ id: string }>(),
  ])
  const followed = new Set(outgoing.map((row) => row.id))
  return new Set(incoming.map((row) => row.id).filter((id) => followed.has(id)))
}

/** 限制互动：发帖、评论、点赞、关注、书架互动都会被拦下 */
function interactionDenied(me: User): Response | null {
  if (!restrictionActive(me.interactionUntil)) return null
  return fail(`你的互动功能已被限制至 ${restrictionLabel(me.interactionUntil)}`, 403)
}

/** 暂停发布：可以继续写草稿，但不能提交发布 */
function publishDenied(me: User): Response | null {
  if (!restrictionActive(me.publishUntil)) return null
  return fail(`你的发布功能已被暂停至 ${restrictionLabel(me.publishUntil)}`, 403)
}

async function publishDeniedForUser(db: DB, userId: string): Promise<Response | null> {
  const row = await db
    .prepare('SELECT publish_until FROM users WHERE id = ?')
    .bind(userId)
    .first<{ publish_until: string | null }>()
  if (!restrictionActive(row?.publish_until)) return null
  return fail(`作者的发布功能已被暂停至 ${restrictionLabel(row?.publish_until)}`, 403)
}

/* ---------------- 设置 ---------------- */

async function getSetting(db: DB, key: string, fallback: string): Promise<string> {
  const row = await db
    .prepare('SELECT value FROM settings WHERE key = ?')
    .bind(key)
    .first<{ value: string }>()
  return row?.value ?? fallback
}

/* ---------------- 协议同意 ---------------- */

const AGREEMENT_KEYS = new Set<string>(LEGAL_DOCS.map((doc) => doc.key))

async function acceptedAgreementRows(
  db: DB,
  userId: string,
): Promise<Array<{ agreement: string; version: string; accepted_at: string }>> {
  return db
    .prepare(
      'SELECT agreement, version, accepted_at FROM agreement_acceptances WHERE user_id = ? AND version = ?',
    )
    .bind(userId, LEGAL_VERSION)
    .all<{ agreement: string; version: string; accepted_at: string }>()
}

async function agreementStatus(db: DB, userId: string) {
  const rows = await acceptedAgreementRows(db, userId)
  const accepted: Record<string, boolean> = {}
  const acceptedAt: Record<string, string> = {}
  for (const doc of LEGAL_DOCS) {
    accepted[doc.key] = false
  }
  for (const row of rows) {
    accepted[row.agreement] = true
    acceptedAt[row.agreement] = row.accepted_at
  }
  return { version: LEGAL_VERSION, accepted, acceptedAt }
}

async function missingBookAgreements(db: DB, userId: string): Promise<string[]> {
  const rows = await acceptedAgreementRows(db, userId)
  const accepted = new Set(rows.map((row) => row.agreement))
  return BOOKSHELF_REQUIRED_AGREEMENTS.filter((key) => !accepted.has(key))
}

async function recordAgreements(
  db: DB,
  userId: string,
  keys: string[],
  ip: string,
): Promise<void> {
  const at = nowIso()
  for (const key of keys) {
    if (!AGREEMENT_KEYS.has(key)) continue
    await db
      .prepare(
        `INSERT INTO agreement_acceptances (user_id, agreement, version, accepted_at, ip)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(user_id, agreement, version) DO NOTHING`,
      )
      .bind(userId, key, LEGAL_VERSION, at, ip)
      .run()
  }
}

function bookAgreementDenied(missing: string[]) {
  if (missing.length === 0) return null
  return json(
    {
      ok: false,
      error: '发布前需要阅读并同意《YACC 书架创作者协议》和《YACC 隐私政策》',
      code: 'need_agreement',
      agreements: missing,
      version: LEGAL_VERSION,
    },
    403,
  )
}

/* ---------------- 书架 ---------------- */

const NOVEL_TITLE_MAX = 40
const NOVEL_INTRO_MAX = 1000
const NOVEL_TAG_MAX = 12
const NOVEL_TAGS_MAX = 5
const CHAPTER_TITLE_MAX = 60
const CHAPTER_BODY_MAX = 200_000
const CHAPTER_COMMENT_MAX = 200

/** 中文字数按非空白字符算，英文单词不单独拆分，够用且稳定 */
function countWords(text: string): number {
  return text.replace(/\s+/g, '').length
}

/** 标签只保留非空、去重、限长的字符串，最多 5 个 */
function cleanTags(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const tags: string[] = []
  for (const item of value) {
    if (typeof item !== 'string') continue
    const tag = item.trim()
    if (!tag || tag.length > NOVEL_TAG_MAX) continue
    if (!tags.includes(tag)) tags.push(tag)
    if (tags.length >= NOVEL_TAGS_MAX) break
  }
  return tags
}

function parseTags(raw: string | null): string[] {
  if (!raw) return []
  try {
    const list = JSON.parse(raw)
    return Array.isArray(list)
      ? list.filter((x): x is string => typeof x === 'string').slice(0, NOVEL_TAGS_MAX)
      : []
  } catch {
    return []
  }
}

/** 书架作者与互动权限：密钥注册用户（学校认证、剧组认证都算）与管理员 */
async function isNovelReviewExempt(db: DB, userId: string): Promise<boolean> {
  const row = await db
    .prepare('SELECT novel_review_exempt FROM users WHERE id = ?')
    .bind(userId)
    .first<{ novel_review_exempt: number | null }>()
  return Number(row?.novel_review_exempt ?? 0) === 1
}

function canWriteBooks(me: User | null): boolean {
  if (!me) return false
  return me.verified || me.role === 'admin' || me.role === 'superadmin'
}

/** 阅读权限：作者/管理员随便看；公开作品所有人可看；verified 作品仅认证用户 */
function canReadNovel(
  me: User | null,
  novel: { author_id: string; status: string; visibility: string },
): boolean {
  if (me && (me.id === novel.author_id || me.role === 'admin' || me.role === 'superadmin')) {
    return true
  }
  if (novel.status !== 'published') return false
  if (novel.visibility === 'verified') return Boolean(me?.verified)
  return true
}

interface NovelRow {
  id: string
  author_id: string
  title: string
  intro: string
  cover_seed: string | null
  cover_key: string | null
  category: string
  views?: number
  tags: string
  visibility: string
  status: string
  review_note: string | null
  word_count: number
  upload_mode: string
  created_at: string
  updated_at: string
  published_at: string | null
  author?: string
  avatar?: string | null
  uid?: number | null
  likes?: number
  favorites?: number
  chapter_count?: number
  published_count?: number
}

function shapeNovel(row: NovelRow) {
  return {
    id: row.id,
    title: row.title,
    intro: row.intro,
    coverSeed: row.cover_seed ?? null,
    hasCover: Boolean(row.cover_key),
    coverVersion: row.cover_key ? row.updated_at : null,
    category: row.category || '其他',
    views: Number(row.views ?? 0),
    tags: parseTags(row.tags),
    visibility: row.visibility,
    status: row.status,
    reviewNote: row.review_note ?? null,
    wordCount: Number(row.word_count ?? 0),
    uploadMode: row.upload_mode,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    publishedAt: row.published_at ?? null,
    author: row.author ?? null,
    authorId: row.author_id,
    avatar: row.avatar ?? null,
    uid: formatUid(row.uid ?? null),
    likes: Number(row.likes ?? 0),
    favorites: Number(row.favorites ?? 0),
    chapterCount: Number(row.chapter_count ?? 0),
    publishedChapters: Number(row.published_count ?? 0),
  }
}

function shapeChapter(
  row: {
    id: string
    novel_id: string
    title: string
    sort: number
    word_count: number
    status: string
    review_note?: string | null
    created_at: string
    updated_at: string
  },
  withBody = false,
  body?: string | null,
) {
  return {
    id: row.id,
    novelId: row.novel_id,
    title: row.title,
    sort: Number(row.sort ?? 0),
    wordCount: Number(row.word_count ?? 0),
    status: row.status,
    reviewNote: row.review_note ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ...(withBody ? { content: body ?? '' } : {}),
  }
}

const NOVEL_CHAPTER_SELECT = `id, novel_id, title, sort, word_count, status, review_note,
  created_at, updated_at`

/* ---------------- 举报与处罚 ---------------- */

const REPORT_TARGETS = new Set([
  'novel',
  'chapter',
  'post',
  'comment',
  'chapter_comment',
  'user',
])

const PERMANENT_UNTIL = '9999-12-31T23:59:59.999Z'

type PenaltyKind = 'warning' | 'interaction' | 'publish' | 'freeze'

async function resolveReportTarget(
  db: DB,
  targetType: string,
  targetId: string,
): Promise<{ authorId: string; label: string } | null> {
  if (targetType === 'novel') {
    const row = await db
      .prepare('SELECT author_id, title FROM novels WHERE id = ?')
      .bind(targetId)
      .first<{ author_id: string; title: string }>()
    return row ? { authorId: row.author_id, label: `《${row.title}》` } : null
  }
  if (targetType === 'chapter') {
    const row = await db
      .prepare(
        `SELECT n.author_id, n.title AS novel_title, c.title
         FROM novel_chapters c JOIN novels n ON n.id = c.novel_id WHERE c.id = ?`,
      )
      .bind(targetId)
      .first<{ author_id: string; novel_title: string; title: string }>()
    return row ? { authorId: row.author_id, label: `《${row.novel_title}》· ${row.title}` } : null
  }
  if (targetType === 'post') {
    const row = await db
      .prepare('SELECT user_id, body FROM posts WHERE id = ?')
      .bind(targetId)
      .first<{ user_id: string; body: string }>()
    return row
      ? { authorId: row.user_id, label: `帖子：${row.body.replace(/\s+/g, ' ').slice(0, 50)}` }
      : null
  }
  if (targetType === 'comment') {
    const row = await db
      .prepare('SELECT user_id, body FROM comments WHERE id = ?')
      .bind(targetId)
      .first<{ user_id: string; body: string }>()
    return row
      ? { authorId: row.user_id, label: `评论：${row.body.replace(/\s+/g, ' ').slice(0, 50)}` }
      : null
  }
  if (targetType === 'chapter_comment') {
    const row = await db
      .prepare('SELECT user_id, body FROM chapter_comments WHERE id = ?')
      .bind(targetId)
      .first<{ user_id: string; body: string }>()
    return row
      ? { authorId: row.user_id, label: `章节评论：${row.body.replace(/\s+/g, ' ').slice(0, 50)}` }
      : null
  }
  if (targetType === 'user') {
    const row = await db
      .prepare('SELECT id, name FROM users WHERE id = ?')
      .bind(targetId)
      .first<{ id: string; name: string }>()
    return row ? { authorId: row.id, label: `用户：${row.name}` } : null
  }
  return null
}

function penaltyText(kind: PenaltyKind, until: string | null, note: string): string {
  const label = restrictionLabel(until)
  if (kind === 'warning') return `你收到一次警告：${note}`
  if (kind === 'interaction') return `你的互动功能已被限制至 ${label}：${note}`
  if (kind === 'publish') return `你的发布功能已被暂停至 ${label}：${note}`
  return `你的账号已被冻结至 ${label}：${note}`
}

async function applyPenalty(
  db: DB,
  input: {
    userId: string
    kind: PenaltyKind
    days: number
    note: string
    reason?: string
    reportId?: string
    actorId: string
  },
): Promise<Response | null> {
  const target = await db
    .prepare('SELECT id, role, name, frozen_until FROM users WHERE id = ?')
    .bind(input.userId)
    .first<{ id: string; role: string; name: string; frozen_until: string | null }>()
  if (!target) return fail('找不到这个账号', 404)

  const days = Math.max(0, Math.min(3650, Math.floor(input.days || 0)))
  const until =
    input.kind === 'warning' ? null : days <= 0 ? PERMANENT_UNTIL : new Date(Date.now() + days * 86400_000).toISOString()
  const at = nowIso()

  if (input.kind === 'warning') {
    await db
      .prepare('UPDATE users SET warnings = warnings + 1, last_warning_at = ? WHERE id = ?')
      .bind(at, target.id)
      .run()
  } else if (input.kind === 'interaction') {
    await db.prepare('UPDATE users SET interaction_until = ? WHERE id = ?').bind(until, target.id).run()
  } else if (input.kind === 'publish') {
    await db.prepare('UPDATE users SET publish_until = ? WHERE id = ?').bind(until, target.id).run()
  } else {
    await db.prepare('UPDATE users SET frozen_until = ? WHERE id = ?').bind(until, target.id).run()
    await db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(target.id).run()
  }

  await db
    .prepare(
      `INSERT INTO user_penalties
         (id, user_id, kind, reason, note, report_id, starts_at, ends_at, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      randomHex(8),
      target.id,
      input.kind,
      input.reason?.slice(0, 120) ?? '',
      input.note.slice(0, 500),
      input.reportId ?? null,
      at,
      until,
      input.actorId,
      at,
    )
    .run()

  await db
    .prepare(
      `INSERT INTO notifications (id, user_id, type, actor_name, body, category, created_at)
       VALUES (?, ?, 'penalty', '系统', ?, 'system', ?)`,
    )
    .bind(randomHex(8), target.id, penaltyText(input.kind, until, input.note), at)
    .run()

  return null
}

/* ---------------- 主路由 ---------------- */

const TARGET_TYPES = new Set(['episode', 'extra', 'post'])

export async function handleApi(request: Request, env: Env): Promise<Response> {
  const origin = request.headers.get('origin')

  if (request.method.toUpperCase() === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders(origin) })
  }

  const res = await handleApiInner(request, env)
  const extra = corsHeaders(origin)
  if (Object.keys(extra).length === 0) return res
  const headers = new Headers(res.headers)
  for (const [k, v] of Object.entries(extra)) headers.set(k, v)
  return new Response(res.body, { status: res.status, headers })
}

async function handleApiInner(request: Request, env: Env): Promise<Response> {
  const db = env.db
  await ensureSchema(db, env.disableBootstrapSuper !== '1')

  const url = new URL(request.url)
  const path = url.pathname.replace(/^\/api/, '') || '/'
  const method = request.method.toUpperCase()

  try {
    /* ---------- 健康检查 ---------- */

    if (path === '/health' && method === 'GET') {
      return ok({ service: 'yacc', version: 1, time: nowIso() })
    }

    /* ---------- 公开：内容 ---------- */

    if (path === '/content' && method === 'GET') {
      const row = await db
        .prepare('SELECT content, published_at FROM documents ORDER BY version DESC LIMIT 1')
        .first<{ content: string; published_at: string }>()
      if (!row) return fail('还没有发布过内容', 404)
      return new Response(row.content, {
        status: 200,
        headers: {
          'content-type': 'application/json; charset=utf-8',
          'x-published-at': row.published_at,
        },
      })
    }

    /* ---------- 公开：设置 ---------- */

    if (path === '/settings' && method === 'GET') {
      return ok({
        moderation: await getSetting(db, 'comment_moderation', 'on'),
        novelModeration: await getSetting(db, 'novel_moderation', 'on'),
        novelReviewMode: await getSetting(db, 'novel_review_mode', 'book'),
      })
    }

    const userContent = /^\/users\/(\d{1,6})\/content$/.exec(path)
    if (userContent && method === 'GET') {
      const raw = Number(userContent[1])
      const target = await db
        .prepare('SELECT id FROM users WHERE uid = ?')
        .bind(raw)
        .first<{ id: string }>()
      if (!target) return fail('找不到这个账号', 404)

      const posts = await db
        .prepare(
          `SELECT p.id, p.body, p.created_at, p.pinned,
                  (SELECT COUNT(*) FROM post_likes l WHERE l.post_id = p.id) AS likes,
                  (SELECT COUNT(*) FROM comments c WHERE c.target_type = 'post' AND c.target_id = p.id AND c.status = 'published') AS comments,
                  (SELECT i.id FROM post_images i WHERE i.post_id = p.id ORDER BY i.created_at LIMIT 1) AS image_id
           FROM posts p
           WHERE p.user_id = ? AND (p.status IS NULL OR p.status = 'published')
           ORDER BY p.created_at DESC LIMIT 50`,
        )
        .bind(target.id)
        .all<{
          id: string
          body: string
          created_at: string
          pinned: number
          likes: number
          comments: number
          image_id: string | null
        }>()

      const comments = await db
        .prepare(
          `SELECT c.id, c.body, c.created_at, c.target_type, c.target_id
           FROM comments c
           WHERE c.user_id = ? AND (c.status IS NULL OR c.status = 'published')
           ORDER BY c.created_at DESC LIMIT 50`,
        )
        .bind(target.id)
        .all<{
          id: string
          body: string
          created_at: string
          target_type: string
          target_id: string
        }>()

      return ok({
        posts: posts.map((p) => ({
          id: p.id,
          body: p.body,
          createdAt: p.created_at,
          pinned: p.pinned === 1,
          likes: Number(p.likes ?? 0),
          commentCount: Number(p.comments ?? 0),
          imageId: p.image_id ?? null,
        })),
        comments: comments.map((c) => ({
          id: c.id,
          body: c.body,
          createdAt: c.created_at,
          targetType: c.target_type,
          targetId: c.target_id,
        })),
      })
    }

    /* ---------- 公开：成员页与账号的对应关系 ---------- */

    if (path === '/members/links' && method === 'GET') {
      const rows = await db
        .prepare(
          `SELECT member_id, uid, name, avatar FROM users
           WHERE member_id IS NOT NULL ORDER BY uid ASC`,
        )
        .all<{ member_id: string; uid: number | null; name: string; avatar: string | null }>()
      return ok({
        links: rows.map((r) => ({
          memberId: r.member_id,
          uid: formatUid(r.uid),
          name: r.name,
          avatar: r.avatar ?? null,
        })),
      })
    }

    if (path === '/sponsors' && method === 'GET') {
      const rows = await db
        .prepare(
          `SELECT uid, name, avatar, sponsor_until, sponsor_since FROM users
           WHERE sponsor_until IS NOT NULL AND sponsor_until > ?
           ORDER BY sponsor_until DESC LIMIT 100`,
        )
        .bind(nowIso())
        .all<{
          uid: number | null
          name: string
          avatar: string | null
          sponsor_until: string
          sponsor_since: string | null
        }>()
      return ok({
        sponsors: rows.map((r) => ({
          uid: formatUid(r.uid),
          name: r.name,
          avatar: r.avatar ?? null,
          until: r.sponsor_until,
          // 老数据没有建立时间时，按当前年份兜底（便于显示跨年区间）
          since: r.sponsor_since ?? nowIso(),
        })),
      })
    }

    const followList = /^\/users\/(\d{1,6})\/(following|followers)$/.exec(path)
    if (followList && method === 'GET') {
      const raw = Number(followList[1])
      const kind = followList[2]
      const target = await db
        .prepare('SELECT id, privacy FROM users WHERE uid = ?')
        .bind(raw)
        .first<{ id: string; privacy: string | null }>()
      if (!target) return fail('找不到这个账号', 404)
      const privacy = parsePrivacy(target.privacy)
      if (kind === 'following' && !privacy.showFollowing) {
        return ok({ list: [], hidden: true })
      }
      if (kind === 'followers' && !privacy.showFollowers) {
        return ok({ list: [], hidden: true })
      }
      const viewer = await currentUser(db, request)
      const rows =
        kind === 'following'
          ? await db
              .prepare(
                `SELECT u.id AS user_id, u.uid, u.name, u.avatar, u.avatar_frame, f.created_at
                 FROM follows f JOIN users u ON u.id = f.followee_id
                 WHERE f.follower_id = ? AND f.hidden = 0 ORDER BY f.created_at DESC LIMIT 200`,
              )
              .bind(target.id)
              .all<{
                user_id: string
                uid: number | null
                name: string
                avatar: string | null
                avatar_frame: string | null
                created_at: string
              }>()
          : await db
              .prepare(
                `SELECT u.id AS user_id, u.uid, u.name, u.avatar, u.avatar_frame, f.created_at
                 FROM follows f JOIN users u ON u.id = f.follower_id
                 WHERE f.followee_id = ? AND f.hidden = 0 ORDER BY f.created_at DESC LIMIT 200`,
              )
              .bind(target.id)
              .all<{
                user_id: string
                uid: number | null
                name: string
                avatar: string | null
                avatar_frame: string | null
                created_at: string
              }>()
      const mutualSet = viewer ? await mutualFollowSet(db, viewer.id) : new Set<string>()
      return ok({
        hidden: false,
        list: rows.map((r) => ({
          uid: formatUid(r.uid),
          name: r.name,
          avatar: r.avatar ?? null,
          avatarFrame: r.avatar_frame ?? null,
          mutual: mutualSet.has(r.user_id),
          since: r.created_at,
        })),
      })
    }

    /* ---------- 公开：用户主页 ---------- */

    const userPage = /^\/users\/(\d{1,6})$/.exec(path)
    if (userPage && method === 'GET') {
      const raw = Number(userPage[1])
      const row = await db
        .prepare('SELECT * FROM users WHERE uid = ?')
        .bind(raw)
        .first<UserRow>()
      if (!row) return fail('找不到这个账号', 404)
      const summary = describeUid(row.uid)

      // 计数和当前登录态互不依赖，一起查
      const [counts, viewer] = await Promise.all([
        db
          .prepare(
            `SELECT
               (SELECT COUNT(*) FROM comments WHERE user_id = ?1 AND (status IS NULL OR status = 'published')) AS comments,
               (SELECT COUNT(*) FROM follows WHERE followee_id = ?1 AND hidden = 0) AS followers,
               (SELECT COUNT(*) FROM follows WHERE follower_id = ?1 AND hidden = 0) AS following,
               (SELECT COUNT(*) FROM posts WHERE user_id = ?1 AND (status IS NULL OR status = 'published')) AS posts,
               (SELECT COUNT(*) FROM post_likes l JOIN posts p ON p.id = l.post_id WHERE p.user_id = ?1)
                 + (SELECT COUNT(*) FROM reactions r JOIN comments c ON c.id = r.target_id
                      WHERE r.target_type = 'comment' AND c.user_id = ?1) AS likes`,
          )
          .bind(row.id)
          .first<{
            comments: number
            followers: number
            following: number
            posts: number
            likes: number
          }>(),
        currentUser(db, request),
      ])
      const commentCount = { n: Number(counts?.comments ?? 0) }
      const followerCount = { n: Number(counts?.followers ?? 0) }
      const followingCount = { n: Number(counts?.following ?? 0) }
      const postCount = { n: Number(counts?.posts ?? 0) }
      const likeCount = { n: Number(counts?.likes ?? 0) }
      // 总管理员不算访客：不记录足迹，也不影响别人的人气
      const viewerIsSuper = viewer?.role === 'superadmin' || viewer?.name === 'yacc-admin'
      if (viewer && viewer.id !== row.id && !viewerIsSuper) {
        const last = await db
          .prepare(
            'SELECT created_at FROM profile_visits WHERE host_id = ? AND visitor_id = ? ORDER BY created_at DESC LIMIT 1',
          )
          .bind(row.id, viewer.id)
          .first<{ created_at: string }>()
        const oneHour = 3600_000
        if (!last || Date.now() - new Date(last.created_at).getTime() > oneHour) {
          await db
            .prepare('INSERT INTO profile_visits (id, host_id, visitor_id, created_at) VALUES (?, ?, ?, ?)')
            .bind(randomHex(8), row.id, viewer.id, nowIso())
            .run()
          await db
            .prepare(
              `INSERT INTO user_stats (user_id, visits, updated_at) VALUES (?, 1, ?)
               ON CONFLICT(user_id) DO UPDATE SET visits = visits + 1, updated_at = ?`,
            )
            .bind(row.id, nowIso(), nowIso())
            .run()
        }
      }
      const isOwner = viewer?.id === row.id
      const [stats, visitors, isFollowingRow, followsMeRow] = await Promise.all([
        getStats(db, row.id),
        isOwner
          ? db
              .prepare(
                `SELECT v.created_at, u.uid, u.name, u.avatar
                 FROM profile_visits v JOIN users u ON u.id = v.visitor_id
                 WHERE v.host_id = ?
                 GROUP BY v.visitor_id
                 ORDER BY MAX(v.created_at) DESC
                 LIMIT 12`,
              )
              .bind(row.id)
              .all<{ created_at: string; uid: number | null; name: string; avatar: string | null }>()
          : Promise.resolve([]),
        viewer && viewer.id !== row.id
          ? db
              .prepare('SELECT 1 AS x FROM follows WHERE follower_id = ? AND followee_id = ?')
              .bind(viewer.id, row.id)
              .first<{ x: number }>()
          : Promise.resolve(null),
        viewer
          ? db
              .prepare('SELECT 1 AS x FROM follows WHERE follower_id = ? AND followee_id = ? AND hidden = 0')
              .bind(row.id, viewer.id)
              .first<{ x: number }>()
          : Promise.resolve(null),
      ])
      const isFollowing = Boolean(isFollowingRow)
      const followsMe = Boolean(followsMeRow)
      return ok({
        user: {
          uid: formatUid(row.uid),
          rawUid: row.uid,
          name: row.name,
          avatar: row.avatar ?? null,
          role: toUser(row).role,
          verified: row.verified === 1,
          memberSince: row.created_at,
          memberId: row.member_id ?? null,
          label: (() => {
            const IDENTITY = ['管理员', '剧组成员', '认证成员']
            const shown = parseShown(row.shown_titles, row.titles, row.title, row.title_expires as string | null).filter(
              (t) => !IDENTITY.includes(t),
            )
            return shown.length ? shown.join(' · ') : summary.label
          })(),
          titles: parseTitles(row.titles, row.title).filter((t) => {
      try {
        const exp = row.title_expires ? (JSON.parse(row.title_expires) as Record<string, string>) : {}
        return !exp[t] || exp[t] > nowIso()
      } catch {
        return true
      }
    }),
          shownTitles: parseShown(row.shown_titles, row.titles, row.title, row.title_expires as string | null),
          badgeStyle: row.badge_style ?? null,
          titleStyles: parseTitleStyles(row.title_styles),
    privacy: parsePrivacy(row.privacy),
    titleExpires: (() => {
      try {
        return JSON.parse(row.title_expires ?? '{}') as Record<string, string>
      } catch {
        return {}
      }
    })(),
    plateExpires: (() => {
      try {
        return JSON.parse(row.plate_expires ?? '{}') as Record<string, string>
      } catch {
        return {}
      }
    })(),
    plates: (() => {
      let exp: Record<string, string> = {}
      try {
        exp = row.plate_expires ? (JSON.parse(row.plate_expires) as Record<string, string>) : {}
      } catch {
        exp = {}
      }
      return parsePlates(row.plates).filter((pl) => !exp[pl] || exp[pl] > nowIso())
    })(),
    avatarFrameUntil: row.avatar_frame_until ?? null,
    avatarFrameExpired: Boolean(
      row.avatar_frame_until && row.avatar_frame_until < nowIso(),
    ),
          commentCount: Number(commentCount?.n ?? 0),
          followers: Number(followerCount?.n ?? 0),
          followingCount: Number(followingCount?.n ?? 0),
          likes: Number(likeCount?.n ?? 0),
          isFollowing,
          followsMe,
          isMe: viewer?.id === row.id,
          userId: row.id,
          signature: row.signature ?? null,
    hideBadge: Number(row.hide_badge ?? 0) === 1,
    avatarFrame: row.avatar_frame ?? null,
    sponsorUntil: row.sponsor_until ?? null,
    profileStyle: row.profile_style ?? null,
    skinVip: Number(row.skin_vip ?? 0) === 1,
    skinSvip: Number(row.skin_svip ?? 0) === 1,
    skinVipUntil: row.skin_vip_until ?? null,
    skinSvipUntil: row.skin_svip_until ?? null,
          level: stats.level,
          points: stats.points,
          popularity: stats.visits + Number(followerCount?.n ?? 0) * 3 + stats.gifts * 10,
          visitors: visitors.map((v) => ({
            uid: formatUid(v.uid),
            name: v.name,
            avatar: v.avatar ?? null,
            at: v.created_at,
          })),
          postCount: Number(postCount?.n ?? 0),
        },
      })
    }

    /* ---------- 注册登录 ---------- */

    if (path === '/auth/register' && method === 'POST') {
      const body = await readJson(request)
      if (!body) return fail('请求格式不对')
      const name = cleanName(body.name)
      const password = cleanPassword(body.password)
      const key = typeof body.key === 'string' ? body.key.trim().toUpperCase() : ''
      const device = typeof body.device === 'string' ? body.device.slice(0, 40) : ''
      const deviceId = typeof body.deviceId === 'string' ? body.deviceId.slice(0, 40) : ''
      const primaryKey = deviceKeyOf(device, deviceId)
      if (!name) return fail('昵称需要 2–12 个字符')
      if (!password) return fail('密码至少 6 位')

      interface KeyRow {
        code: string
        kind: string
        spec: string | null
        used_by: string | null
        expires_at: string | null
      }

      let spec: IdSpec = { kind: 'guest' }
      let verified = 0
      let keyRow: KeyRow | null = null
      let isAdminSignup = false
      let adminPerms: AdminPerm[] = []

      if (key) {
        keyRow = await db
          .prepare('SELECT * FROM activation_keys WHERE code = ?')
          .bind(key)
          .first<KeyRow>()
        if (!keyRow) return fail('这个密钥无效', 401)
        if (keyRow.used_by) return fail('这个密钥已经被用过了', 409)
        if (keyRow.expires_at && keyRow.expires_at < nowIso()) {
          return fail('这个密钥已经过期', 410)
        }

        let parsed: unknown = null
        try {
          parsed = keyRow.spec ? JSON.parse(keyRow.spec) : null
        } catch {
          parsed = null
        }
        const adminSpec = parsed as { kind?: string; perms?: string[] } | null
        if (adminSpec?.kind === 'admin') {
          const perms = (adminSpec.perms ?? []).filter((p): p is AdminPerm =>
            ALL_PERMS.includes(p as AdminPerm),
          )
          adminPerms = perms.length ? perms : ['content:publish']
          spec = { kind: 'guest' }
          verified = 1
          isAdminSignup = true
        } else {
          spec =
            normaliseSpec(parsed) ??
            normaliseSpec({ kind: keyRow.kind === 'member' ? 'crew' : 'member', grade: 0, klass: 0 }) ??
            { kind: 'member', grade: 0, klass: 0 }
          verified = 1
        }
      } else {
        // 普通访客：不用密钥，但同一台设备一天最多 3 个账号
        const ip = clientIp(request)
        if (ip !== 'unknown') {
          const since = new Date(Date.now() - 86400_000).toISOString()
          const row = await db
            .prepare('SELECT COUNT(*) AS n FROM users WHERE signup_ip = ? AND created_at > ?')
            .bind(ip, since)
            .first<{ n: number }>()
          if (Number(row?.n ?? 0) >= 3) {
            return fail('这台设备今天注册的账号太多了，明天再来或找负责人要认证密钥', 429)
          }
        }
        // 同一设备最多保留一个无密钥账号；认证密钥注册不受影响
        if (primaryKey) {
          const deviceCount = await db
            .prepare(
              'SELECT COUNT(*) AS n FROM users WHERE signup_keyless = 1 AND primary_device_id = ?',
            )
            .bind(primaryKey)
            .first<{ n: number }>()
          if (Number(deviceCount?.n ?? 0) >= 1) {
            return fail(
              '这台设备已经创建过无密钥账号了。需要新的账号，请找负责人领取认证密钥，或换一台设备。',
              429,
            )
          }
        }
      }

      const exists = await db
        .prepare('SELECT id FROM users WHERE name = ?')
        .bind(name)
        .first<{ id: string }>()
      if (exists) return fail('这个昵称已经有人用了', 409)

      const salt = randomHex(16)
      const passwordHash = await hashPassword(password, salt)
      const uid = await allocateUid(db, spec)
      const role = isAdminSignup ? 'admin' : 'visitor'
      const user: User = {
        id: randomHex(8),
        uid,
        name,
        avatar: null,
        titles: [],
        shownTitles: [],
        badgeStyle: null,
        signature: null,
        hideBadge: false,
        avatarFrame: null,
        avatarFrameUntil: null,
        avatarFrameExpired: false,
        titleExpires: {},
        plateExpires: {},
        privacy: { ...DEFAULT_PRIVACY },
        sponsorUntil: null,
        profileStyle: null,
        skinVip: false,
        skinSvip: false,
        skinVipUntil: null,
        skinSvipUntil: null,
        titleStyles: {},
        plates: [],
        role,
        verified: verified === 1,
        perms: isAdminSignup ? adminPerms : [],
        warnings: 0,
        interactionUntil: null,
        publishUntil: null,
        frozenUntil: null,
      }

      await db
        .prepare(
          'INSERT INTO users (id, uid, name, password_hash, salt, role, perms, verified, signup_keyless, created_at, signup_ip, member_id, primary_device_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        )
        .bind(
          user.id,
          uid,
          name,
          passwordHash,
          salt,
          role,
          isAdminSignup ? JSON.stringify(adminPerms) : null,
          verified,
          key ? 0 : 1,
          nowIso(),
          clientIp(request),
          spec.kind === 'crew' && spec.memberId ? spec.memberId : null,
          primaryKey || null,
        )
        .run()

      // 注册的这台设备就是主设备，之后它登录不再需要别人批准
      if (primaryKey) await upsertAuthDevice(db, user.id, primaryKey, device, 'primary')
      // 注册页已提示用户协议；隐私政策在书架发布前会单独确认
      await recordAgreements(db, user.id, ['terms'], clientIp(request))

      if (keyRow) {
        await db
          .prepare('UPDATE activation_keys SET used_by = ?, used_at = ? WHERE code = ?')
          .bind(user.id, nowIso(), keyRow.code)
          .run()

        // 身份称号：注册时默认带上，之后可自行选择展示或不展示
        const identity =
          role === 'admin'
            ? '管理员'
            : String(formatUid(uid)).startsWith('1')
              ? '剧组成员'
              : String(formatUid(uid)).startsWith('2')
                ? '认证成员'
                : null
        if (identity) {
          const plate = IDENTITY_PLATES[identity] ?? null
          await db
            .prepare('UPDATE users SET titles = ?, shown_titles = ?, plates = ? WHERE id = ?')
            .bind(
              JSON.stringify([identity]),
              JSON.stringify([identity]),
              JSON.stringify(plate ? [plate] : []),
              user.id,
            )
            .run()
        }
      }

      const token = await createSession(db, user.id, device, primaryKey)
      return ok({ token, user })
    }

    if (path === '/auth/login' && method === 'POST') {
      const body = await readJson(request)
      if (!body) return fail('请求格式不对')
      const name = typeof body.name === 'string' ? body.name.trim() : ''
      const password = typeof body.password === 'string' ? body.password : ''
      const row = await db
        .prepare('SELECT * FROM users WHERE name = ?')
        .bind(name)
        .first<UserRow>()
      if (!row) return fail('没有这个账号', 401)
      const passed = await verifyPassword(password, row.salt, row.password_hash)
      if (!passed) return fail('密码不对，再试一次', 401)
      if (restrictionActive(row.frozen_until)) {
        return fail(`这个账号已被冻结至 ${restrictionLabel(row.frozen_until)}，如有疑问请联系管理员`, 403)
      }

      const device = typeof body.device === 'string' ? body.device.slice(0, 40) : ''
      const deviceId = typeof body.deviceId === 'string' ? body.deviceId.slice(0, 40) : ''
      const deviceKey = deviceKeyOf(device, deviceId)

      // 老客户端完全没有设备信息时，保持原来的单设备行为
      if (!deviceKey) {
        const token = await createSession(db, row.id, device, '')
        return ok({ token, user: toUser(row) })
      }

      // 第一次登录/老账号迁移：把这台设备定为主设备
      let primaryKey = row.primary_device_id ?? ''
      if (!primaryKey) {
        const known = await db
          .prepare(
            `SELECT device_id FROM auth_devices
             WHERE user_id = ? AND device_id IS NOT NULL AND device_id <> ''
             ORDER BY created_at DESC LIMIT 1`,
          )
          .bind(row.id)
          .first<{ device_id: string }>()
        primaryKey = known?.device_id || deviceKey
        await db
          .prepare('UPDATE users SET primary_device_id = ? WHERE id = ?')
          .bind(primaryKey, row.id)
          .run()
        await upsertAuthDevice(
          db,
          row.id,
          primaryKey,
          primaryKey === deviceKey ? device : '',
          'primary',
        )
      }

      // 主设备：永远直接放行，不需要任何人批准
      if (deviceKey === primaryKey) {
        await upsertAuthDevice(db, row.id, deviceKey, device, 'primary')
        const token = await createSession(db, row.id, device, deviceKey)
        return ok({ token, user: toUser(row) })
      }

      // 被批准并记住过的设备：直接放行；单机设备登录时把其他设备挤掉
      const trusted = await db
        .prepare('SELECT mode FROM auth_devices WHERE user_id = ? AND device_id = ?')
        .bind(row.id, deviceKey)
        .first<{ mode: string }>()
      if (trusted) {
        if (trusted.mode === 'exclusive') {
          await dropOtherSessions(db, row.id, deviceKey)
          await upsertAuthDevice(db, row.id, deviceKey, device, 'exclusive')
        } else {
          await upsertAuthDevice(
            db,
            row.id,
            deviceKey,
            device,
            trusted.mode === 'primary' ? 'primary' : 'concurrent',
          )
        }
        const token = await createSession(db, row.id, device, deviceKey)
        return ok({ token, user: toUser(row) })
      }

      // 没有在线设备时，没人能批准；直接信任这台设备，避免账号被锁死
      const sessions = await db
        .prepare('SELECT device_id, device FROM sessions WHERE user_id = ? AND expires_at > ?')
        .bind(row.id, nowIso())
        .all<{ device_id: string | null; device: string | null }>()
      const others = sessions.filter((r) => {
        const key = r.device_id || (r.device ? `name:${r.device}` : '')
        return key !== deviceKey
      })
      if (others.length === 0) {
        await upsertAuthDevice(db, row.id, deviceKey, device, 'concurrent')
        const token = await createSession(db, row.id, device, deviceKey)
        return ok({ token, user: toUser(row) })
      }

      // 有别的设备在线：发一条等待授权的申请
      const existing = await db
        .prepare(
          "SELECT id, created_at FROM login_requests WHERE user_id = ? AND status = 'pending' AND device_id = ? ORDER BY created_at DESC LIMIT 1",
        )
        .bind(row.id, deviceKey)
        .first<{ id: string; created_at: string }>()
      let requestId = ''
      if (existing && Date.now() - new Date(existing.created_at).getTime() <= 300_000) {
        requestId = existing.id
      } else {
        if (existing) {
          await db
            .prepare("UPDATE login_requests SET status = 'expired' WHERE id = ?")
            .bind(existing.id)
            .run()
        }
        requestId = randomHex(8)
        await db
          .prepare(
            'INSERT INTO login_requests (id, user_id, device, device_id, status, created_at) VALUES (?, ?, ?, ?, ?, ?)',
          )
          .bind(requestId, row.id, device, deviceKey, 'pending', nowIso())
          .run()
      }

      return json(
        {
          ok: false,
          error: '这台设备还没有获得登录授权',
          code: 'need_authorize',
          requestId,
          user: toUser(row),
        },
        409,
      )
    }

    /* ---------- 授权登录 ---------- */

    const who = await currentUser(db, request)


    if (path === '/auth/request-status' && method === 'GET') {
      const id = url.searchParams.get('id') ?? ''
      const req = await db
        .prepare('SELECT * FROM login_requests WHERE id = ?')
        .bind(id)
        .first<{ id: string; status: string; token: string | null; created_at: string }>()
      if (!req) return fail('申请不在了', 404)

      // 超过 5 分钟自动作废
      if (req.status === 'pending' && Date.now() - new Date(req.created_at).getTime() > 300_000) {
        await db
          .prepare("UPDATE login_requests SET status = 'expired' WHERE id = ?")
          .bind(id)
          .run()
        return ok({ status: 'expired' })
      }
      return ok({ status: req.status, token: req.token ?? null })
    }

    if (path === '/auth/requests' && method === 'GET') {
      if (!who) return fail('未登录', 401)
      const rows = await db
        .prepare(
          "SELECT id, device, created_at FROM login_requests WHERE user_id = ? AND status = 'pending' AND created_at > ? ORDER BY created_at DESC LIMIT 10",
        )
        .bind(who.id, new Date(Date.now() - 300_000).toISOString())
        .all<{ id: string; device: string | null; created_at: string }>()
      return ok({
        requests: rows.map((r) => ({
          id: r.id,
          device: r.device ?? '',
          createdAt: r.created_at,
        })),
      })
    }

    const decideRequest = /^\/auth\/requests\/([a-z0-9]+)$/.exec(path)
    if (decideRequest && method === 'POST') {
      if (!who) return fail('未登录', 401)
      const body = await readJson(request)
      if (!body) return fail('请求格式不对')
      const action = String(body.action ?? '')
      const req = await db
        .prepare('SELECT * FROM login_requests WHERE id = ? AND user_id = ?')
        .bind(decideRequest[1], who.id)
        .first<{
        id: string
        user_id: string
        device: string | null
        device_id: string | null
        status: string
      }>()
      if (!req) return fail('找不到这条申请', 404)
      if (req.status !== 'pending') return fail('这条申请已经处理过了', 409)

      if (action === 'deny') {
        await db
          .prepare("UPDATE login_requests SET status = 'denied' WHERE id = ?")
          .bind(req.id)
          .run()
        return ok()
      }
      if (action !== 'approve') return fail('参数不对')

      // 两种授权：同时登录保留所有设备；单机登录只留新设备
      const mode = body.mode === 'exclusive' ? 'exclusive' : 'concurrent'
      const deviceKey = req.device_id || (req.device ? `name:${req.device}` : '')
      if (mode === 'exclusive') {
        await dropOtherSessions(db, who.id, deviceKey)
      }
      // 记住这台设备，以后同一设备登录不再需要授权
      await upsertAuthDevice(db, who.id, deviceKey, req.device ?? '', mode)

      const token = await createSession(db, who.id, req.device ?? '', deviceKey)
      await db
        .prepare("UPDATE login_requests SET status = 'approved', token = ? WHERE id = ?")
        .bind(token, req.id)
        .run()
      return ok({ mode })
    }

    /* ---------- 已登录设备 ---------- */

    if (path === '/auth/sessions' && method === 'GET') {
      const who = await currentUser(db, request)
      if (!who) return fail('未登录', 401)

      const [rows, devices, primaryRow, mine] = await Promise.all([
        db
          .prepare(
            'SELECT device, device_id, created_at, expires_at FROM sessions WHERE user_id = ? AND expires_at > ? ORDER BY created_at DESC',
          )
          .bind(who.id, nowIso())
          .all<{
            device: string | null
            device_id: string | null
            created_at: string
            expires_at: string
          }>(),
        db
          .prepare('SELECT device_id, name, mode, created_at, last_seen_at FROM auth_devices WHERE user_id = ?')
          .bind(who.id)
          .all<{
            device_id: string
            name: string | null
            mode: string
            created_at: string
            last_seen_at: string | null
          }>(),
        db
          .prepare('SELECT primary_device_id FROM users WHERE id = ?')
          .bind(who.id)
          .first<{ primary_device_id: string | null }>(),
        currentSessionDevice(db, request),
      ])

      const primaryKey = primaryRow?.primary_device_id ?? ''
      const currentKey = mine?.key ?? ''
      const byKey = new Map<
        string,
        {
          key: string
          name: string
          mode: string
          createdAt: string
          lastSeenAt: string | null
          online: boolean
        }
      >()

      for (const device of devices) {
        byKey.set(device.device_id, {
          key: device.device_id,
          name: device.name ?? '',
          mode: device.mode,
          createdAt: device.created_at,
          lastSeenAt: device.last_seen_at,
          online: false,
        })
      }

      for (const r of rows) {
        const key = r.device_id || (r.device ? `name:${r.device}` : 'unknown')
        const prev = byKey.get(key)
        byKey.set(key, {
          key,
          name: r.device || prev?.name || '未知设备',
          mode: key === primaryKey ? 'primary' : (prev?.mode ?? 'concurrent'),
          createdAt: prev?.createdAt ?? r.created_at,
          lastSeenAt: r.created_at,
          online: true,
        })
      }

      if (primaryKey && !byKey.has(primaryKey)) {
        byKey.set(primaryKey, {
          key: primaryKey,
          name: mine?.key === primaryKey ? mine.name : '主设备',
          mode: 'primary',
          createdAt: nowIso(),
          lastSeenAt: null,
          online: false,
        })
      }

      const list = Array.from(byKey.values())
        .map((item) => ({
          ...item,
          current: item.key === currentKey,
          primary: item.key === primaryKey,
          trusted: item.key === primaryKey || devices.some((d) => d.device_id === item.key),
        }))
        .sort((a, b) => {
          if (a.primary !== b.primary) return a.primary ? -1 : 1
          if (a.current !== b.current) return a.current ? -1 : 1
          if (a.online !== b.online) return a.online ? -1 : 1
          return b.createdAt.localeCompare(a.createdAt)
        })

      return ok({
        sessions: list,
        mePrimary: Boolean(currentKey && currentKey === primaryKey),
        meKey: currentKey,
      })
    }

    if (path === '/auth/primary-device' && method === 'POST') {
      const who = await currentUser(db, request)
      if (!who) return fail('未登录', 401)
      const current = await currentSessionDevice(db, request)
      const primaryRow = await db
        .prepare('SELECT primary_device_id FROM users WHERE id = ?')
        .bind(who.id)
        .first<{ primary_device_id: string | null }>()
      const primaryKey = primaryRow?.primary_device_id ?? ''
      if (!current?.key || current.key !== primaryKey) {
        return fail('只有主设备可以转让主设备', 403)
      }

      const body = await readJson(request)
      if (!body) return fail('请求格式不对')
      const targetKey = String(body.deviceId ?? body.key ?? '').trim().slice(0, 80)
      if (!targetKey) return fail('参数不对')
      if (targetKey === current.key) return fail('这台已经是主设备了', 400)

      const known = await db
        .prepare('SELECT name FROM auth_devices WHERE user_id = ? AND device_id = ?')
        .bind(who.id, targetKey)
        .first<{ name: string | null }>()
      const session = known
        ? null
        : await db
            .prepare(
              'SELECT device FROM sessions WHERE user_id = ? AND (device_id = ? OR device = ?) LIMIT 1',
            )
            .bind(
              who.id,
              targetKey,
              targetKey.startsWith('name:') ? targetKey.slice(5) : targetKey,
            )
            .first<{ device: string | null }>()
      if (!known && !session) return fail('找不到这台设备', 404)

      await db
        .prepare('UPDATE users SET primary_device_id = ? WHERE id = ?')
        .bind(targetKey, who.id)
        .run()
      await upsertAuthDevice(
        db,
        who.id,
        targetKey,
        known?.name ?? session?.device ?? '',
        'primary',
      )
      if (primaryKey) {
        const old = await db
          .prepare('SELECT name FROM auth_devices WHERE user_id = ? AND device_id = ?')
          .bind(who.id, primaryKey)
          .first<{ name: string | null }>()
        await upsertAuthDevice(db, who.id, primaryKey, old?.name ?? current.name ?? '', 'concurrent')
      }
      return ok({ primaryDeviceId: targetKey })
    }

    const dropDevice = /^\/auth\/devices\/(.+)$/.exec(path)
    if (dropDevice && method === 'DELETE') {
      const who = await currentUser(db, request)
      if (!who) return fail('未登录', 401)
      const key = decodeURIComponent(dropDevice[1])
      if (!key) return fail('参数不对')

      const [current, primaryRow] = await Promise.all([
        currentSessionDevice(db, request),
        db
          .prepare('SELECT primary_device_id FROM users WHERE id = ?')
          .bind(who.id)
          .first<{ primary_device_id: string | null }>(),
      ])
      const primaryKey = primaryRow?.primary_device_id ?? ''
      if (!current?.key || current.key !== primaryKey) {
        return fail('只有主设备可以管理设备', 403)
      }
      if (key === current.key) return fail('不能删除当前设备', 400)
      if (key === primaryKey) return fail('主设备需要先转让才能删除', 400)

      if (key.startsWith('name:')) {
        await db
          .prepare(
            'DELETE FROM sessions WHERE user_id = ? AND (device_id = ? OR (device_id IS NULL AND device = ?))',
          )
          .bind(who.id, key, key.slice(5))
          .run()
      } else {
        await db
          .prepare('DELETE FROM sessions WHERE user_id = ? AND (device_id = ? OR device = ?)')
          .bind(who.id, key, key)
          .run()
      }
      await db
        .prepare('DELETE FROM auth_devices WHERE user_id = ? AND (device_id = ? OR name = ?)')
        .bind(who.id, key, key)
        .run()
      await db
        .prepare('DELETE FROM login_requests WHERE user_id = ? AND device_id = ?')
        .bind(who.id, key)
        .run()
      return ok()
    }

    if (path === '/auth/session' && method === 'DELETE') {
      if (!who) return fail('未登录', 401)
      const header = request.headers.get('authorization') ?? ''
      const token = header.replace(/^Bearer\s+/i, '').trim()
      if (token) {
        await db
          .prepare('DELETE FROM sessions WHERE token_hash = ?')
          .bind(await sha256Hex(token))
          .run()
      }
      return ok()
    }

    if (path === '/auth/activate-admin' && method === 'POST') {
      const body = await readJson(request)
      if (!body) return fail('请求格式不对')
      const code = typeof body.code === 'string' ? body.code.trim() : ''
      const name = cleanName(body.name)
      const password = cleanPassword(body.password)
      const device = typeof body.device === 'string' ? body.device.slice(0, 40) : ''
      const deviceId = typeof body.deviceId === 'string' ? body.deviceId.slice(0, 40) : ''
      const primaryKey = deviceKeyOf(device, deviceId)
      if (!env.adminCode) return fail('服务端没有配置管理员口令', 500)
      if (code !== env.adminCode) return fail('激活口令不对', 401)
      if (!name) return fail('昵称需要 2–12 个字符')
      if (!password) return fail('密码至少 6 位')

      const admin = await db
        .prepare("SELECT id FROM users WHERE role IN ('admin', 'superadmin') LIMIT 1")
        .first<{ id: string }>()
      if (admin) return fail('已经存在管理员了，直接用那个账号登录', 409)

      const salt = randomHex(16)
      const passwordHash = await hashPassword(password, salt)
      const uid = await allocateUid(db, { kind: 'crew', role: 1, season: 9 })
      const user: User = {
        id: randomHex(8),
        uid,
        name,
        avatar: null,
        titles: [],
        shownTitles: [],
        badgeStyle: null,
        signature: null,
        hideBadge: false,
        avatarFrame: null,
        avatarFrameUntil: null,
        avatarFrameExpired: false,
        titleExpires: {},
        plateExpires: {},
        privacy: { ...DEFAULT_PRIVACY },
        sponsorUntil: null,
        profileStyle: null,
        skinVip: false,
        skinSvip: false,
        skinVipUntil: null,
        skinSvipUntil: null,
        titleStyles: {},
        plates: [],
        role: 'superadmin',
        verified: true,
        perms: ALL_PERMS,
        warnings: 0,
        interactionUntil: null,
        publishUntil: null,
        frozenUntil: null,
      }
      await db
        .prepare(
          'INSERT INTO users (id, uid, name, password_hash, salt, role, verified, created_at, primary_device_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        )
        .bind(user.id, uid, name, passwordHash, salt, 'superadmin', 1, nowIso(), primaryKey || null)
        .run()
      if (primaryKey) await upsertAuthDevice(db, user.id, primaryKey, device, 'primary')
      await recordAgreements(db, user.id, ['terms'], clientIp(request))

      // 顺手生成第一批密钥，省得注册完还要再点一次
      const seed = await issueKeys(
        db,
        'crew',
        JSON.stringify({ kind: 'crew', role: 1, season: 9 }),
        6,
        365,
        '初始认证密钥',
        user.id,
      )
      const token = await createSession(db, user.id, device, primaryKey)
      return ok({ token, user, keys: seed })
    }

    /* ---------- 需要登录 ---------- */

    const me = await currentUser(db, request)

    /* ---------- 灵宠养成 ---------- */

    const petRes = await handlePetRoutes({ db, me, path, method, url, request })
    if (petRes) return petRes

    if (path === '/auth/me' && method === 'GET') {
      if (!me) return fail('未登录', 401)
      return ok({ user: me })
    }

    /* ---------- 投票：书架 x票 / 站内投票活动 ---------- */

    if (path === '/vote-events' && method === 'GET') {
      const scope = url.searchParams.get('scope')
      const rows = await db
        .prepare(
          `SELECT * FROM vote_events
           WHERE status IN ('active', 'ended', 'published')
             AND (? = '' OR scope = ?)
           ORDER BY start_at DESC`,
        )
        .bind(scope ?? '', scope ?? '')
        .all<VoteEventRow>()
      const events = []
      for (const row of rows) {
        if (me && canVote(me, row)) await grantLoginVote(db, row, me.id)
        events.push({
          ...voteEventView(row),
          myBalance: me ? await voteBalance(db, row.id, me.id) : null,
        })
      }
      return ok({ events })
    }

    const voteOne = /^\/vote-events\/([a-z0-9]+)$/.exec(path)
    if (voteOne && method === 'GET') {
      const row = await getVoteEvent(db, voteOne[1])
      if (!row || (!(can(me, 'content') || can(me, 'content:publish')) && !['active', 'ended', 'published'].includes(row.status))) {
        return fail('投票活动不在了', 404)
      }
      if (me && canVote(me, row)) await grantLoginVote(db, row, me.id)
      const phase = votePhase(row)
      const options = await getVoteOptions(db, row.id)
      const counts =
        phase === 'published' ? await voteCounts(db, row.id) : []
      const result = await db
        .prepare('SELECT snapshot FROM vote_results WHERE event_id = ?')
        .bind(row.id)
        .first<{ snapshot: string }>()
      const my = me
        ? {
            balance: await voteBalance(db, row.id, me.id),
            ballots: await db
              .prepare(
                'SELECT option_id, count FROM vote_ballots WHERE event_id = ? AND user_id = ?',
              )
              .bind(row.id, me.id)
              .all<{ option_id: string; count: number }>(),
            canVote: canVote(me, row),
          }
        : null
      return ok({
        event: voteEventView(row),
        options,
        counts,
        my,
        result: phase === 'published' && result ? JSON.parse(result.snapshot) : null,
      })
    }

    const voteCast = /^\/vote-events\/([a-z0-9]+)\/(vote|results)$/.exec(path)
    if (voteCast && voteCast[2] === 'results' && method === 'GET') {
      const result = await db
        .prepare('SELECT snapshot FROM vote_results WHERE event_id = ?')
        .bind(voteCast[1])
        .first<{ snapshot: string }>()
      const row = await getVoteEvent(db, voteCast[1])
      if (!row || !result || row.status !== 'published') return fail('还没有发布结果', 404)
      return ok({ result: JSON.parse(result.snapshot) })
    }
    if (voteCast && voteCast[2] === 'vote' && method === 'POST') {
      if (!me) return fail('登录后才能投票', 401)
      if (!canVote(me, (await getVoteEvent(db, voteCast[1])) ?? ({ rules: '{}', status: 'draft' } as VoteEventRow))) {
        return fail('当前账号不能参与这次投票', 403)
      }
      const row = await getVoteEvent(db, voteCast[1])
      if (!row) return fail('投票活动不在了', 404)
      if (votePhase(row) !== 'active') return fail('投票还没有开始或已经结束', 403)
      const body = await readJson(request)
      if (!body) return fail('请求格式不对')
      const optionId = String(body.optionId ?? '')
      const option = await db
        .prepare('SELECT * FROM vote_options WHERE id = ? AND event_id = ?')
        .bind(optionId, row.id)
        .first<VoteOptionRow>()
      if (!option) return fail('投票对象不在了', 404)
      const count = Math.max(1, Math.floor(Number(body.count ?? 1)))
      if (!Number.isFinite(count) || count > 100) return fail('票数不对')
      const rules = parseVoteRules(row.rules)
      const action = body.action === 'unvote' ? 'unvote' : 'vote'
      if (!rules.allowChangeVote && action === 'unvote') return fail('管理员没有开启改投', 403)
      if (action === 'vote' && rules.maxTickets > 0) {
        const used = await db
          .prepare('SELECT COALESCE(SUM(count), 0) AS n FROM vote_ballots WHERE event_id = ? AND user_id = ?')
          .bind(row.id, me.id)
          .first<{ n: number }>()
        if (Number(used?.n ?? 0) + count > rules.maxTickets) {
          return fail('已经达到本活动可投上限', 403)
        }
      }
      if (action === 'vote' && !rules.allowSelfVote) {
        if (option.target_type === 'novel') {
          const novel = await db
            .prepare('SELECT author_id FROM novels WHERE id = ?')
            .bind(option.target_id)
            .first<{ author_id: string }>()
          if (novel?.author_id === me.id) return fail('不能给自己的作品投票', 403)
        }
        if (option.target_type === 'user' && option.target_id === me.id) {
          return fail('不能给自己投票', 403)
        }
      }
      const balance = await voteBalance(db, row.id, me.id)
      if (action === 'vote') {
        if (count > balance) return fail('票不够了', 403)
        await db
          .prepare(
            `INSERT INTO vote_ballots (event_id, user_id, option_id, count, updated_at)
             VALUES (?, ?, ?, ?, ?)
             ON CONFLICT(event_id, user_id, option_id)
             DO UPDATE SET count = count + excluded.count, updated_at = excluded.updated_at`,
          )
          .bind(row.id, me.id, option.id, count, nowIso())
          .run()
      } else {
        if (!rules.allowChangeVote) return fail('管理员没有开启改投', 403)
        const existing = await db
          .prepare(
            'SELECT count FROM vote_ballots WHERE event_id = ? AND user_id = ? AND option_id = ?',
          )
          .bind(row.id, me.id, option.id)
          .first<{ count: number }>()
        if (Number(existing?.count ?? 0) < count) return fail('没有这么多可撤回的票', 403)
        await db
          .prepare(
            'UPDATE vote_ballots SET count = count - ?, updated_at = ? WHERE event_id = ? AND user_id = ? AND option_id = ?',
          )
          .bind(count, nowIso(), row.id, me.id, option.id)
          .run()
        await db
          .prepare('DELETE FROM vote_ballots WHERE event_id = ? AND user_id = ? AND option_id = ? AND count <= 0')
          .bind(row.id, me.id, option.id)
          .run()
      }
      return ok({
        balance: await voteBalance(db, row.id, me.id),
        ballots: await db
          .prepare('SELECT option_id, count FROM vote_ballots WHERE event_id = ? AND user_id = ?')
          .bind(row.id, me.id)
          .all<{ option_id: string; count: number }>(),
      })
    }

    /* ---------- 管理员：投票活动 ---------- */

    if (path === '/admin/vote-events' && method === 'GET') {
      if (!(can(me, 'content') || can(me, 'content:publish'))) return fail('没有权限', 403)
      const rows = await db
        .prepare('SELECT * FROM vote_events ORDER BY created_at DESC')
        .all<VoteEventRow>()
      const events = []
      for (const row of rows) {
        const options = await getVoteOptions(db, row.id)
        events.push({ ...voteEventView(row), options, counts: await voteCounts(db, row.id) })
      }
      return ok({ events })
    }

    if (path === '/admin/vote-events' && method === 'POST') {
      if (!(can(me, 'content') || can(me, 'content:publish'))) return fail('没有权限', 403)
      const body = await readJson(request)
      if (!body) return fail('请求格式不对')
      const scope = body.scope === 'site' ? 'site' : body.scope === 'bookshelf' ? 'bookshelf' : null
      if (!scope) return fail('投票范围不对')
      const title = String(body.title ?? '').trim().slice(0, 80)
      const ticketName = String(body.ticketName ?? body.ticket_name ?? '').trim().slice(0, 30)
      if (!title || !ticketName) return fail('请填写活动名和票名')
      const startAt = String(body.startAt ?? '')
      const endAt = String(body.endAt ?? '')
      if (!startAt || !endAt || startAt >= endAt) return fail('活动时间不对')
      const optionsInput = Array.isArray(body.options) ? body.options : []
      const preparedOptions: Array<{ targetType: string; targetId: string; label: string }> = []
      for (const raw of optionsInput) {
        const item = raw as Record<string, unknown>
        const targetType = String(item.targetType ?? item.target_type ?? '')
        const targetId = String(item.targetId ?? item.target_id ?? '')
        const label = String(item.label ?? '').trim()
        if (!targetType || !targetId) return fail('投票对象不完整')
        if (scope === 'bookshelf' && targetType !== 'novel') return fail('书架投票只能选择作品')
        if (!['novel', 'user', 'post', 'custom'].includes(targetType)) return fail('投票对象类型不对')
        if (targetType === 'custom' && !label) return fail('自定义选项需要名称')
        preparedOptions.push({ targetType, targetId, label: label || targetId })
      }
      const row = await insertVoteEvent(db, {
        scope,
        title,
        ticketName,
        description: String(body.description ?? '').slice(0, 2000),
        startAt,
        endAt,
        status: ['draft', 'active', 'ended'].includes(String(body.status))
          ? String(body.status)
          : 'draft',
        rules: body.rules,
        activityId: body.activityId ? String(body.activityId) : null,
        createdBy: me!.id,
      })
      for (let i = 0; i < preparedOptions.length; i += 1) {
        const option = preparedOptions[i]
        await db
          .prepare(
            'INSERT INTO vote_options (id, event_id, target_type, target_id, label, sort, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
          )
          .bind(randomHex(8), row.id, option.targetType, option.targetId, option.label, i, nowIso())
          .run()
      }
      return ok({ event: voteEventView(row), options: await getVoteOptions(db, row.id) })
    }

    const adminVote = /^\/admin\/vote-events\/([a-z0-9]+)(?:\/([a-z-]+))?$/.exec(path)
    if (adminVote) {
      if (!(can(me, 'content') || can(me, 'content:publish'))) return fail('没有权限', 403)
      const row = await getVoteEvent(db, adminVote[1])
      if (!row) return fail('投票活动不在了', 404)
      const action = adminVote[2] ?? ''

      if (action === '' && method === 'POST') {
        const body = await readJson(request)
        if (!body) return fail('请求格式不对')
        const title = body.title === undefined ? row.title : String(body.title).trim().slice(0, 80)
        const ticketName =
          body.ticketName === undefined && body.ticket_name === undefined
            ? row.ticket_name
            : String(body.ticketName ?? body.ticket_name).trim().slice(0, 30)
        const startAt = body.startAt === undefined ? row.start_at : String(body.startAt)
        const endAt = body.endAt === undefined ? row.end_at : String(body.endAt)
        if (!title || !ticketName || !startAt || !endAt || startAt >= endAt) {
          return fail('活动内容不完整')
        }
        const status = ['draft', 'active', 'ended'].includes(String(body.status))
          ? String(body.status)
          : row.status
        const rules = body.rules === undefined ? row.rules : JSON.stringify(parseVoteRules(JSON.stringify(body.rules)))
        await db
          .prepare(
            `UPDATE vote_events SET title = ?, ticket_name = ?, description = ?, start_at = ?,
               end_at = ?, status = ?, rules = ?, activity_id = ?, updated_at = ?
             WHERE id = ?`,
          )
          .bind(
            title,
            ticketName,
            body.description === undefined ? row.description : String(body.description).slice(0, 2000),
            startAt,
            endAt,
            status,
            rules,
            body.activityId === undefined ? row.activity_id : body.activityId ? String(body.activityId) : null,
            nowIso(),
            row.id,
          )
          .run()
        if (Array.isArray(body.options)) {
          if (row.status !== 'draft') return fail('活动开始后不能再替换候选对象', 403)
          const ballots = await db
            .prepare('SELECT COUNT(*) AS n FROM vote_ballots WHERE event_id = ?')
            .bind(row.id)
            .first<{ n: number }>()
          if (Number(ballots?.n ?? 0) > 0) return fail('已经有人投票，不能再替换候选对象', 403)
          await db.prepare('DELETE FROM vote_options WHERE event_id = ?').bind(row.id).run()
          let sort = 0
          for (const raw of body.options as unknown[]) {
            const item = raw as Record<string, unknown>
            const targetType = String(item.targetType ?? item.target_type ?? '')
            const targetId = String(item.targetId ?? item.target_id ?? '')
            const label = String(item.label ?? '')
            if (!targetType || !targetId || !['novel', 'user', 'post', 'custom'].includes(targetType)) {
              return fail('投票对象不完整')
            }
            if (row.scope === 'bookshelf' && targetType !== 'novel') return fail('书架投票只能选择作品')
            if (targetType === 'custom' && !label) return fail('自定义选项需要名称')
            await db
              .prepare(
                'INSERT INTO vote_options (id, event_id, target_type, target_id, label, sort, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
              )
              .bind(randomHex(8), row.id, targetType, targetId, label || targetId, sort++, nowIso())
              .run()
          }
        }
        return ok({ event: voteEventView((await getVoteEvent(db, row.id))!) })
      }

      if (action === 'grant' && method === 'POST') {
        const rules = parseVoteRules(row.rules)
        if (!rules.fixed.enabled) return fail('这个活动没有开启固定发放票', 403)
        const body = await readJson(request)
        if (!body) return fail('请求格式不对')
        const amount = Math.max(1, Math.min(100, Math.floor(Number(body.amount ?? 1))))
        const sourceKey = rules.fixed.mode === 'once' ? 'once' : localPeriod(rules.fixed.interval)
        const ids: string[] = Array.isArray(body.userIds)
          ? body.userIds.filter((x): x is string => typeof x === 'string')
          : []
        const targets = ids.length
          ? ids
          : (
              await db
                .prepare(
                  `SELECT id FROM users WHERE role NOT IN ('admin', 'superadmin')
                   ${rules.eligibility === 'verified' ? 'AND verified = 1' : ''}`,
                )
                .all<{ id: string }>()
            ).map((r) => r.id)
        for (const userId of targets) {
          await grantVoteTicket(db, {
            eventId: row.id,
            userId,
            amount,
            source: 'fixed',
            sourceKey,
            note: String(body.note ?? '').slice(0, 200),
            createdBy: me!.id,
          })
        }
        return ok({ granted: targets.length })
      }

      if (action === 'adjust' && method === 'POST') {
        if (votePhase(row) !== 'ended') return fail('活动截止后才能调整', 403)
        const body = await readJson(request)
        if (!body) return fail('请求格式不对')
        const optionId = String(body.optionId ?? '')
        const delta = Math.floor(Number(body.delta ?? 0))
        if (!Number.isFinite(delta) || delta === 0) return fail('调整票数不能为 0')
        const option = await db
          .prepare('SELECT 1 AS x FROM vote_options WHERE id = ? AND event_id = ?')
          .bind(optionId, row.id)
          .first()
        if (!option) return fail('投票对象不在了', 404)
        const counts = await voteCounts(db, row.id)
        const current = counts.find((c) => c.optionId === optionId)?.count ?? 0
        if (current + delta < 0) return fail('调整后票数不能为负数')
        await db
          .prepare(
            'INSERT INTO vote_adjustments (id, event_id, option_id, delta, reason, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
          )
          .bind(randomHex(8), row.id, optionId, delta, String(body.reason ?? '').slice(0, 200), me!.id, nowIso())
          .run()
        return ok({ counts: await voteCounts(db, row.id) })
      }

      if (action === 'publish' && method === 'POST') {
        const current = await getVoteEvent(db, row.id)
        if (!current) return fail('投票活动不在了', 404)
        if (votePhase(current) !== 'ended') return fail('活动结束后才能发布', 403)
        const options = await getVoteOptions(db, current.id)
        const counts = await voteCounts(db, current.id)
        const rows = options
          .map((option) => {
            const count = counts.find((c) => c.optionId === option.id)
            return {
              id: option.id,
              label: option.label,
              targetType: option.target_type,
              targetId: option.target_id,
              count: count?.count ?? 0,
            }
          })
          .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
        const snapshot = {
          eventId: current.id,
          title: current.title,
          ticketName: current.ticket_name,
          publishedAt: nowIso(),
          options: rows.map((item, index) => ({ ...item, rank: index + 1 })),
        }
        await db
          .prepare(
            `INSERT INTO vote_results (event_id, snapshot, published_at, published_by)
             VALUES (?, ?, ?, ?)
             ON CONFLICT(event_id) DO UPDATE SET snapshot = excluded.snapshot,
               published_at = excluded.published_at, published_by = excluded.published_by`,
          )
          .bind(current.id, JSON.stringify(snapshot), nowIso(), me!.id)
          .run()
        await db
          .prepare("UPDATE vote_events SET status = 'published', published_at = ?, published_by = ?, updated_at = ? WHERE id = ?")
          .bind(nowIso(), me!.id, nowIso(), current.id)
          .run()
        return ok({ result: snapshot })
      }

      if (action === 'results' && method === 'GET') {
        return ok({
          event: voteEventView(row),
          options: await getVoteOptions(db, row.id),
          counts: await voteCounts(db, row.id),
        })
      }
    }

    if (path === '/me/recovery-codes' && method === 'GET') {
      if (!me) return fail('未登录', 401)
      const row = await db
        .prepare(
          'SELECT COUNT(*) AS n FROM recovery_codes WHERE user_id = ? AND used_at IS NULL',
        )
        .bind(me.id)
        .first<{ n: number }>()
      return ok({ remaining: Number(row?.n ?? 0) })
    }

    if (path === '/me/recovery-codes' && method === 'POST') {
      if (!me) return fail('未登录', 401)
      if (tooFast(`recovery:gen:${me.id}`, 3, 86_400_000)) {
        return fail('今天生成次数有点多了，明天再试', 429)
      }
      await db.prepare('DELETE FROM recovery_codes WHERE user_id = ?').bind(me.id).run()
      const codes: string[] = []
      for (let i = 0; i < 8; i += 1) {
        const code = newRecoveryCode()
        const salt = randomHex(16)
        const hash = await hashPassword(code, salt)
        await db
          .prepare(
            'INSERT INTO recovery_codes (id, user_id, code_hash, salt, created_at) VALUES (?, ?, ?, ?, ?)',
          )
          .bind(randomHex(8), me.id, hash, salt, nowIso())
          .run()
        codes.push(code)
      }
      return ok({ codes })
    }

    if (path === '/me/agreements' && method === 'GET') {
      if (!me) return fail('未登录', 401)
      return ok(await agreementStatus(db, me.id))
    }

    if (path === '/me/agreements' && method === 'POST') {
      if (!me) return fail('未登录', 401)
      const body = await readJson(request)
      if (!body) return fail('请求格式不对')
      const raw = Array.isArray(body.agreements)
        ? body.agreements
        : body.agreement
          ? [body.agreement]
          : []
      const keys = raw
        .filter((key): key is string => typeof key === 'string')
        .map((key) => key.trim())
        .filter((key) => AGREEMENT_KEYS.has(key))
      if (keys.length === 0) return fail('请选择要同意的协议')
      await recordAgreements(db, me.id, [...new Set(keys)], clientIp(request))
      return ok(await agreementStatus(db, me.id))
    }

    if (path === '/reports' && method === 'POST') {
      if (!me) return fail('登录后才能举报', 401)
      if (tooFast(`report:${me.id}`, 5, 60_000)) return fail('请勿频繁提交举报', 429)
      const body = await readJson(request)
      if (!body) return fail('请求格式不对')
      const targetType = String(body.targetType ?? '')
      const targetId = String(body.targetId ?? '').trim()
      if (!REPORT_TARGETS.has(targetType) || !targetId) return fail('参数不对')
      const reason = String(body.reason ?? '').trim().slice(0, 40)
      const detail = String(body.detail ?? '').trim().slice(0, 800)
      if (!reason) return fail('请选择举报原因')

      const target = await resolveReportTarget(db, targetType, targetId)
      if (!target) return fail('举报的内容不在了', 404)
      if (target.authorId === me.id) return fail('不能举报自己发布的内容')

      const existing = await db
        .prepare(
          "SELECT id FROM reports WHERE reporter_id = ? AND target_type = ? AND target_id = ? AND status = 'pending' LIMIT 1",
        )
        .bind(me.id, targetType, targetId)
        .first<{ id: string }>()
      if (existing) return fail('你已经举报过这条内容了，请等待管理员处理', 409)

      const id = randomHex(8)
      await db
        .prepare(
          `INSERT INTO reports
             (id, reporter_id, target_type, target_id, target_author_id, target_label,
              reason, detail, status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
        )
        .bind(id, me.id, targetType, targetId, target.authorId, target.label, reason, detail, nowIso())
        .run()
      return ok({ id })
    }

    if ((path === '/auth/profile' || path === '/auth/rename') && method === 'POST') {
      if (!me) return fail('未登录', 401)
      const body = await readJson(request)
      if (!body) return fail('请求格式不对')

      let nextName = me.name
      if (body.name !== undefined) {
        const name = cleanName(body.name)
        if (!name) return fail('昵称需要 2–12 个字符')
        const taken = await db
          .prepare('SELECT id FROM users WHERE name = ? AND id <> ?')
          .bind(name, me.id)
          .first<{ id: string }>()
        if (taken) return fail('这个昵称已经有人用了', 409)
        nextName = name
      }

      if (typeof body.hideBadge === 'boolean') {
        await db
          .prepare('UPDATE users SET hide_badge = ? WHERE id = ?')
          .bind(body.hideBadge ? 1 : 0, me.id)
          .run()
      }


      if (typeof body.avatarFrame === 'string' || body.avatarFrame === null) {
        const value = body.avatarFrame === null ? null : String(body.avatarFrame)
        if (value !== null && !['ring-gold', 'ring-neon', 'ring-silver'].includes(value)) {
          return fail('头像框不认识')
        }
        await db
          .prepare('UPDATE users SET avatar_frame = ? WHERE id = ?')
          .bind(value, me.id)
          .run()
      }

      if (typeof body.profileStyle === 'string') {
        const style = body.profileStyle
        if (!['normal', 'sponsor', 'vip', 'svip'].includes(style)) {
          return fail('没有这个主页外观')
        }
        if (style === 'sponsor') {
          const row = await db
            .prepare('SELECT sponsor_until FROM users WHERE id = ?')
            .bind(me.id)
            .first<{ sponsor_until: string | null }>()
          if (!row?.sponsor_until || row.sponsor_until <= nowIso()) {
            return fail('赞助者才能使用这套外观', 403)
          }
        }
        const expired = (until: string | null) => Boolean(until && until <= nowIso())
        if (style === 'vip' && (!me.skinVip || expired(me.skinVipUntil))) {
          return fail('还没有获得这套外观', 403)
        }
        if (style === 'svip' && (!me.skinSvip || expired(me.skinSvipUntil))) {
          return fail('还没有获得这套外观', 403)
        }
        await db
          .prepare('UPDATE users SET profile_style = ? WHERE id = ?')
          .bind(style === 'normal' ? null : style, me.id)
          .run()
      }

      if (body.privacy && typeof body.privacy === 'object') {
        const clean = parsePrivacy(JSON.stringify(body.privacy))
        await db
          .prepare('UPDATE users SET privacy = ? WHERE id = ?')
          .bind(JSON.stringify(clean), me.id)
          .run()
      }

      if (typeof body.signature === 'string') {
        const value = body.signature.trim().slice(0, 60)
        await db
          .prepare('UPDATE users SET signature = ? WHERE id = ?')
          .bind(value || null, me.id)
          .run()
      }

      if (Array.isArray(body.shownTitles)) {
        const owned = me.titles ?? []
        const picked = (body.shownTitles as unknown[])
          .filter((t): t is string => typeof t === 'string')
          .filter((t) => owned.includes(t))
          .slice(0, MAX_SHOWN)
        if (picked.length === 0) return fail('至少要选一个称号')
        await db
          .prepare('UPDATE users SET shown_titles = ? WHERE id = ?')
          .bind(JSON.stringify(picked), me.id)
          .run()
      }

      if (body.titleStyles && typeof body.titleStyles === 'object') {
        const owned = me.titles ?? []
        const plates = me.plates ?? []
        const clean: Record<string, string> = {}
        for (const [title, plate] of Object.entries(
          body.titleStyles as Record<string, unknown>,
        )) {
          if (!owned.includes(title)) continue
          if (IDENTITY_PLATES[title]) {
            clean[title] = IDENTITY_PLATES[title]
            continue
          }
          if (typeof plate === 'string' && plates.includes(plate)) clean[title] = plate
        }
        await db
          .prepare('UPDATE users SET title_styles = ? WHERE id = ?')
          .bind(JSON.stringify(clean), me.id)
          .run()
      }

      let nextAvatar = me.avatar
      if (body.avatar !== undefined) {
        if (body.avatar === null || body.avatar === '') {
          nextAvatar = null
        } else if (typeof body.avatar === 'string' && body.avatar.length <= 200_000) {
          const value = body.avatar.trim()
          const isUrl = /^(https?:\/\/|\/)/.test(value)
          const isUpload = /^data:image\/(png|jpeg|jpg|webp);base64,/.test(value)
          if (!isUrl && !isUpload) {
            return fail('头像要填图片地址，或者直接上传一张图')
          }
          nextAvatar = value
        } else {
          return fail('头像地址太长')
        }
      }

      await db
        .prepare('UPDATE users SET name = ?, avatar = ? WHERE id = ?')
        .bind(nextName, nextAvatar, me.id)
        .run()
      const fresh = await db
        .prepare('SELECT * FROM users WHERE id = ?')
        .bind(me.id)
        .first<UserRow>()
      return ok({ user: fresh ? toUser(fresh) : { ...me, name: nextName, avatar: nextAvatar } })
    }

    if (path === '/auth/password' && method === 'POST') {
      if (!me) return fail('未登录', 401)
      const body = await readJson(request)
      if (!body) return fail('请求格式不对')
      const oldPassword = typeof body.oldPassword === 'string' ? body.oldPassword : ''
      const newPassword = cleanPassword(body.newPassword)
      if (!newPassword) return fail('新密码至少 6 位')
      const row = await db
        .prepare('SELECT * FROM users WHERE id = ?')
        .bind(me.id)
        .first<UserRow>()
      if (!row) return fail('账号不存在', 404)
      const passed = await verifyPassword(oldPassword, row.salt, row.password_hash)
      if (!passed) return fail('旧密码不对', 401)
      const salt = randomHex(16)
      const hash = await hashPassword(newPassword, salt)
      await db
        .prepare('UPDATE users SET password_hash = ?, salt = ? WHERE id = ?')
        .bind(hash, salt, me.id)
        .run()
      return ok()
    }

    if (path === '/auth/password/device' && method === 'POST') {
      if (!me) return fail('未登录', 401)
      const body = await readJson(request)
      if (!body) return fail('请求格式不对')
      const newPassword = cleanPassword(body.newPassword)
      if (!newPassword) return fail('新密码至少 6 位')
      const row = await db
        .prepare('SELECT id FROM users WHERE id = ?')
        .bind(me.id)
        .first<{ id: string }>()
      if (!row) return fail('账号不存在', 404)

      const salt = randomHex(16)
      const hash = await hashPassword(newPassword, salt)
      await db
        .prepare('UPDATE users SET password_hash = ?, salt = ? WHERE id = ?')
        .bind(hash, salt, me.id)
        .run()
      const header = request.headers.get('authorization') ?? ''
      const raw = header.startsWith('Bearer ') ? header.slice(7).trim() : ''
      const keepHash = raw ? await sha256Hex(raw) : ''
      if (keepHash) {
        await db
          .prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?')
          .bind(me.id, keepHash)
          .run()
      } else {
        await db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(me.id).run()
      }
      await db.prepare('DELETE FROM login_requests WHERE user_id = ?').bind(me.id).run()
      return ok()
    }

    // 公开：申请由另一台已登录设备批准密码重置
    if (path === '/auth/recover/request' && method === 'POST') {
      const body = await readJson(request)
      if (!body) return fail('请求格式不对')
      const name = cleanName(body.name)
      if (!name) return fail('账号昵称不对')
      if (tooFast(`recover-req:${name.toLowerCase()}`, 3, 10 * 60_000)) {
        return fail('请求太频繁，请稍后再试', 429)
      }
      const user = await db
        .prepare('SELECT id FROM users WHERE name = ? COLLATE NOCASE')
        .bind(name)
        .first<{ id: string }>()
      if (!user) return fail('这个账号当前没有在线设备，请使用恢复码或提交管理员申请', 409)
      const active = await db
        .prepare('SELECT COUNT(*) AS n FROM sessions WHERE user_id = ? AND expires_at > ?')
        .bind(user.id, nowIso())
        .first<{ n: number }>()
      if (Number(active?.n ?? 0) === 0) {
        return fail('这个账号当前没有在线设备，请使用恢复码或提交管理员申请', 409)
      }
      const id = `rr_${randomHex(6)}`
      const token = randomHex(32)
      const expires = new Date(Date.now() + 10 * 60_000).toISOString()
      await db
        .prepare(
          `INSERT INTO recovery_requests
             (id, user_id, device, device_id, token_hash, status, created_at, expires_at)
           VALUES (?, ?, ?, ?, ?, 'pending', ?, ?)`,
        )
        .bind(
          id,
          user.id,
          String(body.device ?? '').slice(0, 80),
          String(body.deviceId ?? '').slice(0, 80),
          await sha256Hex(token),
          nowIso(),
          expires,
        )
        .run()
      return ok({ id, token, expiresAt: expires })
    }

    if (path === '/auth/recover/status' && method === 'POST') {
      const body = await readJson(request)
      if (!body) return fail('请求格式不对')
      const id = String(body.requestId ?? '')
      const token = String(body.token ?? '')
      if (!id || !token) return fail('参数不对')
      const row = await db
        .prepare(
          'SELECT status, token_hash, expires_at FROM recovery_requests WHERE id = ?',
        )
        .bind(id)
        .first<{ status: string; token_hash: string; expires_at: string }>()
      if (!row || row.token_hash !== (await sha256Hex(token))) return fail('请求不在了', 404)
      let status = row.status
      if (status === 'pending' && row.expires_at < nowIso()) {
        status = 'expired'
        await db
          .prepare("UPDATE recovery_requests SET status = 'expired' WHERE id = ?")
          .bind(id)
          .run()
      }
      return ok({ status })
    }

    if (path === '/auth/recover/complete' && method === 'POST') {
      const body = await readJson(request)
      if (!body) return fail('请求格式不对')
      const id = String(body.requestId ?? '')
      const token = String(body.token ?? '')
      const newPassword = cleanPassword(body.newPassword)
      if (!id || !token) return fail('参数不对')
      if (!newPassword) return fail('新密码至少 6 位')
      const row = await db
        .prepare(
          'SELECT user_id, status, token_hash, expires_at FROM recovery_requests WHERE id = ?',
        )
        .bind(id)
        .first<{
          user_id: string
          status: string
          token_hash: string
          expires_at: string
        }>()
      if (!row || row.token_hash !== (await sha256Hex(token))) return fail('请求不在了', 404)
      if (row.status !== 'approved') return fail('还没有被另一台设备批准', 403)
      if (row.expires_at < nowIso()) return fail('这次请求已经过期，请重新发起', 410)
      const salt = randomHex(16)
      const hash = await hashPassword(newPassword, salt)
      await db
        .prepare('UPDATE users SET password_hash = ?, salt = ? WHERE id = ?')
        .bind(hash, salt, row.user_id)
        .run()
      await db
        .prepare("UPDATE recovery_requests SET status = 'used', used_at = ? WHERE id = ?")
        .bind(nowIso(), id)
        .run()
      await db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(row.user_id).run()
      await db.prepare('DELETE FROM login_requests WHERE user_id = ?').bind(row.user_id).run()
      return ok({ recovered: true })
    }

    if (path === '/auth/recovery-requests' && method === 'GET') {
      if (!me) return fail('未登录', 401)
      const rows = await db
        .prepare(
          `SELECT id, device, created_at, expires_at FROM recovery_requests
           WHERE user_id = ? AND status = 'pending' AND expires_at > ?
           ORDER BY created_at ASC LIMIT 20`,
        )
        .bind(me.id, nowIso())
        .all<{ id: string; device: string | null; created_at: string; expires_at: string }>()
      return ok({
        requests: rows.map((row) => ({
          id: row.id,
          device: row.device ?? '未知设备',
          createdAt: row.created_at,
          expiresAt: row.expires_at,
        })),
      })
    }

    const decideRecovery = /^\/auth\/recovery-requests\/([a-z0-9_]+)$/.exec(path)
    if (decideRecovery && method === 'POST') {
      if (!me) return fail('未登录', 401)
      const body = await readJson(request)
      const action = String(body?.action ?? '')
      if (!['approve', 'deny'].includes(action)) return fail('参数不对')
      const row = await db
        .prepare(
          "SELECT id, user_id, status, expires_at FROM recovery_requests WHERE id = ? AND user_id = ?",
        )
        .bind(decideRecovery[1], me.id)
        .first<{ id: string; user_id: string; status: string; expires_at: string }>()
      if (!row) return fail('请求不在了', 404)
      if (row.status !== 'pending') return fail('这个请求已经处理过了', 409)
      if (row.expires_at < nowIso()) {
        await db
          .prepare("UPDATE recovery_requests SET status = 'expired' WHERE id = ?")
          .bind(row.id)
          .run()
        return fail('这个请求已经过期，请让对方重新发起', 410)
      }
      await db
        .prepare(
          "UPDATE recovery_requests SET status = ?, approved_at = ? WHERE id = ?",
        )
        .bind(action === 'approve' ? 'approved' : 'denied', nowIso(), row.id)
        .run()
      return ok({ status: action === 'approve' ? 'approved' : 'denied' })
    }

    // 公开：没有恢复码/在线设备时，提交管理员重置申请
    if (path === '/auth/password-reset-request' && method === 'POST') {
      const body = await readJson(request)
      if (!body) return fail('请求格式不对')
      const name = cleanName(body.name)
      const reason = String(body.reason ?? '').trim().slice(0, 300)
      const contact = String(body.contact ?? '').trim().slice(0, 80)
      if (!name) return fail('账号昵称不对')
      if (!reason) return fail('请填写重置原因')
      if (tooFast(`reset-req:${name.toLowerCase()}`, 3, 86_400_000)) {
        return fail('今天提交的次数有点多了', 429)
      }
      const user = await db
        .prepare('SELECT id FROM users WHERE name = ? COLLATE NOCASE')
        .bind(name)
        .first<{ id: string }>()
      // 不暴露账号是否存在；不存在也返回成功，管理员侧不会出现
      if (user) {
        const existing = await db
          .prepare(
            "SELECT id FROM password_reset_requests WHERE user_id = ? AND status = 'pending' LIMIT 1",
          )
          .bind(user.id)
          .first<{ id: string }>()
        if (!existing) {
          await db
            .prepare(
              `INSERT INTO password_reset_requests
                 (id, user_id, reason, contact, status, created_at)
               VALUES (?, ?, ?, ?, 'pending', ?)`,
            )
            .bind(randomHex(8), user.id, reason, contact || null, nowIso())
            .run()
        }
      }
      return ok({ submitted: true })
    }

    // 公开：用一次性恢复码重置密码
    if (path === '/auth/recover' && method === 'POST') {
      const body = await readJson(request)
      if (!body) return fail('请求格式不对')
      const name = cleanName(body.name)
      const code = cleanRecoveryCode(body.code)
      const newPassword = cleanPassword(body.newPassword)
      if (!name) return fail('账号昵称不对')
      if (!code) return fail('请填写恢复码')
      if (!newPassword) return fail('新密码至少 6 位')

      const rateKey = `recover:${name.toLowerCase()}`
      if (tooFast(rateKey, 6, 10 * 60_000)) {
        return fail('尝试次数过多，请稍后再试', 429)
      }

      const user = await db
        .prepare('SELECT id, password_hash, salt FROM users WHERE name = ? COLLATE NOCASE')
        .bind(name)
        .first<{ id: string; password_hash: string; salt: string }>()
      // 不暴露账号是否存在；统一返回同一句
      if (!user) return fail('恢复码无效或已使用', 401)

      const rows = await db
        .prepare(
          'SELECT id, code_hash, salt FROM recovery_codes WHERE user_id = ? AND used_at IS NULL ORDER BY created_at ASC',
        )
        .bind(user.id)
        .all<{ id: string; code_hash: string; salt: string }>()
      let matched: { id: string } | null = null
      for (const row of rows) {
        if (await verifyPassword(code, row.salt, row.code_hash)) {
          matched = { id: row.id }
          break
        }
      }
      if (!matched) return fail('恢复码无效或已使用', 401)

      const salt = randomHex(16)
      const hash = await hashPassword(newPassword, salt)
      await db
        .prepare('UPDATE users SET password_hash = ?, salt = ? WHERE id = ?')
        .bind(hash, salt, user.id)
        .run()
      await db
        .prepare('UPDATE recovery_codes SET used_at = ? WHERE id = ?')
        .bind(nowIso(), matched.id)
        .run()
      // 密码重置后，所有旧登录一律失效
      await db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(user.id).run()
      await db.prepare('DELETE FROM login_requests WHERE user_id = ?').bind(user.id).run()
      return ok({ recovered: true })
    }

    if (path === '/auth/logout' && method === 'POST') {
      const header = request.headers.get('authorization') ?? ''
      const token = header.startsWith('Bearer ') ? header.slice(7).trim() : ''
      if (token) {
        await db
          .prepare('DELETE FROM sessions WHERE token_hash = ?')
          .bind(await sha256Hex(token))
          .run()
      }
      return ok()
    }

    /* ---------- 论坛 ---------- */

    const POST_MAX = 500
    const MAX_IMAGES = 3
    const MAX_IMAGE_CHARS = 220_000

    // 帖子列表
    // 官方公告/活动里的 @ 跳转：公开的昵称 → 主页编号映射
    if (path === '/mention-directory' && method === 'GET') {
      const rows = await db
        .prepare('SELECT uid, name FROM users ORDER BY uid ASC LIMIT 1000')
        .all<{ uid: number | null; name: string }>()
      return ok({
        users: rows.map((row) => ({ uid: formatUid(row.uid), name: row.name })),
      })
    }

    // @ 成员选择器：只返回公开资料，登录后可用
    if (path === '/mention-users' && method === 'GET') {
      if (!me) return fail('登录后才能 @ 成员', 401)
      const q = (url.searchParams.get('q') ?? '').trim().slice(0, 20)
      const rows = q
        ? await db
            .prepare(
              `SELECT uid, name, avatar, role, verified FROM users
               WHERE name LIKE ? COLLATE NOCASE OR CAST(uid AS TEXT) LIKE ?
               ORDER BY
                 CASE
                   WHEN name = ? COLLATE NOCASE THEN 0
                   WHEN name LIKE ? COLLATE NOCASE THEN 1
                   ELSE 2
                 END,
                 LENGTH(name) ASC, uid ASC
               LIMIT 50`,
            )
            .bind(`%${q}%`, `%${q}%`, q, `${q}%`)
            .all<{
              uid: number | null
              name: string
              avatar: string | null
              role: string
              verified: number
            }>()
        : await db
            .prepare(
              `SELECT uid, name, avatar, role, verified FROM users
               ORDER BY uid ASC LIMIT 20`,
            )
            .all<{
              uid: number | null
              name: string
              avatar: string | null
              role: string
              verified: number
            }>()
      return ok({
        users: rows.map((row) => ({
          uid: formatUid(row.uid),
          name: row.name,
          avatar: row.avatar ?? null,
          label: shortBadge(row.role, row.uid),
          verified: row.verified === 1,
        })),
      })
    }

    if (path === '/posts' && method === 'GET') {
      const limit = Math.min(30, Math.max(1, Number(url.searchParams.get('limit')) || 20))
      const offset = Math.max(0, Number(url.searchParams.get('offset')) || 0)
      const onlyUser = url.searchParams.get('userId') ?? ''

      const rows = await db
        .prepare(
          `SELECT p.id, p.body, p.created_at, p.views, p.pinned, p.user_id,
                  u.name AS author, u.avatar, u.uid, u.role, u.badge_style,
                  u.title, u.titles, u.shown_titles, u.title_styles, u.avatar_frame,
                  (SELECT COUNT(*) FROM post_likes l WHERE l.post_id = p.id) AS likes,
                  (SELECT COUNT(*) FROM comments c WHERE c.target_type = 'post'
                     AND c.target_id = p.id AND c.status = 'published') AS comments
           FROM posts p JOIN users u ON u.id = p.user_id
           WHERE p.status = 'published' AND (? = '' OR p.user_id = ?)
           ORDER BY p.pinned DESC, p.created_at DESC
           LIMIT ? OFFSET ?`,
        )
        .bind(onlyUser, onlyUser, limit, offset)
        .all<Record<string, unknown>>()

      const ids = rows.map((r) => String(r.id))
      const [images, liked, followed, mutualSet] = await Promise.all([
        ids.length
          ? db
              .prepare(
                `SELECT id, post_id FROM post_images WHERE post_id IN (${ids.map(() => '?').join(',')})`,
              )
              .bind(...ids)
              .all<{ id: string; post_id: string }>()
          : Promise.resolve([]),
        me
          ? db
              .prepare('SELECT post_id FROM post_likes WHERE user_id = ?')
              .bind(me.id)
              .all<{ post_id: string }>()
          : Promise.resolve([]),
        me
          ? db
              .prepare('SELECT followee_id FROM follows WHERE follower_id = ? AND hidden = 0')
              .bind(me.id)
              .all<{ followee_id: string }>()
          : Promise.resolve([]),
        me ? mutualFollowSet(db, me.id) : Promise.resolve(new Set<string>()),
      ])
      const imageMap = new Map<string, string[]>()
      for (const img of images) {
        const list = imageMap.get(img.post_id) ?? []
        list.push(img.id)
        imageMap.set(img.post_id, list)
      }
      const likedSet = new Set(liked.map((l) => l.post_id))
      const followedSet = new Set(followed.map((f) => f.followee_id))
      const mentionMap = await mentionProfiles(db, rows.map((r) => String(r.body ?? '')))

      return ok({
        posts: rows.map((r) => ({
          id: r.id,
          body: r.body,
          createdAt: r.created_at,
          views: Number(r.views ?? 0),
          author: r.author,
          avatar: (r.avatar as string | null) ?? null,
          uid: formatUid(r.uid as number | null),
          authorId: r.user_id,
          title: (r.title as string | null) ?? null,
          badge: shortBadge(r.role as string, r.uid as number | null),
          badgeKind: badgeKind(r.role as string, r.uid as number | null),
          badgeStyle: (r.badge_style as string | null) ?? null,
          shownTitles: parseShown(r.shown_titles as string | null, r.titles as string | null, r.title as string | null, r.title_expires as string | null),
          titleStyles: parseTitleStyles(r.title_styles as string | null),
          avatarFrame: (r.avatar_frame as string | null) ?? null,
          label:
            parseShown(
              r.shown_titles as string | null,
              r.titles as string | null,
              r.title as string | null,r.title_expires as string | null
            ).join(' · ') || describeUid(r.uid as number | null).label,
          likes: Number(r.likes ?? 0),
          comments: Number(r.comments ?? 0),
          pinned: r.pinned === 1,
          liked: likedSet.has(String(r.id)),
          following: followedSet.has(String(r.user_id)),
          mutual: !me || me.id !== r.user_id ? mutualSet.has(String(r.user_id)) : false,
          mine: me?.id === r.user_id,
          mentions: mentionsOf(String(r.body ?? ''), mentionMap),
          images: imageMap.get(String(r.id)) ?? [],
        })),
      })
    }

    // 发帖
    if (path === '/posts' && method === 'POST') {
      if (!me) return fail('登录后才能发帖', 401)
      if (!me.verified) return fail('需要认证后才能发帖', 403)
      const interaction = interactionDenied(me)
      if (interaction) return interaction
      if (tooFast(`post:${me.id}`, 5, 86_400_000)) {
        return fail('今天发的有点多了，明天再来', 429)
      }
      const body = await readJson(request)
      if (!body) return fail('请求格式不对')
      const text = typeof body.body === 'string' ? body.body.trim() : ''
      if (!text) return fail('写点什么吧')
      if (text.length > POST_MAX) return fail(`最多 ${POST_MAX} 个字`)

      const images = Array.isArray(body.images) ? (body.images as unknown[]) : []
      const clean = images
        .filter((x): x is string => typeof x === 'string')
        .filter((x) => /^data:image\/(png|jpeg|jpg|webp);base64,/.test(x))
        .slice(0, MAX_IMAGES)
      if (clean.some((x) => x.length > MAX_IMAGE_CHARS)) {
        return fail('图片有点大，换一张小一点的')
      }

      const id = randomHex(8)
      await db
        .prepare('INSERT INTO posts (id, user_id, body, created_at) VALUES (?, ?, ?, ?)')
        .bind(id, me.id, text, nowIso())
        .run()
      for (const data of clean) {
        await db
          .prepare('INSERT INTO post_images (id, post_id, data, created_at) VALUES (?, ?, ?, ?)')
          .bind(randomHex(8), id, data, nowIso())
          .run()
      }
      await awardPoints(db, me.id, 'post')
      await grantActionVote(db, me, 'post', id)
      await notifyMentions(db, {
        text,
        actorId: me.id,
        actorName: me.name,
        targetType: 'post',
        targetId: id,
      })
      return ok({ id })
    }

    // 单帖详情（顺便加浏览量）
    const postOne = /^\/posts\/([a-z0-9]+)$/.exec(path)
    if (postOne && method === 'GET') {
      const row = await db
        .prepare(
          `SELECT p.id, p.body, p.created_at, p.views, p.pinned, p.user_id,
                  u.name AS author, u.avatar, u.uid, u.role, u.badge_style,
                  u.title, u.titles, u.shown_titles, u.title_styles, u.avatar_frame
           FROM posts p JOIN users u ON u.id = p.user_id
           WHERE p.id = ? AND p.status = 'published'`,
        )
        .bind(postOne[1])
        .first<Record<string, unknown>>()
      if (!row) return fail('帖子不在了', 404)

      const [, images, likes, liked, following, followsMe] = await Promise.all([
        !me || me.id !== row.user_id
          ? db.prepare('UPDATE posts SET views = views + 1 WHERE id = ?').bind(row.id).run()
          : Promise.resolve(),
        db
          .prepare('SELECT id FROM post_images WHERE post_id = ?')
          .bind(row.id)
          .all<{ id: string }>(),
        db
          .prepare('SELECT COUNT(*) AS n FROM post_likes WHERE post_id = ?')
          .bind(row.id)
          .first<{ n: number }>(),
        me
          ? db
              .prepare('SELECT 1 AS x FROM post_likes WHERE post_id = ? AND user_id = ?')
              .bind(row.id, me.id)
              .first<{ x: number }>()
          : Promise.resolve(null),
        me
          ? db
              .prepare('SELECT 1 AS x FROM follows WHERE follower_id = ? AND followee_id = ?')
              .bind(me.id, row.user_id)
              .first<{ x: number }>()
          : Promise.resolve(null),
        me
          ? db
              .prepare('SELECT 1 AS x FROM follows WHERE follower_id = ? AND followee_id = ? AND hidden = 0')
              .bind(row.user_id, me.id)
              .first<{ x: number }>()
          : Promise.resolve(null),
      ])

      const mentionMap = await mentionProfiles(db, [String(row.body ?? '')])
      return ok({
        post: {
          id: row.id,
          body: row.body,
          createdAt: row.created_at,
          views: Number(row.views ?? 0) + (me && me.id === row.user_id ? 0 : 0),
          author: row.author,
          avatar: (row.avatar as string | null) ?? null,
          uid: formatUid(row.uid as number | null),
          authorId: row.user_id,
          badge: shortBadge(row.role as string, row.uid as number | null),
          badgeKind: badgeKind(row.role as string, row.uid as number | null),
          badgeStyle: (row.badge_style as string | null) ?? null,
          shownTitles: parseShown(row.shown_titles as string | null, row.titles as string | null, row.title as string | null, row.title_expires as string | null),
          titleStyles: parseTitleStyles(row.title_styles as string | null),
          avatarFrame: (row.avatar_frame as string | null) ?? null,
          label:
            parseShown(
              row.shown_titles as string | null,
              row.titles as string | null,
              row.title as string | null,row.title_expires as string | null
            ).join(' · ') || describeUid(row.uid as number | null).label,
          likes: Number(likes?.n ?? 0),
          liked: Boolean(liked),
          following: Boolean(following),
          mutual: Boolean(following && followsMe),
          mine: me?.id === row.user_id,
          mentions: mentionsOf(String(row.body ?? ''), mentionMap),
          images: images.map((i) => i.id),
        },
      })
    }

    // 删帖
    if (postOne && method === 'DELETE') {
      if (!me) return fail('未登录', 401)
      const row = await db
        .prepare('SELECT user_id FROM posts WHERE id = ?')
        .bind(postOne[1])
        .first<{ user_id: string }>()
      if (!row) return fail('帖子不在了', 404)
      const admin = me.role === 'admin' || me.role === 'superadmin'
      if (row.user_id !== me.id && !admin) return fail('只能删自己的帖子', 403)
      await db.prepare('DELETE FROM posts WHERE id = ?').bind(postOne[1]).run()
      await db.prepare('DELETE FROM post_images WHERE post_id = ?').bind(postOne[1]).run()
      await db.prepare('DELETE FROM post_likes WHERE post_id = ?').bind(postOne[1]).run()
      await db
        .prepare("DELETE FROM comments WHERE target_type = 'post' AND target_id = ?")
        .bind(postOne[1])
        .run()
      return ok()
    }

    const pinPost = /^\/posts\/([a-z0-9]+)\/pin$/.exec(path)
    if (pinPost && method === 'POST') {
      if (!me) return fail('未登录', 401)
      if (me.role !== 'admin' && me.role !== 'superadmin') return fail('只有管理员能置顶', 403)
      const body = await readJson(request)
      if (!body) return fail('请求格式不对')
      await db
        .prepare('UPDATE posts SET pinned = ? WHERE id = ?')
        .bind(body.pinned ? 1 : 0, pinPost[1])
        .run()
      return ok()
    }

    // 点赞
    const likePost = /^\/posts\/([a-z0-9]+)\/like$/.exec(path)
    if (likePost && method === 'POST') {
      if (!me) return fail('登录后才能点赞', 401)
      if (tooFast(`plike:${me.id}`, 20, 20_000)) return fail('请勿频繁点击', 429)
      const exists = await db
        .prepare('SELECT 1 AS x FROM posts WHERE id = ?')
        .bind(likePost[1])
        .first<{ x: number }>()
      if (!exists) return fail('帖子不在了', 404)

      const liked = await db
        .prepare('SELECT 1 AS x FROM post_likes WHERE post_id = ? AND user_id = ?')
        .bind(likePost[1], me.id)
        .first<{ x: number }>()
      if (liked) {
        await db
          .prepare('DELETE FROM post_likes WHERE post_id = ? AND user_id = ?')
          .bind(likePost[1], me.id)
          .run()
      } else {
        await db
          .prepare('INSERT INTO post_likes (post_id, user_id, created_at) VALUES (?, ?, ?)')
          .bind(likePost[1], me.id, nowIso())
          .run()
      }
      const count = await db
        .prepare('SELECT COUNT(*) AS n FROM post_likes WHERE post_id = ?')
        .bind(likePost[1])
        .first<{ n: number }>()
      return ok({ liked: !liked, likes: Number(count?.n ?? 0) })
    }

    // 图片
    const mediaOne = /^\/media\/([a-z0-9]+)$/.exec(path)
    if (mediaOne && method === 'GET') {
      const row = await db
        .prepare('SELECT data FROM post_images WHERE id = ?')
        .bind(mediaOne[1])
        .first<{ data: string }>()
      if (!row) return fail('图片不在了', 404)
      const match = /^data:(image\/[a-z]+);base64,(.+)$/.exec(row.data)
      if (!match) return fail('图片格式不对', 500)
      const binary = Uint8Array.from(atob(match[2]), (ch) => ch.charCodeAt(0))
      return new Response(binary, {
        headers: {
          'content-type': match[1],
          'cache-control': 'public, max-age=604800, immutable',
        },
      })
    }

    // 关注
    const followOne = /^\/follows\/([a-z0-9]+)$/.exec(path)
    if (followOne && method === 'POST') {
      if (!me) return fail('登录后才能关注', 401)
      const interaction = interactionDenied(me)
      if (interaction) return interaction
      const targetId = followOne[1]
      if (targetId === me.id) return fail('不能关注自己', 400)
      const target = await db
        .prepare('SELECT id FROM users WHERE id = ?')
        .bind(targetId)
        .first<{ id: string }>()
      if (!target) return fail('找不到这个人', 404)

      const body = await readJson(request)
      const action = String(body?.action ?? '')
      if (action === 'unfollow') {
        await db
          .prepare('DELETE FROM follows WHERE follower_id = ? AND followee_id = ?')
          .bind(me.id, targetId)
          .run()
        return ok({ following: false, mutual: false })
      }

      await db
        .prepare(
          `INSERT INTO follows (follower_id, followee_id, hidden, created_at)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(follower_id, followee_id) DO UPDATE SET hidden = excluded.hidden`,
        )
        .bind(me.id, targetId, isShadowAdmin(me) ? 1 : 0, nowIso())
        .run()
      await awardPoints(db, targetId, 'follow')
      if (!isShadowAdmin(me)) {
        await db
          .prepare(
            `INSERT INTO notifications
               (id, user_id, type, target_type, target_id, actor_name, body, created_at)
             VALUES (?, ?, 'follow', 'user', ?, ?, ?, ?)`,
          )
          .bind(
            randomHex(8),
            targetId,
            String(me.uid ?? ''),
            me.name,
            '点开可以查看 TA 的主页',
            nowIso(),
          )
          .run()
      }
      const followsMe = await db
        .prepare('SELECT 1 AS x FROM follows WHERE follower_id = ? AND followee_id = ? AND hidden = 0')
        .bind(targetId, me.id)
        .first<{ x: number }>()
      return ok({ following: true, mutual: Boolean(followsMe) })
    }

    /* ---------- 评论 ---------- */

    if (path === '/comments' && method === 'GET') {
      const targetType = url.searchParams.get('targetType') ?? ''
      const targetId = url.searchParams.get('targetId') ?? ''
      if (!TARGET_TYPES.has(targetType) || !targetId) return fail('参数不对')

      const rows = await db
        .prepare(
          `SELECT c.id, c.body, c.image, c.created_at, c.user_id, c.parent_id, c.pinned,
                  c.reply_to_name, u.name AS author, u.avatar, u.avatar_frame, u.uid
           FROM comments c JOIN users u ON u.id = c.user_id
           WHERE c.target_type = ? AND c.target_id = ? AND c.status = 'published'
           ORDER BY c.created_at ASC`,
        )
        .bind(targetType, targetId)
        .all<{
          id: string
          body: string
          image: string | null
          created_at: string
          user_id: string
          parent_id: string | null
          pinned: number
          reply_to_name: string | null
          author: string
          avatar: string | null
          avatar_frame: string | null
          uid: number | null
        }>()

      const likes = await db
        .prepare(
          `SELECT r.target_id, COUNT(*) AS n
           FROM reactions r JOIN comments c ON c.id = r.target_id
           WHERE r.target_type = 'comment' AND c.target_type = ? AND c.target_id = ?
           GROUP BY r.target_id`,
        )
        .bind(targetType, targetId)
        .all<{ target_id: string; n: number }>()
      const likeMap = new Map(likes.map((l) => [l.target_id, Number(l.n)]))

      const mineLikes = me
        ? await db
            .prepare(
              `SELECT r.target_id FROM reactions r JOIN comments c ON c.id = r.target_id
               WHERE r.target_type = 'comment' AND r.user_id = ?
                 AND c.target_type = ? AND c.target_id = ?`,
            )
            .bind(me.id, targetType, targetId)
            .all<{ target_id: string }>()
        : []
      const likedSet = new Set(mineLikes.map((r) => r.target_id))
      const mutualSet = me ? await mutualFollowSet(db, me.id) : new Set<string>()
      const mentionMap = await mentionProfiles(db, rows.map((r) => r.body))

      const shape = (r: (typeof rows)[number]) => ({
        id: r.id,
        body: r.body,
        image: r.image ?? null,
        createdAt: r.created_at,
        author: r.author,
        avatar: r.avatar ?? null,
        avatarFrame: (r.avatar_frame as string | null) ?? null,
        uid: formatUid(r.uid),
        mine: me?.id === r.user_id,
        mutual: mutualSet.has(r.user_id),
        mentions: mentionsOf(r.body, mentionMap),
        pinned: r.pinned === 1,
        likes: likeMap.get(r.id) ?? 0,
        liked: likedSet.has(r.id),
        parentId: r.parent_id ?? null,
        replyToName: r.reply_to_name ?? null,
      })

      // 楼中楼：顶层评论带 replies
      const tops = rows.filter((r) => !r.parent_id)
      const repliesByParent = new Map<string, ReturnType<typeof shape>[]>()
      for (const r of rows) {
        if (!r.parent_id) continue
        const list = repliesByParent.get(r.parent_id) ?? []
        list.push(shape(r))
        repliesByParent.set(r.parent_id, list)
      }

      const comments = tops
        .map((r) => ({ ...shape(r), replies: repliesByParent.get(r.id) ?? [] }))
        .sort((a, b) => {
          if (a.pinned !== b.pinned) return a.pinned ? -1 : 1
          return b.createdAt.localeCompare(a.createdAt)
        })

      const moderation = await getSetting(db, 'comment_moderation', 'on')
      return ok({ comments, me: me ?? null, moderation })
    }

    if (path === '/comments' && method === 'POST') {
      if (me && tooFast(`comment:${me.id}`, 5, 60_000)) {
        return fail('请勿频繁点击', 429)
      }
      if (!me) return fail('登录后才能评论', 401)
      if (!me.verified) return fail('需要学校认证才能评论', 403)
      const interaction = interactionDenied(me)
      if (interaction) return interaction
      const body = await readJson(request)
      if (!body) return fail('请求格式不对')
      const targetType = String(body.targetType ?? '')
      const targetId = String(body.targetId ?? '')
      const text = typeof body.body === 'string' ? body.body.trim() : ''
      const picture = commentImageValue(body.image)
      if (!TARGET_TYPES.has(targetType) || !targetId) return fail('参数不对')
      if (picture.error) return fail(picture.error)
      if (text.length === 0 && !picture.image) return fail('说点什么或加张图吧')
      if (text.length > MAX_COMMENT) return fail(`最多 ${MAX_COMMENT} 个字`)

      const moderation = await getSetting(db, 'comment_moderation', 'on')
      const status = moderation === 'on' ? 'pending' : 'published'
      const parentId = typeof body.parentId === 'string' ? body.parentId.trim() : ''
      let rootId: string | null = null
      let replyTo: { user_id: string; name: string } | null = null

      if (parentId) {
        const parent = await db
          .prepare(
            `SELECT c.id, c.parent_id, c.user_id, c.target_type, c.target_id, u.name
             FROM comments c JOIN users u ON u.id = c.user_id
             WHERE c.id = ?`,
          )
          .bind(parentId)
          .first<{
            id: string
            parent_id: string | null
            user_id: string
            target_type: string
            target_id: string
            name: string
          }>()
        if (!parent) return fail('要回复的评论不在了', 404)
        if (parent.target_type !== targetType || parent.target_id !== targetId) {
          return fail('参数不对')
        }
        rootId = parent.parent_id ?? parent.id
        replyTo = { user_id: parent.user_id, name: parent.name }
      }

      const id = randomHex(8)
      await db
        .prepare(
          'INSERT INTO comments (id, target_type, target_id, user_id, body, image, status, parent_id, reply_to_name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        )
        .bind(id, targetType, targetId, me.id, text, picture.image, status, rootId, replyTo?.name ?? null, nowIso())
        .run()
      await awardPoints(db, me.id, 'comment')
      await grantActionVote(db, me, 'comment', id)
      if (status === 'published') {
        await notifyMentions(db, {
          text,
          actorId: me.id,
          actorName: me.name,
          targetType,
          targetId,
        })
      }

      // 回复通知：通知被回复的人（不通知自己）
      if (replyTo && replyTo.user_id !== me.id && !isShadowAdmin(me)) {
        await db
          .prepare(
            `INSERT INTO notifications (id, user_id, type, comment_id, target_type, target_id, actor_name, body, created_at)
             VALUES (?, ?, 'reply', ?, ?, ?, ?, ?, ?)`,
          )
          .bind(
            randomHex(8),
            replyTo.user_id,
            id,
            targetType,
            targetId,
            me.name,
            text.slice(0, 60),
            nowIso(),
          )
          .run()
      }

      return ok({ id, status })
    }

    const deleteComment = /^\/comments\/([a-z0-9]+)$/.exec(path)
    if (deleteComment && method === 'DELETE') {
      if (!me) return fail('未登录', 401)
      const id = deleteComment[1]
      const row = await db
        .prepare('SELECT user_id FROM comments WHERE id = ?')
        .bind(id)
        .first<{ user_id: string }>()
      if (!row) return fail('找不到这条评论', 404)
      if (row.user_id !== me.id && me.role !== 'admin' && me.role !== 'superadmin') {
        return fail('只能删自己的评论', 403)
      }
      await db.prepare('DELETE FROM comments WHERE parent_id = ?').bind(id).run()
      await db.prepare('DELETE FROM comments WHERE id = ?').bind(id).run()
      await db.prepare('DELETE FROM notifications WHERE comment_id = ?').bind(id).run()
      await db
        .prepare("DELETE FROM reactions WHERE target_type = 'comment' AND target_id = ?")
        .bind(id)
        .run()
      return ok()
    }

    const pinComment = /^\/comments\/([a-z0-9]+)\/pin$/.exec(path)
    if (pinComment && method === 'POST') {
      if (!me) return fail('未登录', 401)
      if (me.role !== 'admin' && me.role !== 'superadmin') {
        return fail('只有管理员能置顶', 403)
      }
      const body = await readJson(request)
      if (!body) return fail('请求格式不对')
      const pinned = body.pinned ? 1 : 0
      await db.prepare('UPDATE comments SET pinned = ? WHERE id = ?').bind(pinned, pinComment[1]).run()
      return ok()
    }

    const likeComment = /^\/comments\/([a-z0-9]+)\/like$/.exec(path)
    if (likeComment && method === 'POST') {
      if (!me) return fail('登录后才能点赞', 401)
      const interaction = interactionDenied(me)
      if (interaction) return interaction
      if (tooFast(`clike:${me.id}`, 20, 20_000)) return fail('请勿频繁点击', 429)
      const id = likeComment[1]
      const exists = await db
        .prepare('SELECT 1 AS x FROM comments WHERE id = ?')
        .bind(id)
        .first<{ x: number }>()
      if (!exists) return fail('找不到这条评论', 404)

      const liked = await db
        .prepare(
          "SELECT 1 AS x FROM reactions WHERE user_id = ? AND target_type = 'comment' AND target_id = ?",
        )
        .bind(me.id, id)
        .first<{ x: number }>()

      if (liked) {
        await db
          .prepare(
            "DELETE FROM reactions WHERE user_id = ? AND target_type = 'comment' AND target_id = ?",
          )
          .bind(me.id, id)
          .run()
      } else {
        await db
          .prepare(
            "INSERT INTO reactions (user_id, target_type, target_id, created_at) VALUES (?, 'comment', ?, ?)",
          )
          .bind(me.id, id, nowIso())
          .run()
      }

      const count = await db
        .prepare("SELECT COUNT(*) AS n FROM reactions WHERE target_type = 'comment' AND target_id = ?")
        .bind(id)
        .first<{ n: number }>()
      return ok({ liked: !liked, likes: Number(count?.n ?? 0) })
    }

    /* ---------- 回复通知 ---------- */

    /* ---------- 系统消息 ---------- */

    interface MessageField {
      key: string
      label: string
      type?: string
      placeholder?: string
      required?: boolean
    }

    const parseMessageFields = (raw: unknown): MessageField[] => {
      let value: unknown = raw
      if (typeof raw === 'string') {
        try {
          value = JSON.parse(raw)
        } catch {
          value = []
        }
      }
      if (!Array.isArray(value)) return []
      const fields: MessageField[] = []
      for (const item of value) {
        if (!item || typeof item !== 'object') continue
        const rec = item as Record<string, unknown>
        const key = String(rec.key ?? '').trim()
        const label = String(rec.label ?? '').trim()
        if (!key || !label) continue
        fields.push({
          key: key.slice(0, 40),
          label: label.slice(0, 60),
          type: String(rec.type ?? 'text').slice(0, 20),
          placeholder: rec.placeholder ? String(rec.placeholder).slice(0, 120) : undefined,
          required: rec.required === true,
        })
        if (fields.length >= 20) break
      }
      return fields
    }

    const parseJsonRecord = (raw: unknown): Record<string, unknown> => {
      if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
        return raw as Record<string, unknown>
      }
      if (typeof raw !== 'string') return {}
      try {
        const value = JSON.parse(raw)
        return value && typeof value === 'object' && !Array.isArray(value)
          ? (value as Record<string, unknown>)
          : {}
      } catch {
        return {}
      }
    }

    const answerPairs = (fields: MessageField[], raw: unknown) => {
      const answers = parseJsonRecord(raw)
      return fields.map((f) => ({
        key: f.key,
        label: f.label,
        value: String(answers[f.key] ?? '').slice(0, 4000),
      }))
    }

    const isAdminUser = () => Boolean(me && (me.role === 'superadmin' || me.role === 'admin'))

    // 系统消息选人：只需要昵称和编号，不要求「查看账号」权限
    if (path === '/admin/message-recipients' && method === 'GET') {
      if (!isAdminUser()) return fail('没有权限', 403)
      const rows = await db
        .prepare('SELECT id, name, uid FROM users ORDER BY uid ASC LIMIT 500')
        .all<{ id: string; name: string; uid: number | null }>()
      return ok({
        users: rows.map((u) => ({
          id: u.id,
          name: u.name,
          uid: formatUid(u.uid),
        })),
      })
    }

    if (path === '/admin/messages' && method === 'GET') {
      if (!isAdminUser()) return fail('没有权限', 403)
      // 打开档案时顺手修复历史上“已发送但收件人为空”的消息
      await repairSystemMessageTargets(db)
      const rows = await db
        .prepare(
          `SELECT m.id, m.title, m.status, m.target_type, m.created_at, m.sent_at, m.withdrawn_at,
                  (SELECT COUNT(*) FROM system_message_targets t WHERE t.message_id = m.id) AS total,
                  (SELECT COUNT(*) FROM system_message_targets t WHERE t.message_id = m.id AND t.read_at IS NOT NULL) AS read_count,
                  (SELECT COUNT(*) FROM system_message_targets t WHERE t.message_id = m.id AND t.submitted_at IS NOT NULL) AS submitted
           FROM system_messages m ORDER BY m.created_at DESC LIMIT 100`,
        )
        .all<Record<string, unknown>>()
      return ok({
        messages: (rows ?? []).map((r) => ({
          id: r.id,
          title: r.title,
          status: r.status,
          targetType: r.target_type,
          createdAt: r.created_at,
          sentAt: r.sent_at ?? null,
          withdrawnAt: r.withdrawn_at ?? null,
          total: Number(r.total ?? 0),
          readCount: Number(r.read_count ?? 0),
          submitted: Number(r.submitted ?? 0),
        })),
      })
    }

    const adminMsgDetail = /^\/admin\/messages\/([A-Za-z0-9_]+)$/.exec(path)
    if (adminMsgDetail && method === 'GET') {
      if (!isAdminUser()) return fail('没有权限', 403)
      const row = await db
        .prepare(
          `SELECT m.*,
                  (SELECT COUNT(*) FROM system_message_targets t WHERE t.message_id = m.id) AS total,
                  (SELECT COUNT(*) FROM system_message_targets t WHERE t.message_id = m.id AND t.read_at IS NOT NULL) AS read_count,
                  (SELECT COUNT(*) FROM system_message_targets t WHERE t.message_id = m.id AND t.submitted_at IS NOT NULL) AS submitted
           FROM system_messages m WHERE m.id = ?`,
        )
        .bind(adminMsgDetail[1])
        .first<Record<string, unknown>>()
      if (!row) return fail('找不到这条消息', 404)

      const fields = parseMessageFields(row.fields)

      const recipients = await db
        .prepare(
          `SELECT t.user_id, t.read_at, t.submitted_at, u.name, u.uid, u.avatar
           FROM system_message_targets t LEFT JOIN users u ON u.id = t.user_id
           WHERE t.message_id = ?
           ORDER BY (t.submitted_at IS NULL), t.submitted_at DESC LIMIT 500`,
        )
        .bind(row.id)
        .all<Record<string, unknown>>()

      const responses = await db
        .prepare(
          `SELECT r.user_id, r.data, r.snapshot, r.created_at, r.updated_at,
                  u.name, u.uid, u.avatar
           FROM system_message_responses r LEFT JOIN users u ON u.id = r.user_id
           WHERE r.message_id = ? ORDER BY r.updated_at DESC LIMIT 500`,
        )
        .bind(row.id)
        .all<Record<string, unknown>>()

      const archives = responses.map((r) => {
        const snapshot = parseJsonRecord(r.snapshot)
        const archivedFields = snapshot.fields ? parseMessageFields(snapshot.fields) : fields
        const answersRaw = snapshot.answers ?? r.data
        return {
          userId: r.user_id,
          name: (r.name as string | null) ?? '已注销账号',
          uid: formatUid((r.uid as number | null) ?? null),
          avatar: (r.avatar as string | null) ?? null,
          answers: answerPairs(archivedFields, answersRaw),
          messageTitle: (snapshot.title as string | undefined) ?? (row.title as string),
          messageBody: (snapshot.body as string | undefined) ?? (row.body as string),
          submittedAt: r.created_at,
          updatedAt: r.updated_at,
          sealedAt: r.updated_at,
        }
      })

      return ok({
        message: {
          id: row.id,
          title: row.title,
          body: row.body,
          fields,
          style: row.style,
          signature: row.signature ?? null,
          targetType: row.target_type,
          status: row.status,
          createdAt: row.created_at,
          sentAt: row.sent_at ?? null,
          withdrawnAt: row.withdrawn_at ?? null,
          total: Number(row.total ?? 0),
          readCount: Number(row.read_count ?? 0),
          submitted: Number(row.submitted ?? 0),
        },
        recipients: recipients.map((r) => ({
          userId: r.user_id,
          name: (r.name as string | null) ?? '已注销账号',
          uid: formatUid((r.uid as number | null) ?? null),
          avatar: (r.avatar as string | null) ?? null,
          readAt: r.read_at ?? null,
          submittedAt: r.submitted_at ?? null,
        })),
        archives,
      })
    }

    if (path === '/admin/messages' && method === 'POST') {
      if (!isAdminUser()) return fail('没有权限', 403)
      const body = await readJson(request)
      const title = String(body?.title ?? '').trim().slice(0, 60)
      const text = String(body?.body ?? '').trim().slice(0, 5000)
      if (!title || !text) return fail('标题和内容不能为空')
      const id = `msg_${Date.now().toString(36)}_${randomHex(4)}`
      const ids = Array.isArray(body?.targetIds) ? body!.targetIds : []
      await db
        .prepare(
          `INSERT INTO system_messages (id, title, body, fields, target_type, target_id, target_ids, style, signature, status, created_by, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?)`,
        )
        .bind(
          id,
          title,
          text,
          JSON.stringify(Array.isArray(body?.fields) ? body!.fields : []),
          String(body?.targetType ?? 'all'),
          body?.targetId ? String(body.targetId) : null,
          JSON.stringify(ids),
          String(body?.style ?? 'normal'),
          body?.signature ? String(body.signature).slice(0, 40) : null,
          me!.id,
          nowIso(),
        )
        .run()
      return ok({ id })
    }

    // 系统消息批量操作：发送草稿 / 撤回 / 删除已撤回档案
    if (path === '/admin/messages/batch' && method === 'POST') {
      if (!isAdminUser()) return fail('没有权限', 403)
      const body = await readJson(request)
      const action = String(body?.action ?? '')
      if (!['send', 'withdraw', 'delete'].includes(action)) return fail('参数不对')
      const rawIds = Array.isArray(body?.ids) ? body!.ids : []
      const ids = [
        ...new Set(
          rawIds
            .filter((id): id is string => typeof id === 'string')
            .map((id) => id.trim())
            .filter(Boolean),
        ),
      ].slice(0, 100)
      if (ids.length === 0) return fail('请选择要操作的消息')

      let done = 0
      let failed = 0
      const errors: string[] = []
      for (const id of ids) {
        const row = await db
          .prepare('SELECT id, status FROM system_messages WHERE id = ?')
          .bind(id)
          .first<{ id: string; status: string }>()
        if (!row) {
          failed += 1
          errors.push('有一条消息已经不存在')
          continue
        }
        if (action === 'delete') {
          if (row.status !== 'withdrawn') {
            failed += 1
            errors.push('只能删除已撤回的消息')
            continue
          }
          await deleteSystemMessageCascade(db, id)
          done += 1
          continue
        }
        if (action === 'withdraw') {
          if (row.status !== 'sent') {
            failed += 1
            errors.push('只能撤回已发送的消息')
            continue
          }
          await db
            .prepare(`UPDATE system_messages SET status = 'withdrawn', withdrawn_at = ? WHERE id = ?`)
            .bind(nowIso(), id)
            .run()
          done += 1
          continue
        }
        if (row.status !== 'draft') {
          failed += 1
          errors.push('只能发送草稿')
          continue
        }
        const result = await dispatchSystemMessage(db, id)
        if ('error' in result) {
          failed += 1
          errors.push(result.error)
        } else {
          done += 1
        }
      }
      return ok({ done, failed, errors: errors.slice(0, 5) })
    }

    const adminMsgDelete = /^\/admin\/messages\/([A-Za-z0-9_]+)$/.exec(path)
    if (adminMsgDelete && method === 'DELETE') {
      if (!isAdminUser()) return fail('没有权限', 403)
      const row = await db
        .prepare('SELECT id, status FROM system_messages WHERE id = ?')
        .bind(adminMsgDelete[1])
        .first<{ id: string; status: string }>()
      if (!row) return fail('消息不在了', 404)
      if (row.status !== 'withdrawn') return fail('请先撤回这条消息，再删除档案')
      await deleteSystemMessageCascade(db, row.id)
      return ok()
    }

    const adminMsg = path.match(/^\/admin\/messages\/([A-Za-z0-9_]+)(\/send|\/withdraw)?$/)
    if (adminMsg && method === 'POST') {
      if (!isAdminUser()) return fail('没有权限', 403)
      const id = adminMsg[1]
      const action = adminMsg[2]
      const msg = await db
        .prepare('SELECT id, status, target_type, target_id FROM system_messages WHERE id = ?')
        .bind(id)
        .first<{ id: string; status: string; target_type: string; target_id: string | null }>()
      if (!msg) return fail('找不到这条消息', 404)

      if (action === '/withdraw') {
        await db
          .prepare(`UPDATE system_messages SET status = 'withdrawn', withdrawn_at = ? WHERE id = ?`)
          .bind(nowIso(), id)
          .run()
        return ok()
      }

      const result = await dispatchSystemMessage(db, id)
      if ('error' in result) return fail(result.error, 400)
      return ok(result)
    }

    // 系统消息附件：管理员发布时上传 / 用户填写时上传
    const msgFile = path.match(/^\/messages\/([A-Za-z0-9_]+)\/files$/)
    if (msgFile && method === 'POST') {
      if (!me) return fail('未登录', 401)
      const mid = msgFile[1]
      const body = await readJson(request)
      const name = String(body?.name ?? '').slice(0, 120)
      const mime = String(body?.mime ?? 'application/octet-stream').slice(0, 80)
      const content = String(body?.content ?? '')
      if (!name || !content) return fail('文件内容为空')
      const raw = Buffer.from(content, 'base64')
      if (raw.length > 1_000_000) return fail('文件超过 1MB')
      const fid = `f_${Date.now().toString(36)}`
      await db
        .prepare(
          `INSERT INTO system_message_files (id, message_id, user_id, field_key, name, mime, size, content, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(fid, mid, me.id, String(body?.field ?? ''), name, mime, raw.length, content, nowIso())
        .run()
      return ok({ id: fid })
    }

    const fileGet = path.match(/^\/messages\/files\/([A-Za-z0-9_]+)$/)
    if (fileGet && method === 'GET') {
      if (!me) return fail('未登录', 401)
      const row = await db
        .prepare('SELECT id, user_id, name, mime, content FROM system_message_files WHERE id = ?')
        .bind(fileGet[1])
        .first<{ id: string; user_id: string | null; name: string; mime: string; content: string }>()
      if (!row) return fail('找不到文件', 404)
      const admin = me.role === 'superadmin' || me.role === 'admin'
      if (!admin && row.user_id !== me.id) return fail('没有权限', 403)
      return ok({ name: row.name, mime: row.mime, content: row.content })
    }

    if (path === '/me/messages' && method === 'GET') {
      if (!me) return fail('未登录', 401)
      const [rows, responses] = await Promise.all([
        db
          .prepare(
            `SELECT m.id, m.title, m.body, m.fields, m.style, m.signature, m.status, m.sent_at, m.withdrawn_at,
                    t.read_at, t.submitted_at
             FROM system_message_targets t JOIN system_messages m ON m.id = t.message_id
             WHERE t.user_id = ? AND m.status = 'sent'
             ORDER BY m.sent_at DESC LIMIT 100`,
          )
          .bind(me.id)
          .all<Record<string, unknown>>(),
        db
          .prepare(
            `SELECT message_id, data, snapshot, created_at, updated_at
             FROM system_message_responses WHERE user_id = ?`,
          )
          .bind(me.id)
          .all<Record<string, unknown>>(),
      ])
      const responseMap = new Map(responses.map((r) => [String(r.message_id), r]))

      const messages = rows.map((row) => {
        const fields = parseMessageFields(row.fields)
        const stored = responseMap.get(String(row.id))
        const snapshot = parseJsonRecord(stored?.snapshot)
        const answersRaw = snapshot.answers ?? stored?.data
        const submittedAt = String(row.submitted_at ?? stored?.updated_at ?? '')
        const canEdit =
          Boolean(submittedAt) &&
          Date.now() - new Date(submittedAt).getTime() <= 7 * 86400_000
        return {
          id: row.id,
          title: row.title,
          body: row.body,
          fields,
          style: row.style,
          signature: row.signature ?? null,
          sentAt: row.sent_at,
          read: Boolean(row.read_at),
          readAt: row.read_at ?? null,
          response: stored
            ? {
                answers: answerPairs(fields, answersRaw),
                submittedAt,
                updatedAt: stored.updated_at,
                canEdit,
              }
            : null,
        }
      })

      return ok({
        messages,
        unread: messages.filter((m) => !m.read).length,
      })
    }

    if (path.startsWith('/me/messages/') && method === 'POST' && path.endsWith('/read')) {
      if (!me) return fail('未登录', 401)
      const id = path.split('/')[3]
      await db
        .prepare(`UPDATE system_message_targets SET read_at = COALESCE(read_at, ?) WHERE message_id = ? AND user_id = ?`)
        .bind(nowIso(), id, me.id)
        .run()
      return ok()
    }

    if (path.startsWith('/me/messages/') && method === 'POST' && path.endsWith('/submit')) {
      if (!me) return fail('未登录', 401)
      const id = path.split('/')[3]
      const body = await readJson(request)
      const target = await db
        .prepare('SELECT submitted_at, read_at FROM system_message_targets WHERE message_id = ? AND user_id = ?')
        .bind(id, me.id)
        .first<{ submitted_at: string | null; read_at: string | null }>()
      if (!target) return fail('没有收到这条消息', 404)

      const msg = await db
        .prepare(
          `SELECT id, title, body, fields, style, signature, sent_at
           FROM system_messages WHERE id = ?`,
        )
        .bind(id)
        .first<{
          id: string
          title: string
          body: string
          fields: string
          style: string
          signature: string | null
          sent_at: string | null
        }>()
      if (!msg) return fail('找不到这条消息', 404)

      const fields = parseMessageFields(msg.fields)
      const rawAnswers = parseJsonRecord(body?.data)
      const answers: Record<string, string> = {}
      for (const field of fields) {
        const value = typeof rawAnswers[field.key] === 'string'
          ? String(rawAnswers[field.key]).trim().slice(0, 2000)
          : ''
        if (field.required && !value) return fail(`请填写「${field.label}」`)
        if (value) answers[field.key] = value
      }

      const now = nowIso()
      if (target.submitted_at) {
        const elapsed = Date.now() - new Date(target.submitted_at).getTime()
        if (elapsed > 7 * 86400_000) return fail('已超过 7 天，不能再修改', 403)
      }

      // 档案袋：连同当时的消息全文一起封存，之后随时可以调出来看
      const snapshot = JSON.stringify({
        title: msg.title,
        body: msg.body,
        fields,
        style: msg.style,
        signature: msg.signature,
        sentAt: msg.sent_at,
        answers,
        submittedAt: now,
      })

      await db
        .prepare('DELETE FROM system_message_responses WHERE message_id = ? AND user_id = ?')
        .bind(id, me.id)
        .run()
      await db
        .prepare(
          `INSERT INTO system_message_responses (id, message_id, user_id, data, snapshot, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          `res_${Date.now().toString(36)}`,
          id,
          me.id,
          JSON.stringify(answers),
          snapshot,
          now,
          now,
        )
        .run()
      await db
        .prepare(
          `UPDATE system_message_targets SET submitted_at = COALESCE(submitted_at, ?), read_at = COALESCE(read_at, ?)
           WHERE message_id = ? AND user_id = ?`,
        )
        .bind(now, now, id, me.id)
        .run()
      return ok({
        response: {
          answers: answerPairs(fields, answers),
          submittedAt: now,
          updatedAt: now,
        },
      })
    }

    if (path === '/notifications' && method === 'GET') {
      if (!me) return fail('未登录', 401)
      const [rows, systemUnread] = await Promise.all([
        db
          .prepare(
            `SELECT id, type, comment_id, target_type, target_id, actor_name, body,
                    category, created_at, read_at
             FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 50`,
          )
          .bind(me.id)
          .all<{
            id: string
            type: string
            comment_id: string | null
            target_type: string | null
            target_id: string | null
            actor_name: string | null
            body: string | null
            category: string | null
            created_at: string
            read_at: string | null
          }>(),
        db
          .prepare(
            `SELECT COUNT(*) AS n FROM system_message_targets t
             JOIN system_messages m ON m.id = t.message_id
             WHERE t.user_id = ? AND t.read_at IS NULL AND m.status = 'sent'`,
          )
          .bind(me.id)
          .first<{ n: number }>(),
      ])
      return ok({
        notifications: rows.map((r) => ({
          category: r.category ?? 'social',
          id: r.id,
          type: r.type,
          commentId: r.comment_id,
          targetType: r.target_type,
          targetId: r.target_id,
          actorName: r.actor_name ?? '',
          body: r.body ?? '',
          createdAt: r.created_at,
          read: Boolean(r.read_at),
        })),
        unread: rows.filter((r) => !r.read_at).length,
        systemUnread: Number(systemUnread?.n ?? 0),
      })
    }

    const notificationRead = /^\/notifications\/([a-z0-9]+)\/read$/.exec(path)
    if (notificationRead && method === 'POST') {
      if (!me) return fail('未登录', 401)
      await db
        .prepare('UPDATE notifications SET read_at = ? WHERE id = ? AND user_id = ? AND read_at IS NULL')
        .bind(nowIso(), notificationRead[1], me.id)
        .run()
      return ok()
    }

    if (path === '/notifications/read' && method === 'POST') {
      if (!me) return fail('未登录', 401)
      await db
        .prepare('UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL')
        .bind(nowIso(), me.id)
        .run()
      return ok()
    }

    /* ---------- 点赞 ---------- */

    if (path === '/reactions' && method === 'GET') {
      const targetType = url.searchParams.get('targetType') ?? ''
      const targetId = url.searchParams.get('targetId') ?? ''
      if (!TARGET_TYPES.has(targetType) || !targetId) return fail('参数不对')
      const countRow = await db
        .prepare(
          'SELECT COUNT(*) AS n FROM reactions WHERE target_type = ? AND target_id = ?',
        )
        .bind(targetType, targetId)
        .first<{ n: number }>()
      let mine = false
      if (me) {
        const row = await db
          .prepare(
            'SELECT 1 AS x FROM reactions WHERE user_id = ? AND target_type = ? AND target_id = ?',
          )
          .bind(me.id, targetType, targetId)
          .first<{ x: number }>()
        mine = !!row
      }
      return ok({ count: Number(countRow?.n ?? 0), mine })
    }

    if (path === '/reactions/toggle' && method === 'POST') {
      if (!me) return fail('登录后才能点赞', 401)
      const interaction = interactionDenied(me)
      if (interaction) return interaction
      if (tooFast(`like:${me.id}`, 12, 20_000)) {
        return fail('请勿频繁点击', 429)
      }
      const body = await readJson(request)
      if (!body) return fail('请求格式不对')
      const targetType = String(body.targetType ?? '')
      const targetId = String(body.targetId ?? '')
      if (!TARGET_TYPES.has(targetType) || !targetId) return fail('参数不对')

      const existing = await db
        .prepare(
          'SELECT 1 AS x FROM reactions WHERE user_id = ? AND target_type = ? AND target_id = ?',
        )
        .bind(me.id, targetType, targetId)
        .first<{ x: number }>()

      if (existing) {
        await db
          .prepare(
            'DELETE FROM reactions WHERE user_id = ? AND target_type = ? AND target_id = ?',
          )
          .bind(me.id, targetType, targetId)
          .run()
      } else {
        await db
          .prepare(
            'INSERT INTO reactions (user_id, target_type, target_id, created_at) VALUES (?, ?, ?, ?)',
          )
          .bind(me.id, targetType, targetId, nowIso())
          .run()
      }

      const countRow = await db
        .prepare(
          'SELECT COUNT(*) AS n FROM reactions WHERE target_type = ? AND target_id = ?',
        )
        .bind(targetType, targetId)
        .first<{ n: number }>()

      // 点赞后给作者发通知（不通知自己）
      if (!existing) {
        let ownerId: string | null = null
        if (targetType === 'post') {
          const post = await db
            .prepare('SELECT user_id FROM posts WHERE id = ?')
            .bind(targetId)
            .first<{ user_id: string }>()
          ownerId = post?.user_id ?? null
        } else if (targetType === 'comment') {
          const row = await db
            .prepare('SELECT user_id FROM comments WHERE id = ?')
            .bind(targetId)
            .first<{ user_id: string }>()
          ownerId = row?.user_id ?? null
        }
        if (ownerId && ownerId !== me.id && !isShadowAdmin(me)) {
          await db
            .prepare(
              `INSERT INTO notifications (id, user_id, type, target_type, target_id, actor_name, body, category, created_at)
               VALUES (?, ?, 'like', ?, ?, ?, ?, 'social', ?)`,
            )
            .bind(
              randomHex(8),
              ownerId,
              targetType,
              targetId,
              me.name,
              targetType === 'post' ? '赞了你的帖子' : '赞了你的评论',
              nowIso(),
            )
            .run()
        }
      }

      return ok({ active: !existing, count: Number(countRow?.n ?? 0) })
    }

    /* ---------- 积分商城 ---------- */

    if (path === '/store' && method === 'GET') {
      if (!me) return fail('未登录', 401)
      const [products, mine, stat] = await Promise.all([
        db
          .prepare(
            `SELECT id, title, description, price, currency, kind, value, duration_days, image
             FROM products WHERE active = 1 ORDER BY sort ASC, price ASC`,
          )
          .all<{
            id: string
            title: string
            description: string | null
            price: number
            currency: string
            kind: string
            value: string | null
            duration_days: number
            image: string | null
          }>(),
        db
          .prepare(
            `SELECT id, product_id, title, kind, value, created_at, expires_at
             FROM purchases WHERE user_id = ? AND (expires_at IS NULL OR expires_at > ?)
             ORDER BY created_at DESC LIMIT 50`,
          )
          .bind(me.id, nowIso())
          .all<{
            id: string
            product_id: string
            title: string
            kind: string
            value: string | null
            created_at: string
            expires_at: string | null
          }>(),
        db
          .prepare('SELECT points, member_points FROM user_stats WHERE user_id = ?')
          .bind(me.id)
          .first<{ points: number; member_points: number }>(),
      ])

      return ok({
        points: numberOf(stat?.points, 0),
        memberPoints: numberOf(stat?.member_points, 0),
        exchangeRate: Math.max(1, Math.floor(Number(await getSetting(db, 'member_exchange_rate', '10')) || 10)),
        products: products.map((p) => ({
          id: p.id,
          title: p.title,
          description: p.description ?? '',
          price: p.price,
          currency: p.currency,
          kind: p.kind,
          value: p.value,
          durationDays: p.duration_days,
          image: p.image ?? null,
        })),
        mine: mine.map((m) => ({
          id: m.id,
          productId: m.product_id,
          title: m.title,
          kind: m.kind,
          value: m.value,
          createdAt: m.created_at,
          expiresAt: m.expires_at,
        })),
        equipped: {
          avatarFrame: me.avatarFrame ?? null,
          badgeStyle: me.badgeStyle ?? null,
          plates: me.plates ?? [],
        },
      })
    }

    if (path === '/store/exchange' && method === 'POST') {
      if (!me) return fail('未登录', 401)
      const body = await readJson(request)
      const amount = Math.floor(Number(body?.amount ?? 0))
      if (!Number.isFinite(amount) || amount < 1) return fail('兑换数量必须是正整数', 400)
      if (amount > 1000000) return fail('一次兑换太多了', 400)
      const rate = Math.max(1, Math.floor(Number(await getSetting(db, 'member_exchange_rate', '10')) || 10))
      const spent = await db
        .prepare(
          'UPDATE user_stats SET member_points = member_points - ?, points = points + ?, updated_at = ? WHERE user_id = ? AND member_points >= ?',
        )
        .bind(amount, amount * rate, nowIso(), me.id, amount)
        .run()
      if (spent.changes === 0) return fail('会员积分不够', 400)
      const after = await db
        .prepare('SELECT points, member_points FROM user_stats WHERE user_id = ?')
        .bind(me.id)
        .first<{ points: number; member_points: number }>()
      return ok({
        rate,
        exchanged: amount,
        addedPoints: amount * rate,
        points: numberOf(after?.points, 0),
        memberPoints: numberOf(after?.member_points, 0),
      })
    }

    if (path === '/store/buy' && method === 'POST') {
      if (!me) return fail('未登录', 401)
      const body = await readJson(request)
      const productId = String(body?.productId ?? '')
      const product = await db
        .prepare('SELECT * FROM products WHERE id = ? AND active = 1')
        .bind(productId)
        .first<{
          id: string
          title: string
          price: number
          currency: string
          kind: string
          value: string | null
          duration_days: number
        }>()
      if (!product) return fail('这个商品已经下架了', 404)

      const stat = await db
        .prepare('SELECT points, member_points FROM user_stats WHERE user_id = ?')
        .bind(me.id)
        .first<{ points: number; member_points: number }>()
      const balance =
        product.currency === 'member'
          ? numberOf(stat?.member_points, 0)
          : numberOf(stat?.points, 0)
      if (balance < product.price) {
        return fail(product.currency === 'member' ? '会员积分不够' : '积分不够', 400)
      }

      const column = product.currency === 'member' ? 'member_points' : 'points'
      await db
        .prepare(
          `UPDATE user_stats SET ${column} = ${column} - ?, updated_at = ? WHERE user_id = ?`,
        )
        .bind(product.price, nowIso(), me.id)
        .run()

      const id = randomHex(8)
      const expires =
        product.duration_days > 0
          ? new Date(Date.now() + product.duration_days * 86400_000).toISOString()
          : null
      await db
        .prepare(
          `INSERT INTO purchases (id, user_id, product_id, title, kind, value, created_at, expires_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(id, me.id, product.id, product.title, product.kind, product.value, nowIso(), expires)
        .run()

      return ok({ id, balance: balance - product.price })
    }

    if (path === '/store/equip' && method === 'POST') {
      if (!me) return fail('未登录', 401)
      const body = await readJson(request)
      const purchaseId = String(body?.purchaseId ?? '')
      const purchase = await db
        .prepare('SELECT * FROM purchases WHERE id = ? AND user_id = ?')
        .bind(purchaseId, me.id)
        .first<{ kind: string; value: string | null; expires_at: string | null }>()
      if (!purchase) return fail('找不到这个物品', 404)
      if (purchase.expires_at && new Date(purchase.expires_at).getTime() < Date.now()) {
        return fail('这个物品已经过期了', 400)
      }
      if (purchase.kind === 'avatar_frame') {
        const unequip = body?.unequip === true
        await db
          .prepare('UPDATE users SET avatar_frame = ? WHERE id = ?')
          .bind(unequip ? null : purchase.value, me.id)
          .run()
        return ok({ equipped: unequip ? 'none' : 'avatarFrame' })
      }
      if (purchase.kind === 'nameplate') {
        const plates = new Set(me.plates ?? [])
        if (body?.unequip === true && purchase.value) plates.delete(purchase.value)
        else if (purchase.value) plates.add(purchase.value)
        await db
          .prepare('UPDATE users SET plates = ? WHERE id = ?')
          .bind(JSON.stringify([...plates]), me.id)
          .run()
        return ok({ equipped: 'plates' })
      }
      return fail('这个物品不能装备')
    }

    /* ---------- 书架 ---------- */

    // 自定义封面图片（公开）
    const coverOne = /^\/novel-covers\/([a-z0-9]+)$/.exec(path)
    if (coverOne && method === 'GET') {
      const row = await db
        .prepare('SELECT cover_key FROM novels WHERE id = ?')
        .bind(coverOne[1])
        .first<{ cover_key: string | null }>()
      if (!row?.cover_key) return fail('没有自定义封面', 404)
      const file = await pickStorage(db).get(row.cover_key)
      if (!file) return fail('封面不在了', 404)
      return new Response(file.data as unknown as BodyInit, {
        headers: {
          'content-type': file.mime,
          'cache-control': 'public, max-age=604800',
        },
      })
    }

    // 作品列表：只出已发布，且按 visibility 过滤
    if (path === '/novels' && method === 'GET') {
      const limit = Math.min(50, Math.max(1, Number(url.searchParams.get('limit')) || 20))
      const offset = Math.max(0, Number(url.searchParams.get('offset')) || 0)
      const sort = url.searchParams.get('sort') ?? 'latest'
      const category = (url.searchParams.get('category') ?? '').trim().slice(0, 20)
      const q = (url.searchParams.get('q') ?? '').trim().slice(0, NOVEL_TITLE_MAX)
      const viewerCanSeeVerified =
        me && (me.verified || me.role === 'admin' || me.role === 'superadmin') ? 1 : 0

      const where = ["n.status = 'published'", "(n.visibility = 'public' OR ? = 1)"]
      const params: unknown[] = [viewerCanSeeVerified]
      if (category) {
        where.push("COALESCE(NULLIF(n.category, ''), '其他') = ?")
        params.push(category)
      }
      if (q) {
        where.push('n.title LIKE ?')
        params.push(`%${q.replace(/[%_]/g, '')}%`)
      }
      params.push(limit, offset)

      const order =
        sort === 'hot'
          ? 'likes DESC, n.published_at DESC'
          : sort === 'updated'
            ? 'n.updated_at DESC'
            : 'n.published_at DESC'

      const rows = await db
        .prepare(
          `SELECT n.*, u.name AS author, u.avatar, u.uid,
                  (SELECT COUNT(*) FROM novel_likes l WHERE l.novel_id = n.id) AS likes,
                  (SELECT COUNT(*) FROM novel_favorites f WHERE f.novel_id = n.id) AS favorites,
                  (SELECT COUNT(*) FROM novel_chapters c
                     WHERE c.novel_id = n.id AND c.status = 'published') AS chapter_count
           FROM novels n JOIN users u ON u.id = n.author_id
           WHERE ${where.join(' AND ')}
           ORDER BY ${order}
           LIMIT ? OFFSET ?`,
        )
        .bind(...params)
        .all<NovelRow>()

      return ok({ novels: rows.map(shapeNovel) })
    }

    // 新建作品（草稿）
    if (path === '/novels' && method === 'POST') {
      if (!me) return fail('登录后才能创作', 401)
      if (!canWriteBooks(me)) return fail('需要认证密钥注册后才能创作', 403)
      const body = await readJson(request)
      if (!body) return fail('请求格式不对')
      const title = typeof body.title === 'string' ? body.title.trim() : ''
      if (!title) return fail('给作品起个名字吧')
      if (title.length > NOVEL_TITLE_MAX) return fail(`书名最多 ${NOVEL_TITLE_MAX} 个字`)
      const intro = typeof body.intro === 'string' ? body.intro.trim() : ''
      if (intro.length > NOVEL_INTRO_MAX) return fail(`简介最多 ${NOVEL_INTRO_MAX} 个字`)
      const visibility = body.visibility === 'verified' ? 'verified' : 'public'
      const tags = cleanTags(body.tags)
      const coverSeed =
        typeof body.coverSeed === 'string' && body.coverSeed.trim()
          ? body.coverSeed.trim().slice(0, 120)
          : title
      const uploadMode = body.uploadMode === 'book' ? 'book' : 'chapter'
      const id = randomHex(8)
      const at = nowIso()
      await db
        .prepare(
          `INSERT INTO novels
             (id, author_id, title, intro, cover_seed, tags, visibility, status,
              review_note, word_count, upload_mode, created_at, updated_at, published_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'draft', NULL, 0, ?, ?, ?, NULL)`,
        )
        .bind(id, me.id, title, intro, coverSeed, JSON.stringify(tags), visibility, uploadMode, at, at)
        .run()
      return ok({ id })
    }

    // 我的创作
    if (path === '/me/novels' && method === 'GET') {
      if (!me) return fail('未登录', 401)
      const rows = await db
        .prepare(
          `SELECT n.*,
                  (SELECT COUNT(*) FROM novel_likes l WHERE l.novel_id = n.id) AS likes,
                  (SELECT COUNT(*) FROM novel_favorites f WHERE f.novel_id = n.id) AS favorites,
                  (SELECT COUNT(*) FROM novel_chapters c WHERE c.novel_id = n.id) AS chapter_count,
                  (SELECT COUNT(*) FROM novel_chapters c
                     WHERE c.novel_id = n.id AND c.status = 'published') AS published_count
           FROM novels n WHERE n.author_id = ?
           ORDER BY n.updated_at DESC LIMIT 100`,
        )
        .bind(me.id)
        .all<NovelRow>()
      return ok({ novels: rows.map(shapeNovel) })
    }

    // 我的收藏
    if (path === '/me/novels/favorites' && method === 'GET') {
      if (!me) return fail('未登录', 401)
      const rows = await db
        .prepare(
          `SELECT n.*, u.name AS author, u.avatar, u.uid, f.created_at AS favorited_at,
                  (SELECT COUNT(*) FROM novel_likes l WHERE l.novel_id = n.id) AS likes,
                  (SELECT COUNT(*) FROM novel_favorites ff WHERE ff.novel_id = n.id) AS favorites,
                  (SELECT COUNT(*) FROM novel_chapters c
                     WHERE c.novel_id = n.id AND c.status = 'published') AS chapter_count
           FROM novel_favorites f
           JOIN novels n ON n.id = f.novel_id
           JOIN users u ON u.id = n.author_id
           WHERE f.user_id = ?
           ORDER BY f.created_at DESC LIMIT 100`,
        )
        .bind(me.id)
        .all<NovelRow & { favorited_at: string }>()
      const list = rows
        .filter((r) => canReadNovel(me, r))
        .map((r) => ({ ...shapeNovel(r), favoritedAt: r.favorited_at }))
      return ok({ novels: list })
    }

    // 阅读进度：继续阅读
    if (path === '/me/novels/progress' && method === 'GET') {
      if (!me) return fail('未登录', 401)
      const rows = await db
        .prepare(
          `SELECT p.novel_id, p.chapter_id, p.percent, p.updated_at,
                  n.title AS novel_title, n.visibility, n.status, n.author_id,
                  n.cover_seed, n.cover_key, n.tags, n.word_count, n.upload_mode, n.created_at,
                  n.updated_at AS novel_updated_at, n.published_at,
                  c.title AS chapter_title, c.sort AS chapter_sort,
                  u.name AS author, u.avatar, u.uid
           FROM novel_progress p
           JOIN novels n ON n.id = p.novel_id
           LEFT JOIN novel_chapters c ON c.id = p.chapter_id
           JOIN users u ON u.id = n.author_id
           WHERE p.user_id = ?
           ORDER BY p.updated_at DESC LIMIT 50`,
        )
        .bind(me.id)
        .all<Record<string, unknown>>()
      const items = rows
        .filter((r) =>
          canReadNovel(me, {
            author_id: String(r.author_id),
            status: String(r.status),
            visibility: String(r.visibility),
          }),
        )
        .map((r) => ({
          novelId: r.novel_id,
          novelTitle: r.novel_title,
          coverSeed: (r.cover_seed as string | null) ?? null,
          hasCover: Boolean(r.cover_key),
          coverVersion: r.cover_key ? String(r.novel_updated_at ?? '') : null,
          tags: parseTags((r.tags as string | null) ?? null),
          author: r.author,
          avatar: (r.avatar as string | null) ?? null,
          uid: formatUid((r.uid as number | null) ?? null),
          chapterId: r.chapter_id,
          chapterTitle: (r.chapter_title as string | null) ?? null,
          chapterSort: Number(r.chapter_sort ?? 0),
          percent: Number(r.percent ?? 0),
          updatedAt: r.updated_at,
        }))
      return ok({ items })
    }

    // 作品详情 + 目录
    const novelOne = /^\/novels\/([a-z0-9]+)$/.exec(path)
    if (novelOne && method === 'GET') {
      const row = await db
        .prepare(
          `SELECT n.*, u.name AS author, u.avatar, u.uid,
                  (SELECT COUNT(*) FROM novel_likes l WHERE l.novel_id = n.id) AS likes,
                  (SELECT COUNT(*) FROM novel_favorites f WHERE f.novel_id = n.id) AS favorites,
                  (SELECT COUNT(*) FROM novel_chapters c WHERE c.novel_id = n.id) AS chapter_count,
                  (SELECT COUNT(*) FROM novel_chapters c
                     WHERE c.novel_id = n.id AND c.status = 'published') AS published_count
           FROM novels n JOIN users u ON u.id = n.author_id
           WHERE n.id = ?`,
        )
        .bind(novelOne[1])
        .first<NovelRow>()
      if (!row) return fail('作品不在了', 404)

      const owner =
        Boolean(me) &&
        (me!.id === row.author_id || me!.role === 'admin' || me!.role === 'superadmin')
      if (!owner && row.status !== 'published') return fail('作品不在了', 404)
      if (!owner && row.visibility === 'verified' && !me?.verified) {
        return me ? fail('这本作品仅认证成员可读', 403) : fail('登录并完成认证后才能阅读', 401)
      }

      // 作者和管理员查看自己的作品不增加浏览量
      if (!me || (me.id !== row.author_id && me.role !== 'admin' && me.role !== 'superadmin')) {
        await db.prepare('UPDATE novels SET views = COALESCE(views, 0) + 1 WHERE id = ?').bind(row.id).run()
        row.views = Number(row.views ?? 0) + 1
      }

      const [chapters, liked, favorited, progress] = await Promise.all([
        db
          .prepare(
            `SELECT ${NOVEL_CHAPTER_SELECT} FROM novel_chapters WHERE novel_id = ?
             ${owner ? '' : "AND status = 'published'"}
             ORDER BY sort ASC, created_at ASC`,
          )
          .bind(row.id)
          .all<Parameters<typeof shapeChapter>[0]>(),
        me
          ? db
              .prepare('SELECT 1 AS x FROM novel_likes WHERE novel_id = ? AND user_id = ?')
              .bind(row.id, me.id)
              .first<{ x: number }>()
          : Promise.resolve(null),
        me
          ? db
              .prepare('SELECT 1 AS x FROM novel_favorites WHERE novel_id = ? AND user_id = ?')
              .bind(row.id, me.id)
              .first<{ x: number }>()
          : Promise.resolve(null),
        me
          ? db
              .prepare(
                'SELECT chapter_id, percent, updated_at FROM novel_progress WHERE user_id = ? AND novel_id = ?',
              )
              .bind(me.id, row.id)
              .first<{ chapter_id: string; percent: number; updated_at: string }>()
          : Promise.resolve(null),
      ])

      return ok({
        novel: shapeNovel(row),
        chapters: chapters.map((c) => shapeChapter(c)),
        liked: Boolean(liked),
        favorited: Boolean(favorited),
        owner,
        progress: progress
          ? {
              chapterId: progress.chapter_id,
              percent: Number(progress.percent ?? 0),
              updatedAt: progress.updated_at,
            }
          : null,
      })
    }

    const coverUpload = /^\/novels\/([a-z0-9]+)\/cover$/.exec(path)
    if (coverUpload && (method === 'POST' || method === 'DELETE')) {
      if (!me) return fail('未登录', 401)
      const novel = await db
        .prepare('SELECT author_id, cover_key FROM novels WHERE id = ?')
        .bind(coverUpload[1])
        .first<{ author_id: string; cover_key: string | null }>()
      if (!novel) return fail('作品不在了', 404)
      if (novel.author_id !== me.id && me.role !== 'admin' && me.role !== 'superadmin') {
        return fail('只能改自己的作品封面', 403)
      }
      const storage = pickStorage(db)
      const key = `novel-cover:${coverUpload[1]}`

      if (method === 'DELETE') {
        if (novel.cover_key) await storage.delete(novel.cover_key)
        await db
          .prepare('UPDATE novels SET cover_key = NULL, updated_at = ? WHERE id = ?')
          .bind(nowIso(), coverUpload[1])
          .run()
        return ok({ hasCover: false })
      }

      const body = await readJson(request)
      if (!body) return fail('请求格式不对')
      const mime = String(body.mime ?? '').toLowerCase()
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(mime)) {
        return fail('封面只支持 JPG、PNG 或 WebP')
      }
      const content = String(body.content ?? '')
      if (!content) return fail('封面内容为空')
      const raw = Buffer.from(content, 'base64')
      if (raw.length === 0) return fail('封面内容为空')
      if (raw.length > 1_000_000) return fail('封面超过 1MB')
      const name = String(body.name ?? 'cover').slice(0, 80)
      await storage.put({ key, data: raw, mime, name })
      await db
        .prepare('UPDATE novels SET cover_key = ?, updated_at = ? WHERE id = ?')
        .bind(key, nowIso(), coverUpload[1])
        .run()
      return ok({ hasCover: true })
    }

    // 修改作品信息
    if (novelOne && method === 'PUT') {
      if (!me) return fail('未登录', 401)
      const row = await db
        .prepare('SELECT * FROM novels WHERE id = ?')
        .bind(novelOne[1])
        .first<NovelRow>()
      if (!row) return fail('作品不在了', 404)
      const canManage = me.role === 'admin' || me.role === 'superadmin'
      if (row.author_id !== me.id && !canManage) return fail('只能改自己的作品', 403)
      const body = await readJson(request)
      if (!body) return fail('请求格式不对')

      let title = row.title
      if (body.title !== undefined) {
        title = typeof body.title === 'string' ? body.title.trim() : ''
        if (!title) return fail('给作品起个名字吧')
        if (title.length > NOVEL_TITLE_MAX) return fail(`书名最多 ${NOVEL_TITLE_MAX} 个字`)
      }
      let intro = row.intro
      if (body.intro !== undefined) {
        intro = typeof body.intro === 'string' ? body.intro.trim() : ''
        if (intro.length > NOVEL_INTRO_MAX) return fail(`简介最多 ${NOVEL_INTRO_MAX} 个字`)
      }
      let category = row.category || '其他'
      if (body.category !== undefined && canManage) {
        category = String(body.category).trim()
        if (!['小说', '散文', '随笔', '诗歌', '剧本', '纪实', '校园', '青春', '成长', '友情', '家庭', '社会', '其他'].includes(category)) {
          return fail('分类不对')
        }
      }
      const visibility =
        body.visibility !== undefined
          ? body.visibility === 'verified'
            ? 'verified'
            : 'public'
          : row.visibility
      const tags = body.tags !== undefined ? JSON.stringify(cleanTags(body.tags)) : row.tags
      let coverSeed = row.cover_seed
      if (body.coverSeed !== undefined) {
        coverSeed =
          typeof body.coverSeed === 'string' && body.coverSeed.trim()
            ? body.coverSeed.trim().slice(0, 120)
            : title
      }
      const uploadMode =
        body.uploadMode !== undefined
          ? body.uploadMode === 'book'
            ? 'book'
            : 'chapter'
          : row.upload_mode

      await db
        .prepare(
          `UPDATE novels SET title = ?, intro = ?, category = ?, visibility = ?, tags = ?, cover_seed = ?,
             upload_mode = ?, updated_at = ? WHERE id = ?`,
        )
        .bind(title, intro, category, visibility, tags, coverSeed, uploadMode, nowIso(), row.id)
        .run()
      if (canManage && row.author_id !== me.id) {
        const changed: string[] = []
        if (title !== row.title) changed.push('标题')
        if (intro !== row.intro) changed.push('简介')
        if (category !== (row.category || '其他')) changed.push('分类')
        if (visibility !== row.visibility) changed.push('阅读范围')
        if (tags !== row.tags) changed.push('标签')
        if (changed.length > 0) {
          await notifyAdminNovelEdit(db, row.id, row.author_id, me.id, me.name, changed.join('、'))
        }
      }
      return ok({ id: row.id })
    }

    // 删除作品（作者或管理员）
    if (novelOne && method === 'DELETE') {
      if (!me) return fail('未登录', 401)
      const row = await db
        .prepare('SELECT author_id, cover_key FROM novels WHERE id = ?')
        .bind(novelOne[1])
        .first<{ author_id: string; cover_key: string | null }>()
      if (!row) return fail('作品不在了', 404)
      if (row.author_id !== me.id && me.role !== 'admin' && me.role !== 'superadmin') {
        return fail('只能删自己的作品', 403)
      }
      if (row.cover_key) await pickStorage(db).delete(row.cover_key)
      await db
        .prepare(
          'DELETE FROM chapter_comments WHERE chapter_id IN (SELECT id FROM novel_chapters WHERE novel_id = ?)',
        )
        .bind(novelOne[1])
        .run()
      await db
        .prepare(
          'DELETE FROM chapter_likes WHERE chapter_id IN (SELECT id FROM novel_chapters WHERE novel_id = ?)',
        )
        .bind(novelOne[1])
        .run()
      await db.prepare('DELETE FROM novel_chapters WHERE novel_id = ?').bind(novelOne[1]).run()
      await db.prepare('DELETE FROM novel_likes WHERE novel_id = ?').bind(novelOne[1]).run()
      await db.prepare('DELETE FROM novel_favorites WHERE novel_id = ?').bind(novelOne[1]).run()
      await db.prepare('DELETE FROM novel_progress WHERE novel_id = ?').bind(novelOne[1]).run()
      await db.prepare('DELETE FROM novels WHERE id = ?').bind(novelOne[1]).run()
      return ok()
    }

    // 目录
    const novelChapters = /^\/novels\/([a-z0-9]+)\/chapters$/.exec(path)
    if (novelChapters && (method === 'GET' || method === 'POST')) {
      const novel = await db
        .prepare('SELECT * FROM novels WHERE id = ?')
        .bind(novelChapters[1])
        .first<NovelRow>()
      if (!novel) return fail('作品不在了', 404)
      const owner =
        Boolean(me) &&
        (me!.id === novel.author_id || me!.role === 'admin' || me!.role === 'superadmin')

      if (method === 'GET') {
        if (!canReadNovel(me, novel)) return fail('作品不在了', 404)
        const chapters = await db
          .prepare(
            `SELECT ${NOVEL_CHAPTER_SELECT} FROM novel_chapters WHERE novel_id = ?
             ${owner ? '' : "AND status = 'published'"}
             ORDER BY sort ASC, created_at ASC`,
          )
          .bind(novel.id)
          .all<Parameters<typeof shapeChapter>[0]>()
        return ok({ chapters: chapters.map((c) => shapeChapter(c)) })
      }

      if (!me) return fail('未登录', 401)
      const canManageChapter = me.role === 'admin' || me.role === 'superadmin'
      if (novel.author_id !== me.id && !canManageChapter) return fail('只能给自己的作品加章节', 403)
      const body = await readJson(request)
      if (!body) return fail('请求格式不对')
      const title = typeof body.title === 'string' ? body.title.trim() : ''
      if (!title) return fail('给这一章起个标题吧')
      if (title.length > CHAPTER_TITLE_MAX) return fail(`章节标题最多 ${CHAPTER_TITLE_MAX} 个字`)
      const content = typeof body.content === 'string' ? body.content : ''
      if (content.length > CHAPTER_BODY_MAX) return fail('这一章太长了')
      const last = await db
        .prepare('SELECT COALESCE(MAX(sort), -1) AS n FROM novel_chapters WHERE novel_id = ?')
        .bind(novel.id)
        .first<{ n: number }>()
      const sort = Number(last?.n ?? -1) + 1
      const id = randomHex(8)
      const at = nowIso()
      await db
        .prepare(
          `INSERT INTO novel_chapters
             (id, novel_id, title, content, sort, word_count, status, review_note, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, 'draft', NULL, ?, ?)`,
        )
        .bind(id, novel.id, title, content, sort, countWords(content), at, at)
        .run()
      await db
        .prepare(
          `UPDATE novels SET word_count =
             (SELECT COALESCE(SUM(word_count), 0) FROM novel_chapters WHERE novel_id = ?),
             updated_at = ? WHERE id = ?`,
        )
        .bind(novel.id, at, novel.id)
        .run()
      if (canManageChapter && novel.author_id !== me.id) {
        await notifyAdminNovelEdit(db, novel.id, novel.author_id, me.id, me.name, `章节「${title}」`)
      }
      return ok({ id, sort })
    }

    // 调整章节顺序
    const chapterOrder = /^\/novels\/([a-z0-9]+)\/chapters\/order$/.exec(path)
    if (chapterOrder && method === 'POST') {
      if (!me) return fail('未登录', 401)
      const novel = await db
        .prepare('SELECT author_id FROM novels WHERE id = ?')
        .bind(chapterOrder[1])
        .first<{ author_id: string }>()
      if (!novel) return fail('作品不在了', 404)
      const canOrder = me.role === 'admin' || me.role === 'superadmin'
      if (novel.author_id !== me.id && !canOrder) return fail('只能整理自己的作品', 403)
      const body = await readJson(request)
      if (!body) return fail('请求格式不对')
      const ids = Array.isArray(body.ids)
        ? body.ids.filter((x): x is string => typeof x === 'string')
        : []
      const rows = await db
        .prepare('SELECT id FROM novel_chapters WHERE novel_id = ?')
        .bind(chapterOrder[1])
        .all<{ id: string }>()
      const owned = new Set(rows.map((r) => r.id))
      const unique = [...new Set(ids)]
      if (unique.length !== owned.size || unique.some((id) => !owned.has(id))) {
        return fail('章节列表不完整，刷新后再试')
      }
      for (let i = 0; i < unique.length; i += 1) {
        await db
          .prepare('UPDATE novel_chapters SET sort = ?, updated_at = ? WHERE id = ? AND novel_id = ?')
          .bind(i, nowIso(), unique[i], chapterOrder[1])
          .run()
      }
      await db
        .prepare('UPDATE novels SET updated_at = ? WHERE id = ?')
        .bind(nowIso(), chapterOrder[1])
        .run()
      if (canOrder && novel.author_id !== me.id) {
        await notifyAdminNovelEdit(db, chapterOrder[1], novel.author_id, me.id, me.name, '章节顺序')
      }
      return ok({ count: unique.length })
    }

    // 整本提交审核 / 发布
    const novelSubmit = /^\/novels\/([a-z0-9]+)\/submit$/.exec(path)
    if (novelSubmit && method === 'POST') {
      if (!me) return fail('未登录', 401)
      const novel = await db
        .prepare('SELECT * FROM novels WHERE id = ?')
        .bind(novelSubmit[1])
        .first<NovelRow>()
      if (!novel) return fail('作品不在了', 404)
      if (novel.author_id !== me.id) return fail('只能提交自己的作品', 403)
      const suspended = publishDenied(me)
      if (suspended) return suspended
      const missingAgreements = await missingBookAgreements(db, me.id)
      const agreementDenied = bookAgreementDenied(missingAgreements)
      if (agreementDenied) return agreementDenied

      const chapters = await db
        .prepare('SELECT id, content FROM novel_chapters WHERE novel_id = ? ORDER BY sort ASC')
        .bind(novel.id)
        .all<{ id: string; content: string }>()
      if (chapters.length === 0) return fail('先写至少一章再发布')
      if (chapters.some((c) => !c.content.trim())) return fail('还有章节没写内容')

      const moderation = await getSetting(db, 'novel_moderation', 'on')
      const mode = await getSetting(db, 'novel_review_mode', 'book')
      const exempt = await isNovelReviewExempt(db, me.id)
      if (moderation === 'on' && mode === 'chapter' && !exempt) {
        return fail('现在是章节审核模式，请逐章提交', 400)
      }

      const at = nowIso()
      if (moderation === 'off' || exempt) {
        await db
          .prepare(
            "UPDATE novel_chapters SET status = 'published', review_note = NULL, updated_at = ? WHERE novel_id = ? AND status <> 'published'",
          )
          .bind(at, novel.id)
          .run()
        await db
          .prepare(
            `UPDATE novels SET status = 'published', published_at = COALESCE(published_at, ?),
               review_note = NULL, updated_at = ? WHERE id = ?`,
          )
          .bind(at, at, novel.id)
          .run()
        return ok({ status: 'published' })
      }

      await db
        .prepare(
          "UPDATE novel_chapters SET status = 'pending', review_note = NULL, updated_at = ? WHERE novel_id = ? AND status IN ('draft', 'rejected')",
        )
        .bind(at, novel.id)
        .run()
      await db
        .prepare(
          "UPDATE novels SET status = 'pending', review_note = NULL, updated_at = ? WHERE id = ?",
        )
        .bind(at, novel.id)
        .run()
      return ok({ status: 'pending' })
    }

    // 章节详情（阅读页）
    const chapterLike = /^\/novels\/([a-z0-9]+)\/chapters\/([a-z0-9]+)\/like$/.exec(path)
    if (chapterLike && method === 'POST') {
      if (!me) return fail('登录后才能点赞', 401)
      if (!canWriteBooks(me)) return fail('需要认证后才能点赞', 403)
      const interaction = interactionDenied(me)
      if (interaction) return interaction
      if (tooFast(`clike:${me.id}`, 20, 20_000)) return fail('请勿频繁点击', 429)
      const chapter = await db
        .prepare('SELECT id FROM novel_chapters WHERE id = ? AND novel_id = ?')
        .bind(chapterLike[2], chapterLike[1])
        .first<{ id: string }>()
      if (!chapter) return fail('章节不在了', 404)
      const liked = await db
        .prepare('SELECT 1 AS x FROM chapter_likes WHERE chapter_id = ? AND user_id = ?')
        .bind(chapter.id, me.id)
        .first<{ x: number }>()
      if (liked) {
        await db
          .prepare('DELETE FROM chapter_likes WHERE chapter_id = ? AND user_id = ?')
          .bind(chapter.id, me.id)
          .run()
      } else {
        await db
          .prepare('INSERT INTO chapter_likes (chapter_id, user_id, created_at) VALUES (?, ?, ?)')
          .bind(chapter.id, me.id, nowIso())
          .run()
      }
      const count = await db
        .prepare('SELECT COUNT(*) AS n FROM chapter_likes WHERE chapter_id = ?')
        .bind(chapter.id)
        .first<{ n: number }>()
      return ok({ liked: !liked, count: Number(count?.n ?? 0) })
    }

    const chapterOne = /^\/novels\/([a-z0-9]+)\/chapters\/([a-z0-9]+)$/.exec(path)
    if (chapterOne && method === 'GET') {
      const novel = await db
        .prepare(
          `SELECT n.*, u.name AS author, u.avatar, u.uid FROM novels n
           JOIN users u ON u.id = n.author_id WHERE n.id = ?`,
        )
        .bind(chapterOne[1])
        .first<NovelRow>()
      if (!novel) return fail('作品不在了', 404)
      const owner =
        Boolean(me) &&
        (me!.id === novel.author_id || me!.role === 'admin' || me!.role === 'superadmin')
      if (!owner && novel.status !== 'published') return fail('作品不在了', 404)
      if (!owner && novel.visibility === 'verified' && !me?.verified) {
        return me ? fail('这本作品仅认证成员可读', 403) : fail('登录并完成认证后才能阅读', 401)
      }
      const chapter = await db
        .prepare(`SELECT ${NOVEL_CHAPTER_SELECT}, content FROM novel_chapters WHERE id = ? AND novel_id = ?`)
        .bind(chapterOne[2], novel.id)
        .first<Parameters<typeof shapeChapter>[0] & { content: string }>()
      if (!chapter) return fail('章节不在了', 404)
      if (!owner && chapter.status !== 'published') return fail('这一章还没发布', 404)

      const visible = await db
        .prepare(
          `SELECT id FROM novel_chapters WHERE novel_id = ?
           ${owner ? '' : "AND status = 'published'"}
           ORDER BY sort ASC, created_at ASC`,
        )
        .bind(novel.id)
        .all<{ id: string }>()
      const index = visible.findIndex((c) => c.id === chapter.id)
      const [likeCount, likedRow] = await Promise.all([
        db
          .prepare('SELECT COUNT(*) AS n FROM chapter_likes WHERE chapter_id = ?')
          .bind(chapter.id)
          .first<{ n: number }>(),
        me
          ? db
              .prepare('SELECT 1 AS x FROM chapter_likes WHERE chapter_id = ? AND user_id = ?')
              .bind(chapter.id, me.id)
              .first<{ x: number }>()
          : Promise.resolve(null),
      ])
      return ok({
        chapter: shapeChapter(chapter, true, chapter.content),
        likeCount: Number(likeCount?.n ?? 0),
        liked: Boolean(likedRow),
        novel: {
          id: novel.id,
          title: novel.title,
          visibility: novel.visibility,
          status: novel.status,
          author: novel.author ?? null,
          avatar: novel.avatar ?? null,
          authorId: novel.author_id,
        },
        prevId: index > 0 ? visible[index - 1].id : null,
        nextId: index >= 0 && index < visible.length - 1 ? visible[index + 1].id : null,
      })
    }

    // 修改章节
    if (chapterOne && method === 'PUT') {
      if (!me) return fail('未登录', 401)
      const novel = await db
        .prepare('SELECT author_id FROM novels WHERE id = ?')
        .bind(chapterOne[1])
        .first<{ author_id: string }>()
      if (!novel) return fail('作品不在了', 404)
      const canManageChapter = me.role === 'admin' || me.role === 'superadmin'
      if (novel.author_id !== me.id && !canManageChapter) return fail('只能改自己的作品', 403)
      const chapter = await db
        .prepare('SELECT * FROM novel_chapters WHERE id = ? AND novel_id = ?')
        .bind(chapterOne[2], chapterOne[1])
        .first<{
          id: string
          title: string
          content: string
          sort: number
          status: string
        }>()
      if (!chapter) return fail('章节不在了', 404)
      const body = await readJson(request)
      if (!body) return fail('请求格式不对')

      let title = chapter.title
      if (body.title !== undefined) {
        title = typeof body.title === 'string' ? body.title.trim() : ''
        if (!title) return fail('给这一章起个标题吧')
        if (title.length > CHAPTER_TITLE_MAX) return fail(`章节标题最多 ${CHAPTER_TITLE_MAX} 个字`)
      }
      let content = chapter.content
      if (body.content !== undefined) {
        content = typeof body.content === 'string' ? body.content : ''
        if (content.length > CHAPTER_BODY_MAX) return fail('这一章太长了')
      }
      const sort =
        body.sort !== undefined && Number.isFinite(Number(body.sort))
          ? Math.max(0, Math.floor(Number(body.sort)))
          : Number(chapter.sort)

      const changed = content !== chapter.content || title !== chapter.title
      let status = chapter.status
      let reviewNote: string | null = null
      if (changed && !canManageChapter) {
        const moderation = await getSetting(db, 'novel_moderation', 'on')
        const exempt = await isNovelReviewExempt(db, me.id)
        if (chapter.status === 'published' && moderation === 'on' && !exempt) {
          status = 'pending'
        } else if (chapter.status === 'rejected' && !exempt) {
          status = 'draft'
        }
      }
      const at = nowIso()
      await db
        .prepare(
          `UPDATE novel_chapters SET title = ?, content = ?, sort = ?, word_count = ?,
             status = ?, review_note = ?, updated_at = ? WHERE id = ?`,
        )
        .bind(title, content, sort, countWords(content), status, reviewNote, at, chapter.id)
        .run()
      await db
        .prepare(
          `UPDATE novels SET word_count =
             (SELECT COALESCE(SUM(word_count), 0) FROM novel_chapters WHERE novel_id = ?),
             updated_at = ? WHERE id = ?`,
        )
        .bind(chapterOne[1], at, chapterOne[1])
        .run()
      if (canManageChapter && novel.author_id !== me.id && changed) {
        const what = [title !== chapter.title ? '章节标题' : '', content !== chapter.content ? '章节正文' : '', sort !== Number(chapter.sort) ? '章节顺序' : '']
          .filter(Boolean)
          .join('、')
        await notifyAdminNovelEdit(db, chapterOne[1], novel.author_id, me.id, me.name, what || '章节内容')
      }
      return ok({ id: chapter.id, status })
    }

    // 删除章节
    if (chapterOne && method === 'DELETE') {
      if (!me) return fail('未登录', 401)
      const novel = await db
        .prepare('SELECT author_id FROM novels WHERE id = ?')
        .bind(chapterOne[1])
        .first<{ author_id: string }>()
      if (!novel) return fail('作品不在了', 404)
      const canManageChapter = me.role === 'admin' || me.role === 'superadmin'
      if (novel.author_id !== me.id && !canManageChapter) return fail('只能删自己作品的章节', 403)
      const deletingChapter = await db
        .prepare('SELECT title FROM novel_chapters WHERE id = ? AND novel_id = ?')
        .bind(chapterOne[2], chapterOne[1])
        .first<{ title: string }>()
      await db
        .prepare('DELETE FROM chapter_comments WHERE chapter_id = ?')
        .bind(chapterOne[2])
        .run()
      await db
        .prepare('DELETE FROM chapter_likes WHERE chapter_id = ?')
        .bind(chapterOne[2])
        .run()
      await db
        .prepare('DELETE FROM novel_chapters WHERE id = ? AND novel_id = ?')
        .bind(chapterOne[2], chapterOne[1])
        .run()
      await db
        .prepare(
          `UPDATE novels SET word_count =
             (SELECT COALESCE(SUM(word_count), 0) FROM novel_chapters WHERE novel_id = ?),
             updated_at = ? WHERE id = ?`,
        )
        .bind(chapterOne[1], nowIso(), chapterOne[1])
        .run()
      if (canManageChapter && novel.author_id !== me.id) {
        await notifyAdminNovelEdit(db, chapterOne[1], novel.author_id, me.id, me.name, `章节「${deletingChapter?.title ?? ''}」`)
      }
      return ok()
    }

    // 单章提交（章节审核模式）
    const chapterSubmit = /^\/novels\/([a-z0-9]+)\/chapters\/([a-z0-9]+)\/submit$/.exec(path)
    if (chapterSubmit && method === 'POST') {
      if (!me) return fail('未登录', 401)
      const novel = await db
        .prepare('SELECT * FROM novels WHERE id = ?')
        .bind(chapterSubmit[1])
        .first<NovelRow>()
      if (!novel) return fail('作品不在了', 404)
      if (novel.author_id !== me.id) return fail('只能提交自己的作品', 403)
      const suspended = publishDenied(me)
      if (suspended) return suspended
      const missingAgreements = await missingBookAgreements(db, me.id)
      const agreementDenied = bookAgreementDenied(missingAgreements)
      if (agreementDenied) return agreementDenied
      const chapter = await db
        .prepare('SELECT * FROM novel_chapters WHERE id = ? AND novel_id = ?')
        .bind(chapterSubmit[2], novel.id)
        .first<{ id: string; content: string; status: string }>()
      if (!chapter) return fail('章节不在了', 404)
      if (chapter.status === 'published') return ok({ status: 'published' })
      if (!chapter.content.trim()) return fail('这一章还没有内容')

      const moderation = await getSetting(db, 'novel_moderation', 'on')
      const mode = await getSetting(db, 'novel_review_mode', 'book')
      const exempt = await isNovelReviewExempt(db, me.id)
      if (moderation === 'on' && mode === 'book' && !exempt) {
        return fail('现在是整本审核模式，请整本提交', 400)
      }

      const at = nowIso()
      if (moderation === 'off' || exempt) {
        await db
          .prepare(
            "UPDATE novel_chapters SET status = 'published', review_note = NULL, updated_at = ? WHERE id = ?",
          )
          .bind(at, chapter.id)
          .run()
        await db
          .prepare(
            `UPDATE novels SET status = 'published', published_at = COALESCE(published_at, ?),
               review_note = NULL, updated_at = ? WHERE id = ?`,
          )
          .bind(at, at, novel.id)
          .run()
        return ok({ status: 'published' })
      }

      await db
        .prepare(
          "UPDATE novel_chapters SET status = 'pending', review_note = NULL, updated_at = ? WHERE id = ?",
        )
        .bind(at, chapter.id)
        .run()
      if (novel.status !== 'published') {
        await db
          .prepare("UPDATE novels SET status = 'pending', updated_at = ? WHERE id = ?")
          .bind(at, novel.id)
          .run()
      }
      return ok({ status: 'pending' })
    }

    // 点赞
    const novelLike = /^\/novels\/([a-z0-9]+)\/like$/.exec(path)
    if (novelLike && method === 'POST') {
      if (!me) return fail('登录后才能点赞', 401)
      if (!canWriteBooks(me)) return fail('需要认证后才能点赞', 403)
      const interaction = interactionDenied(me)
      if (interaction) return interaction
      if (tooFast(`nlike:${me.id}`, 20, 20_000)) return fail('请勿频繁点击', 429)
      const novel = await db
        .prepare('SELECT * FROM novels WHERE id = ?')
        .bind(novelLike[1])
        .first<NovelRow>()
      if (!novel || novel.status !== 'published' || !canReadNovel(me, novel)) {
        return fail('作品不在了', 404)
      }
      const liked = await db
        .prepare('SELECT 1 AS x FROM novel_likes WHERE novel_id = ? AND user_id = ?')
        .bind(novel.id, me.id)
        .first<{ x: number }>()
      if (liked) {
        await db
          .prepare('DELETE FROM novel_likes WHERE novel_id = ? AND user_id = ?')
          .bind(novel.id, me.id)
          .run()
      } else {
        await db
          .prepare('INSERT INTO novel_likes (novel_id, user_id, created_at) VALUES (?, ?, ?)')
          .bind(novel.id, me.id, nowIso())
          .run()
      }
      const count = await db
        .prepare('SELECT COUNT(*) AS n FROM novel_likes WHERE novel_id = ?')
        .bind(novel.id)
        .first<{ n: number }>()
      return ok({ liked: !liked, likes: Number(count?.n ?? 0) })
    }

    // 收藏
    const novelFavorite = /^\/novels\/([a-z0-9]+)\/favorite$/.exec(path)
    if (novelFavorite && method === 'POST') {
      if (!me) return fail('登录后才能收藏', 401)
      if (!canWriteBooks(me)) return fail('需要认证后才能收藏', 403)
      const interaction = interactionDenied(me)
      if (interaction) return interaction
      if (tooFast(`nfav:${me.id}`, 30, 20_000)) return fail('请勿频繁点击', 429)
      const novel = await db
        .prepare('SELECT * FROM novels WHERE id = ?')
        .bind(novelFavorite[1])
        .first<NovelRow>()
      if (!novel || novel.status !== 'published' || !canReadNovel(me, novel)) {
        return fail('作品不在了', 404)
      }
      const favorited = await db
        .prepare('SELECT 1 AS x FROM novel_favorites WHERE novel_id = ? AND user_id = ?')
        .bind(novel.id, me.id)
        .first<{ x: number }>()
      if (favorited) {
        await db
          .prepare('DELETE FROM novel_favorites WHERE novel_id = ? AND user_id = ?')
          .bind(novel.id, me.id)
          .run()
      } else {
        await db
          .prepare('INSERT INTO novel_favorites (novel_id, user_id, created_at) VALUES (?, ?, ?)')
          .bind(novel.id, me.id, nowIso())
          .run()
      }
      const count = await db
        .prepare('SELECT COUNT(*) AS n FROM novel_favorites WHERE novel_id = ?')
        .bind(novel.id)
        .first<{ n: number }>()
      return ok({ favorited: !favorited, favorites: Number(count?.n ?? 0) })
    }

    // 记录阅读进度
    const novelProgress = /^\/novels\/([a-z0-9]+)\/progress$/.exec(path)
    if (novelProgress && method === 'POST') {
      if (!me) return fail('未登录', 401)
      if (!canWriteBooks(me)) return fail('需要认证后才能同步进度', 403)
      const novel = await db
        .prepare('SELECT * FROM novels WHERE id = ?')
        .bind(novelProgress[1])
        .first<NovelRow>()
      if (!novel || novel.status !== 'published' || !canReadNovel(me, novel)) {
        return fail('作品不在了', 404)
      }
      const body = await readJson(request)
      if (!body) return fail('请求格式不对')
      const chapterId = typeof body.chapterId === 'string' ? body.chapterId : ''
      const chapter = await db
        .prepare('SELECT id FROM novel_chapters WHERE id = ? AND novel_id = ?')
        .bind(chapterId, novel.id)
        .first<{ id: string }>()
      if (!chapter) return fail('章节不在了', 404)
      const percent = Math.max(0, Math.min(100, Number(body.percent) || 0))
      await db
        .prepare(
          `INSERT INTO novel_progress (user_id, novel_id, chapter_id, percent, updated_at)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(user_id, novel_id) DO UPDATE SET
             chapter_id = excluded.chapter_id,
             percent = excluded.percent,
             updated_at = excluded.updated_at`,
        )
        .bind(me.id, novel.id, chapter.id, percent, nowIso())
        .run()
      return ok({ percent })
    }

    // 章节评论
    const chapterComments = /^\/novels\/([a-z0-9]+)\/chapters\/([a-z0-9]+)\/comments$/.exec(path)
    if (chapterComments && (method === 'GET' || method === 'POST')) {
      const novel = await db
        .prepare('SELECT * FROM novels WHERE id = ?')
        .bind(chapterComments[1])
        .first<NovelRow>()
      if (!novel) return fail('作品不在了', 404)
      const owner =
        Boolean(me) &&
        (me!.id === novel.author_id || me!.role === 'admin' || me!.role === 'superadmin')
      if (!owner && !canReadNovel(me, novel)) return fail('作品不在了', 404)
      const chapter = await db
        .prepare('SELECT id, status FROM novel_chapters WHERE id = ? AND novel_id = ?')
        .bind(chapterComments[2], novel.id)
        .first<{ id: string; status: string }>()
      if (!chapter) return fail('章节不在了', 404)
      if (!owner && chapter.status !== 'published') return fail('这一章还没发布', 404)

      if (method === 'GET') {
        const rows = await db
          .prepare(
            `SELECT c.id, c.body, c.image, c.created_at, c.user_id, u.name AS author, u.avatar,
                    u.avatar_frame, u.uid
             FROM chapter_comments c JOIN users u ON u.id = c.user_id
             WHERE c.chapter_id = ? ORDER BY c.created_at ASC LIMIT 500`,
          )
          .bind(chapter.id)
          .all<{
            id: string
            body: string
            image: string | null
            created_at: string
            user_id: string
            author: string
            avatar: string | null
            avatar_frame: string | null
            uid: number | null
          }>()
        const mutualSet = me ? await mutualFollowSet(db, me.id) : new Set<string>()
        const mentionMap = await mentionProfiles(db, rows.map((c) => c.body))
        return ok({
          comments: rows.map((c) => ({
            id: c.id,
            body: c.body,
            image: c.image ?? null,
            createdAt: c.created_at,
            author: c.author,
            avatar: c.avatar ?? null,
            avatarFrame: c.avatar_frame ?? null,
            uid: formatUid(c.uid),
            mine: me?.id === c.user_id,
            mutual: mutualSet.has(c.user_id),
            mentions: mentionsOf(c.body, mentionMap),
          })),
        })
      }

      if (!me) return fail('登录后才能评论', 401)
      if (!canWriteBooks(me)) return fail('需要认证后才能评论', 403)
      const interaction = interactionDenied(me)
      if (interaction) return interaction
      if (tooFast(`ncomment:${me.id}`, 5, 60_000)) return fail('请勿频繁点击', 429)
      const body = await readJson(request)
      if (!body) return fail('请求格式不对')
      const text = typeof body.body === 'string' ? body.body.trim() : ''
      const picture = commentImageValue(body.image)
      if (picture.error) return fail(picture.error)
      if (!text && !picture.image) return fail('说点什么或加张图吧')
      if (text.length > CHAPTER_COMMENT_MAX) return fail(`最多 ${CHAPTER_COMMENT_MAX} 个字`)
      const id = randomHex(8)
      await db
        .prepare(
          'INSERT INTO chapter_comments (id, chapter_id, user_id, body, image, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        )
        .bind(id, chapter.id, me.id, text, picture.image, nowIso())
        .run()
      await notifyMentions(db, {
        text,
        actorId: me.id,
        actorName: me.name,
        targetType: 'novel',
        targetId: novel.id,
      })
      return ok({ id })
    }

    /* ---------- 管理端 ---------- */

    const isAdmin = me?.role === 'admin' || me?.role === 'superadmin'

    if (path.startsWith('/admin/') && !isAdmin) {
      return me ? fail('没有权限', 403) : fail('未登录', 401)
    }

    const need = (perm: AdminPerm) => {
      if (can(me, perm)) return null
      return fail('没有这个权限', 403)
    }

    // 设备登录授权申请：管理员可以代为批准其他成员的申请
    if (path === '/admin/login-requests' && method === 'GET') {
      const denied = need('users:edit')
      if (denied) return denied
      const cutoff = new Date(Date.now() - 300_000).toISOString()
      await db
        .prepare("UPDATE login_requests SET status = 'expired' WHERE status = 'pending' AND created_at <= ?")
        .bind(cutoff)
        .run()
      const rows = await db
        .prepare(
          `SELECT l.id, l.user_id, l.device, l.device_id, l.created_at,
                  u.name AS user_name, u.uid AS user_uid
           FROM login_requests l JOIN users u ON u.id = l.user_id
           WHERE l.status = 'pending' AND l.created_at > ?
           ORDER BY l.created_at DESC LIMIT 50`,
        )
        .bind(cutoff)
        .all<{
          id: string
          user_id: string
          device: string | null
          device_id: string | null
          created_at: string
          user_name: string
          user_uid: string
        }>()
      return ok({
        requests: rows.map((r) => ({
          id: r.id,
          userId: r.user_id,
          userName: r.user_name,
          userUid: r.user_uid,
          device: r.device ?? '',
          createdAt: r.created_at,
        })),
      })
    }

    const adminLoginRequest = /^\/admin\/login-requests\/([a-z0-9]+)$/.exec(path)
    if (adminLoginRequest && method === 'POST') {
      const denied = need('users:edit')
      if (denied) return denied
      const body = await readJson(request)
      if (!body) return fail('请求格式不对')
      const action = String(body.action ?? '')
      const req = await db
        .prepare('SELECT * FROM login_requests WHERE id = ?')
        .bind(adminLoginRequest[1])
        .first<{
          id: string
          user_id: string
          device: string | null
          device_id: string | null
          status: string
          created_at: string
        }>()
      if (!req) return fail('找不到这条申请', 404)
      if (req.status !== 'pending') return fail('这条申请已经处理过了', 409)
      if (Date.now() - new Date(req.created_at).getTime() > 300_000) {
        await db
          .prepare("UPDATE login_requests SET status = 'expired' WHERE id = ?")
          .bind(req.id)
          .run()
        return fail('这条申请已经过期了', 409)
      }
      if (action === 'deny') {
        await db
          .prepare("UPDATE login_requests SET status = 'denied' WHERE id = ?")
          .bind(req.id)
          .run()
        return ok({ action: 'deny' })
      }
      if (action !== 'approve') return fail('参数不对')

      const mode = body.mode === 'exclusive' ? 'exclusive' : 'concurrent'
      const deviceKey = req.device_id || (req.device ? `name:${req.device}` : '')
      if (mode === 'exclusive') await dropOtherSessions(db, req.user_id, deviceKey)
      await upsertAuthDevice(db, req.user_id, deviceKey, req.device ?? '', mode)
      const token = await createSession(db, req.user_id, req.device ?? '', deviceKey)
      await db
        .prepare("UPDATE login_requests SET status = 'approved', token = ? WHERE id = ?")
        .bind(token, req.id)
        .run()
      return ok({ mode })
    }

    // 密码重置申请
    if (path === '/admin/password-resets' && method === 'GET') {
      const denied = need('users:edit')
      if (denied) return denied
      const status = url.searchParams.get('status') ?? 'pending'
      const rows = await db
        .prepare(
          `SELECT r.id, r.reason, r.contact, r.status, r.created_at,
                  u.name, u.uid, u.verified
           FROM password_reset_requests r
           JOIN users u ON u.id = r.user_id
           WHERE (? = 'all' OR r.status = ?)
           ORDER BY r.created_at DESC LIMIT 100`,
        )
        .bind(status, status)
        .all<Record<string, unknown>>()
      return ok({
        requests: rows.map((r) => ({
          id: r.id,
          name: r.name,
          uid: formatUid(r.uid as number | null),
          verified: r.verified === 1,
          reason: r.reason,
          contact: r.contact ?? '',
          status: r.status,
          createdAt: r.created_at,
        })),
      })
    }

    const handleResetRequest = /^\/admin\/password-resets\/([a-z0-9]+)$/.exec(path)
    if (handleResetRequest && method === 'POST') {
      const denied = need('users:edit')
      if (denied) return denied
      const body = await readJson(request)
      const action = String(body?.action ?? '')
      if (!['approve', 'reject'].includes(action)) return fail('参数不对')
      const row = await db
        .prepare(
          "SELECT id, user_id, status FROM password_reset_requests WHERE id = ?",
        )
        .bind(handleResetRequest[1])
        .first<{ id: string; user_id: string; status: string }>()
      if (!row) return fail('申请不在了', 404)
      if (row.status !== 'pending') return fail('这个申请已经处理过了', 409)
      const target = await db
        .prepare('SELECT role FROM users WHERE id = ?')
        .bind(row.user_id)
        .first<{ role: string }>()
      if (target?.role === 'superadmin' && me!.role !== 'superadmin') {
        return fail('只有总管理员能重置总管理员密码', 403)
      }
      if (target?.role === 'admin' && me!.role !== 'superadmin') {
        return fail('只有总管理员能重置管理员密码', 403)
      }
      if (action === 'reject') {
        await db
          .prepare(
            "UPDATE password_reset_requests SET status = 'rejected', handled_by = ?, handled_at = ? WHERE id = ?",
          )
          .bind(me!.id, nowIso(), row.id)
          .run()
        return ok({ status: 'rejected' })
      }
      const temporaryPassword = newRecoveryCode()
      const salt = randomHex(16)
      const hash = await hashPassword(temporaryPassword, salt)
      await db
        .prepare('UPDATE users SET password_hash = ?, salt = ? WHERE id = ?')
        .bind(hash, salt, row.user_id)
        .run()
      await db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(row.user_id).run()
      await db.prepare('DELETE FROM login_requests WHERE user_id = ?').bind(row.user_id).run()
      await db
        .prepare(
          "UPDATE password_reset_requests SET status = 'approved', handled_by = ?, handled_at = ? WHERE id = ?",
        )
        .bind(me!.id, nowIso(), row.id)
        .run()
      return ok({ status: 'approved', temporaryPassword })
    }

    // 举报队列
    if (path === '/admin/reports' && method === 'GET') {
      const denied = need('reports:review')
      if (denied) return denied
      const status = url.searchParams.get('status') ?? 'pending'
      const rows = await db
        .prepare(
          `SELECT r.*, reporter.name AS reporter_name,
                  author.name AS author_name, author.uid AS author_uid,
                  author.warnings AS author_warnings,
                  author.interaction_until AS author_interaction_until,
                  author.publish_until AS author_publish_until,
                  author.frozen_until AS author_frozen_until,
                  target_chapter.novel_id AS chapter_novel_id
           FROM reports r
           LEFT JOIN users reporter ON reporter.id = r.reporter_id
           LEFT JOIN users author ON author.id = r.target_author_id
           LEFT JOIN novel_chapters target_chapter
             ON r.target_type = 'chapter' AND target_chapter.id = r.target_id
           WHERE (? = 'all' OR r.status = ?)
           ORDER BY r.created_at DESC LIMIT 200`,
        )
        .bind(status, status)
        .all<Record<string, unknown>>()
      return ok({
        reports: rows.map((r) => ({
          id: r.id,
          reporterId: r.reporter_id,
          reporter: r.reporter_name ?? '已注销账号',
          targetType: r.target_type,
          targetId: r.target_id,
          targetAuthorId: r.target_author_id,
          targetLabel: r.target_label ?? '',
          reason: r.reason,
          detail: r.detail ?? '',
          status: r.status,
          createdAt: r.created_at,
          handledAt: r.handled_at ?? null,
          action: r.action ?? null,
          note: r.note ?? null,
          author: r.author_name ?? null,
          authorUid: r.author_uid == null ? '' : formatUid(r.author_uid as number),
          authorWarnings: Number(r.author_warnings ?? 0),
          authorInteractionUntil: r.author_interaction_until ?? null,
          authorPublishUntil: r.author_publish_until ?? null,
          authorFrozenUntil: r.author_frozen_until ?? null,
          chapterNovelId: r.chapter_novel_id ?? null,
        })),
      })
    }

    const reviewReport = /^\/admin\/reports\/([a-z0-9]+)$/.exec(path)
    if (reviewReport && method === 'POST') {
      const denied = need('reports:review')
      if (denied) return denied
      const body = await readJson(request)
      if (!body) return fail('请求格式不对')
      const action = String(body.action ?? '')
      if (!['dismiss', 'warn', 'restrict', 'suspend', 'freeze'].includes(action)) {
        return fail('参数不对')
      }
      const report = await db
        .prepare('SELECT * FROM reports WHERE id = ?')
        .bind(reviewReport[1])
        .first<{
          id: string
          target_author_id: string | null
          reason: string
          status: string
        }>()
      if (!report) return fail('举报记录不在了', 404)
      if (report.status !== 'pending') return fail('这条举报已经处理过了', 409)

      const note = String(body.note ?? '').trim().slice(0, 500) || report.reason
      const at = nowIso()
      if (action === 'dismiss') {
        await db
          .prepare(
            "UPDATE reports SET status = 'dismissed', handled_by = ?, handled_at = ?, action = 'dismiss', note = ? WHERE id = ?",
          )
          .bind(me!.id, at, note, report.id)
          .run()
        return ok({ status: 'dismissed' })
      }

      if (!report.target_author_id) return fail('找不到被举报内容的作者', 404)
      const target = await db
        .prepare('SELECT id, role, name FROM users WHERE id = ?')
        .bind(report.target_author_id)
        .first<{ id: string; role: string; name: string }>()
      if (!target) return fail('被举报的作者不在了', 404)
      if (target.role === 'superadmin') return fail('不能处罚总管理员', 403)
      if (target.role === 'admin' && me!.role !== 'superadmin') {
        return fail('只有总管理员能处罚管理员', 403)
      }
      if (target.id === me!.id) return fail('不能处罚自己', 403)

      const kind: PenaltyKind =
        action === 'warn'
          ? 'warning'
          : action === 'restrict'
            ? 'interaction'
            : action === 'suspend'
              ? 'publish'
              : 'freeze'
      const days = Math.max(0, Math.min(3650, Number(body.days ?? 7) || 0))
      const applied = await applyPenalty(db, {
        userId: target.id,
        kind,
        days,
        note,
        reason: report.reason,
        reportId: report.id,
        actorId: me!.id,
      })
      if (applied) return applied

      await db
        .prepare(
          "UPDATE reports SET status = 'handled', handled_by = ?, handled_at = ?, action = ?, note = ? WHERE id = ?",
        )
        .bind(me!.id, at, kind, note, report.id)
        .run()
      return ok({ status: 'handled', kind })
    }

    // 手动处罚 / 解除
    const manualPenalty = /^\/admin\/users\/([a-z0-9]+)\/penalty$/.exec(path)
    if (manualPenalty && method === 'POST') {
      const denied = need('reports:review')
      if (denied) return denied
      const body = await readJson(request)
      if (!body) return fail('请求格式不对')
      const kind = String(body.kind ?? '') as PenaltyKind
      if (!['warning', 'interaction', 'publish', 'freeze'].includes(kind)) return fail('参数不对')
      const target = await db
        .prepare('SELECT id, role FROM users WHERE id = ?')
        .bind(manualPenalty[1])
        .first<{ id: string; role: string }>()
      if (!target) return fail('找不到这个账号', 404)
      if (target.role === 'superadmin') return fail('不能处罚总管理员', 403)
      if (target.role === 'admin' && me!.role !== 'superadmin') {
        return fail('只有总管理员能处罚管理员', 403)
      }
      if (target.id === me!.id) return fail('不能处罚自己', 403)
      const note = String(body.note ?? '').trim().slice(0, 500)
      if (!note) return fail('请填写处罚理由')
      const days = Math.max(0, Math.min(3650, Number(body.days ?? 7) || 0))
      const applied = await applyPenalty(db, {
        userId: target.id,
        kind,
        days,
        note,
        reason: String(body.reason ?? '').slice(0, 120),
        actorId: me!.id,
      })
      if (applied) return applied
      return ok({ kind })
    }

    const liftPenalty = /^\/admin\/users\/([a-z0-9]+)\/penalty\/lift$/.exec(path)
    if (liftPenalty && method === 'POST') {
      const denied = need('reports:review')
      if (denied) return denied
      const body = await readJson(request)
      if (!body) return fail('请求格式不对')
      const kind = String(body.kind ?? '')
      const column =
        kind === 'interaction'
          ? 'interaction_until'
          : kind === 'publish'
            ? 'publish_until'
            : kind === 'freeze'
              ? 'frozen_until'
              : ''
      if (!column) return fail('警告不能解除，其他处罚请选择正确类型')
      await db.prepare(`UPDATE users SET ${column} = NULL WHERE id = ?`).bind(liftPenalty[1]).run()
      await db
        .prepare(
          `UPDATE user_penalties SET lifted_at = ?, lifted_by = ?
           WHERE user_id = ? AND kind = ? AND lifted_at IS NULL
             AND id = (SELECT id FROM user_penalties WHERE user_id = ? AND kind = ?
                       ORDER BY created_at DESC LIMIT 1)`,
        )
        .bind(nowIso(), me!.id, liftPenalty[1], kind, liftPenalty[1], kind)
        .run()
      return ok({ kind })
    }

    const penaltyHistory = /^\/admin\/users\/([a-z0-9]+)\/penalties$/.exec(path)
    if (penaltyHistory && method === 'GET') {
      const denied = need('reports:review')
      if (denied) return denied
      const rows = await db
        .prepare(
          `SELECT p.*, u.name AS actor_name
           FROM user_penalties p LEFT JOIN users u ON u.id = p.created_by
           WHERE p.user_id = ? ORDER BY p.created_at DESC LIMIT 100`,
        )
        .bind(penaltyHistory[1])
        .all<Record<string, unknown>>()
      return ok({
        penalties: rows.map((p) => ({
          id: p.id,
          kind: p.kind,
          reason: p.reason ?? '',
          note: p.note ?? '',
          reportId: p.report_id ?? null,
          startsAt: p.starts_at,
          endsAt: p.ends_at ?? null,
          createdAt: p.created_at,
          liftedAt: p.lifted_at ?? null,
          actor: p.actor_name ?? '',
        })),
      })
    }

    // 书架审核队列
    if (path === '/admin/novels' && method === 'GET') {
      const denied = need('content:publish')
      if (denied) return denied
      const kind = url.searchParams.get('kind') === 'chapter' ? 'chapter' : 'book'
      const status = url.searchParams.get('status') ?? 'pending'

      if (kind === 'chapter') {
        const rows = await db
          .prepare(
            `SELECT c.id, c.novel_id, c.title, c.sort, c.word_count, c.status, c.review_note,
                    c.created_at, c.updated_at,
                    n.title AS novel_title, n.visibility,
                    u.name AS author
             FROM novel_chapters c
             JOIN novels n ON n.id = c.novel_id
             JOIN users u ON u.id = n.author_id
             WHERE c.status = ?
             ORDER BY c.updated_at ASC LIMIT 200`,
          )
          .bind(status)
          .all<Record<string, unknown>>()
        return ok({
          chapters: rows.map((r) => ({
            id: r.id,
            novelId: r.novel_id,
            novelTitle: r.novel_title,
            title: r.title,
            sort: Number(r.sort ?? 0),
            wordCount: Number(r.word_count ?? 0),
            status: r.status,
            reviewNote: (r.review_note as string | null) ?? null,
            visibility: r.visibility,
            author: r.author,
            createdAt: r.created_at,
            updatedAt: r.updated_at,
          })),
        })
      }

      const rows = await db
        .prepare(
          `SELECT n.*, u.name AS author, u.avatar, u.uid,
                  (SELECT COUNT(*) FROM novel_likes l WHERE l.novel_id = n.id) AS likes,
                  (SELECT COUNT(*) FROM novel_favorites f WHERE f.novel_id = n.id) AS favorites,
                  (SELECT COUNT(*) FROM novel_chapters c WHERE c.novel_id = n.id) AS chapter_count,
                  (SELECT COUNT(*) FROM novel_chapters c
                     WHERE c.novel_id = n.id AND c.status = 'published') AS published_count
           FROM novels n JOIN users u ON u.id = n.author_id
           WHERE n.status = ?
           ORDER BY n.updated_at ASC LIMIT 200`,
        )
        .bind(status)
        .all<NovelRow>()
      return ok({
        novels: rows.map(shapeNovel).map((novel) => ({
          ...novel,
          avatar: novel.avatar?.startsWith('data:') ? null : novel.avatar,
        })),
      })
    }

    // 管理员审核时修改整本 / 章节文字内容
    const adminNovelEdit = /^\/admin\/novels\/([a-z0-9]+)\/edit$/.exec(path)
    if (adminNovelEdit && (method === 'GET' || method === 'POST')) {
      const denied = need('content:publish')
      if (denied) return denied
      const novel = await db
        .prepare('SELECT id, title, intro, category, author_id, word_count, status FROM novels WHERE id = ?')
        .bind(adminNovelEdit[1])
        .first<{
          id: string
          title: string
          intro: string
          category: string
          author_id: string
          word_count: number
          status: string
        }>()
      if (!novel) return fail('作品不在了', 404)
      const chapters = await db
        .prepare(
          'SELECT id, title, content, sort, status FROM novel_chapters WHERE novel_id = ? ORDER BY sort ASC, created_at ASC',
        )
        .bind(novel.id)
        .all<{ id: string; title: string; content: string; sort: number; status: string }>()
      if (method === 'GET') {
        return ok({ novel, chapters })
      }
      const body = await readJson(request)
      if (!body) return fail('请求格式不对')
      const title = body.title === undefined ? novel.title : String(body.title).trim()
      const intro = body.intro === undefined ? novel.intro : String(body.intro).trim()
      const category =
        body.category === undefined ? novel.category || '其他' : String(body.category).trim()
      const allowedCategories = ['小说', '散文', '随笔', '诗歌', '剧本', '纪实', '校园', '青春', '成长', '友情', '家庭', '社会', '其他']
      if (!allowedCategories.includes(category)) return fail('分类不对')
      if (!title) return fail('标题不能为空')
      if (title.length > NOVEL_TITLE_MAX) return fail(`书名最多 ${NOVEL_TITLE_MAX} 个字`)
      if (intro.length > NOVEL_INTRO_MAX) return fail(`简介最多 ${NOVEL_INTRO_MAX} 个字`)
      const changed: string[] = []
      if (title !== novel.title) changed.push('标题')
      if (intro !== novel.intro) changed.push('简介')
      if (category !== (novel.category || '其他')) changed.push('分类')
      const at = nowIso()
      let sortChanged = false
      for (const raw of Array.isArray(body.chapters) ? body.chapters : []) {
        const item = raw as Record<string, unknown>
        const chapterId = String(item.id ?? '')
        const old = chapters.find((c) => c.id === chapterId)
        if (!old) return fail('章节不在了', 404)
        const nextTitle = item.title === undefined ? old.title : String(item.title).trim()
        const nextContent = item.content === undefined ? old.content : String(item.content)
        const nextSort =
          item.sort === undefined ? old.sort : Math.floor(Number(item.sort))
        if (!nextTitle) return fail('章节标题不能为空')
        if (nextTitle.length > CHAPTER_TITLE_MAX) return fail(`章节标题最多 ${CHAPTER_TITLE_MAX} 个字`)
        if (nextContent.length > CHAPTER_BODY_MAX) return fail('这一章太长了')
        if (!Number.isFinite(nextSort) || nextSort < 0) return fail('章节顺序不对')
        if (nextTitle !== old.title || nextContent !== old.content || nextSort !== old.sort) {
          if (nextSort !== old.sort) sortChanged = true
          changed.push(`章节「${nextTitle}」`)
          await db
            .prepare(
              'UPDATE novel_chapters SET title = ?, content = ?, sort = ?, word_count = ?, updated_at = ? WHERE id = ? AND novel_id = ?',
            )
            .bind(nextTitle, nextContent, nextSort, countWords(nextContent), at, old.id, novel.id)
            .run()
        }
      }
      if (sortChanged) changed.push('章节顺序')
      if (changed.length === 0) return ok({ changed: false })
      await db
        .prepare(
          `UPDATE novels SET title = ?, intro = ?, category = ?, updated_at = ?,
             word_count = (SELECT COALESCE(SUM(word_count), 0) FROM novel_chapters WHERE novel_id = ?)
           WHERE id = ?`,
        )
        .bind(title, intro, category, at, novel.id, novel.id)
        .run()
      if (novel.author_id !== me!.id) {
        await db
          .prepare(
            `INSERT INTO notifications
               (id, user_id, type, target_type, target_id, actor_name, body, category, created_at)
             VALUES (?, ?, 'edit', 'novel', ?, ?, ?, 'system', ?)`,
          )
          .bind(
            randomHex(8),
            novel.author_id,
            novel.id,
            me!.name,
            `管理员在审核时修改了你的作品《${title}》的${Array.from(new Set(changed)).join('、')}`,
            at,
          )
          .run()
      }
      return ok({ changed: true, title, intro, category, chapters: changed })
    }

    // 整本审核
    const reviewNovel = /^\/admin\/novels\/([a-z0-9]+)\/review$/.exec(path)
    if (reviewNovel && method === 'POST') {
      const denied = need('content:publish')
      if (denied) return denied
      const body = await readJson(request)
      if (!body) return fail('请求格式不对')
      const action = String(body.action ?? '')
      if (action !== 'approve' && action !== 'reject') return fail('参数不对')
      const note = typeof body.note === 'string' ? body.note.trim().slice(0, 200) : ''
      if (action === 'reject' && !note) return fail('驳回要写理由')

      const novel = await db
        .prepare('SELECT id, status, author_id FROM novels WHERE id = ?')
        .bind(reviewNovel[1])
        .first<{ id: string; status: string; author_id: string }>()
      if (!novel) return fail('作品不在了', 404)
      if (novel.status !== 'pending') return fail('这本作品不在待审队列里', 400)
      if (action === 'approve') {
        const suspended = await publishDeniedForUser(db, novel.author_id)
        if (suspended) return suspended
        const missingAgreements = await missingBookAgreements(db, novel.author_id)
        const agreementDenied = bookAgreementDenied(missingAgreements)
        if (agreementDenied) return agreementDenied
      }

      const at = nowIso()
      if (action === 'approve') {
        await db
          .prepare(
            `UPDATE novels SET status = 'published', published_at = COALESCE(published_at, ?),
               review_note = NULL, updated_at = ? WHERE id = ?`,
          )
          .bind(at, at, novel.id)
          .run()
        await db
          .prepare(
            "UPDATE novel_chapters SET status = 'published', review_note = NULL, updated_at = ? WHERE novel_id = ? AND status = 'pending'",
          )
          .bind(at, novel.id)
          .run()
        return ok({ status: 'published' })
      }

      await db
        .prepare("UPDATE novels SET status = 'rejected', review_note = ?, updated_at = ? WHERE id = ?")
        .bind(note, at, novel.id)
        .run()
      await db
        .prepare(
          "UPDATE novel_chapters SET status = 'draft', review_note = ?, updated_at = ? WHERE novel_id = ? AND status = 'pending'",
        )
        .bind(note, at, novel.id)
        .run()
      return ok({ status: 'rejected' })
    }

    // 单章审核
    const reviewChapter = /^\/admin\/novels\/([a-z0-9]+)\/chapters\/([a-z0-9]+)\/review$/.exec(path)
    if (reviewChapter && method === 'POST') {
      const denied = need('content:publish')
      if (denied) return denied
      const body = await readJson(request)
      if (!body) return fail('请求格式不对')
      const action = String(body.action ?? '')
      if (action !== 'approve' && action !== 'reject') return fail('参数不对')
      const note = typeof body.note === 'string' ? body.note.trim().slice(0, 200) : ''
      if (action === 'reject' && !note) return fail('驳回要写理由')

      const chapter = await db
        .prepare(
          `SELECT c.id, c.status, n.author_id
           FROM novel_chapters c JOIN novels n ON n.id = c.novel_id
           WHERE c.id = ? AND c.novel_id = ?`,
        )
        .bind(reviewChapter[2], reviewChapter[1])
        .first<{ id: string; status: string; author_id: string }>()
      if (!chapter) return fail('章节不在了', 404)
      if (chapter.status !== 'pending') return fail('这一章不在待审队列里', 400)
      if (action === 'approve') {
        const suspended = await publishDeniedForUser(db, chapter.author_id)
        if (suspended) return suspended
        const missingAgreements = await missingBookAgreements(db, chapter.author_id)
        const agreementDenied = bookAgreementDenied(missingAgreements)
        if (agreementDenied) return agreementDenied
      }

      const at = nowIso()
      if (action === 'approve') {
        await db
          .prepare(
            "UPDATE novel_chapters SET status = 'published', review_note = NULL, updated_at = ? WHERE id = ?",
          )
          .bind(at, chapter.id)
          .run()
        await db
          .prepare(
            `UPDATE novels SET status = 'published', published_at = COALESCE(published_at, ?),
               review_note = NULL, updated_at = ? WHERE id = ?`,
          )
          .bind(at, at, reviewChapter[1])
          .run()
        return ok({ status: 'published' })
      }

      await db
        .prepare(
          "UPDATE novel_chapters SET status = 'rejected', review_note = ?, updated_at = ? WHERE id = ?",
        )
        .bind(note, at, chapter.id)
        .run()
      return ok({ status: 'rejected' })
    }

    if (path === '/admin/publish' && method === 'POST') {
      const denied = need('content:publish')
      if (denied) return denied
      const body = await readJson(request)
      if (!body || typeof body.content !== 'object') return fail('请求格式不对')
      const check = validateContent(body.content)
      if (!check.ok) {
        return fail(`内容校验没通过：${check.errors.slice(0, 3).join('；')}`)
      }
      const raw = JSON.stringify(check.data)

      // 冲突检测：客户端基于的版本已经不是最新的
      const baseUpdatedAt = typeof body.baseUpdatedAt === 'string' ? body.baseUpdatedAt : ''
      if (baseUpdatedAt) {
        const latest = await db
          .prepare('SELECT content FROM documents ORDER BY version DESC LIMIT 1')
          .first<{ content: string }>()
        if (latest) {
          let latestUpdatedAt = ''
          try {
            latestUpdatedAt = (JSON.parse(latest.content) as { updatedAt?: string }).updatedAt ?? ''
          } catch {
            latestUpdatedAt = ''
          }
          if (latestUpdatedAt && latestUpdatedAt !== baseUpdatedAt) {
            return json(
              {
                ok: false,
                error: '线上内容已经被更新过了',
                code: 'conflict',
                latestUpdatedAt,
              },
              409,
            )
          }
        }
      }

      await db
        .prepare('INSERT INTO documents (content, published_at, published_by) VALUES (?, ?, ?)')
        .bind(raw, nowIso(), me!.id)
        .run()
      await db
        .prepare('INSERT INTO activity (id, user_id, user_name, action, detail, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(randomHex(8), me!.id, me!.name, 'publish', '发布了一版内容', nowIso())
        .run()
      const row = await db
        .prepare('SELECT version FROM documents ORDER BY version DESC LIMIT 1')
        .first<{ version: number }>()
      return ok({ version: row?.version ?? 0 })
    }

    if (path === '/admin/activity' && method === 'GET') {
      const denied = need('content:publish')
      if (denied) return denied
      const rows = await db
        .prepare(
          'SELECT id, user_name, action, detail, created_at FROM activity ORDER BY created_at DESC LIMIT 50',
        )
        .all<{
          id: string
          user_name: string | null
          action: string
          detail: string | null
          created_at: string
        }>()
      return ok({
        activity: rows.map((r) => ({
          id: r.id,
          userName: r.user_name ?? '系统',
          action: r.action,
          detail: r.detail ?? '',
          createdAt: r.created_at,
        })),
      })
    }

    if (path === '/admin/versions' && method === 'GET') {
      const denied = need('content:publish')
      if (denied) return denied
      const rows = await db
        .prepare(
          `SELECT d.version, d.published_at, d.published_by, LENGTH(d.content) AS size,
                  u.name AS publisher
           FROM documents d JOIN users u ON u.id = d.published_by
           WHERE d.published_by IS NOT NULL
           ORDER BY d.version DESC LIMIT 20`,
        )
        .all<{
          version: number
          published_at: string
          published_by: string | null
          size: number
          publisher: string | null
        }>()
      return ok({
        versions: rows.map((r) => ({
          version: r.version,
          publishedAt: r.published_at,
          publisher: r.publisher ?? '系统',
          size: Number(r.size ?? 0),
        })),
      })
    }

    if (path === '/admin/rollback' && method === 'POST') {
      const denied = need('content:publish')
      if (denied) return denied
      const body = await readJson(request)
      if (!body) return fail('请求格式不对')
      const target = Number(body.version)
      const row = await db
        .prepare('SELECT content FROM documents WHERE version = ?')
        .bind(target)
        .first<{ content: string }>()
      if (!row) return fail('找不到这个版本', 404)
      await db
        .prepare('INSERT INTO documents (content, published_at, published_by) VALUES (?, ?, ?)')
        .bind(row.content, nowIso(), me!.id)
        .run()
      const fresh = await db
        .prepare('SELECT version FROM documents ORDER BY version DESC LIMIT 1')
        .first<{ version: number }>()
      return ok({ version: fresh?.version ?? 0 })
    }

    if (path === '/admin/keys' && method === 'GET') {
      const denied = need('keys:issue')
      if (denied) return denied
      const rows = await db
        .prepare(
          `SELECT k.*, u.name AS used_by_name FROM activation_keys k
           LEFT JOIN users u ON u.id = k.used_by
           ORDER BY k.created_at DESC LIMIT 200`,
        )
        .all<Record<string, unknown>>()
      return ok({
        keys: rows.map((r) => ({
          code: r.code,
          kind: r.kind,
          spec: r.spec ?? null,
          specLabel: specLabelOf(r.spec),
          note: r.note,
          createdAt: r.created_at,
          usedAt: r.used_at,
          usedBy: r.used_by_name ?? null,
          expiresAt: r.expires_at,
        })),
      })
    }

    if (path === '/admin/keys' && method === 'POST') {
      const denied = need('keys:issue')
      if (denied) return denied
      const body = await readJson(request)
      if (!body) return fail('请求格式不对')
      let kind = 'member'
      let specJson = ''
      if (body.kind === 'admin') {
        if (me!.role !== 'superadmin') return fail('没有权限发放管理员密钥', 403)
        const perms = Array.isArray(body.perms)
          ? (body.perms as unknown[]).filter((p): p is AdminPerm =>
              ALL_PERMS.includes(p as AdminPerm),
            )
          : []
        if (perms.length === 0) return fail('至少要给一项权限')
        kind = 'admin'
        specJson = JSON.stringify({ kind: 'admin', perms })
      } else {
        const spec =
          normaliseSpec({
            kind: body.kind,
            role: body.role,
            season: body.season,
            grade: body.grade,
            klass: body.klass,
            memberId: body.memberId,
            memberName: body.memberName,
          }) ?? { kind: 'member', grade: 0, klass: 0 }
        kind = spec.kind
        specJson = JSON.stringify(spec)
      }
      const count = Math.min(50, Math.max(1, Number(body.count) || 1))
      const days = Math.min(365, Math.max(1, Number(body.expiresInDays) || 30))
      const note = typeof body.note === 'string' ? body.note.slice(0, 40) : ''
      const keys = await issueKeys(db, kind, specJson, count, days, note, me!.id)
      return ok({ keys })
    }

    const revokeKey = /^\/admin\/keys\/([A-Za-z0-9-]+)$/.exec(path)
    if (revokeKey && method === 'DELETE') {
      await db
        .prepare('DELETE FROM activation_keys WHERE code = ? AND used_by IS NULL')
        .bind(revokeKey[1].toUpperCase())
        .run()
      return ok()
    }

    if (path === '/admin/comments' && method === 'GET') {
      const denied = need('comments:review')
      if (denied) return denied
      const status = url.searchParams.get('status') ?? 'pending'
      const rows = await db
        .prepare(
          `SELECT c.id, c.body, c.status, c.created_at, c.target_type, c.target_id,
                  u.name AS author
           FROM comments c JOIN users u ON u.id = c.user_id
           WHERE c.status = ? ORDER BY c.created_at DESC LIMIT 200`,
        )
        .bind(status)
        .all<Record<string, unknown>>()
      return ok({
        comments: rows.map((r) => ({
          id: r.id,
          body: r.body,
          status: r.status,
          createdAt: r.created_at,
          targetType: r.target_type,
          targetId: r.target_id,
          author: r.author,
        })),
      })
    }

    const moderate = /^\/admin\/comments\/([a-z0-9]+)$/.exec(path)
    if (moderate && method === 'POST') {
      const denied = need('comments:review')
      if (denied) return denied
      const body = await readJson(request)
      if (!body) return fail('请求格式不对')
      const status = String(body.status ?? '')
      if (status === 'delete') {
        await db.prepare('DELETE FROM comments WHERE id = ?').bind(moderate[1]).run()
        return ok()
      }
      const comment = await db
        .prepare(
          `SELECT c.body, c.user_id, c.target_type, c.target_id, c.status, u.name AS author
           FROM comments c JOIN users u ON u.id = c.user_id WHERE c.id = ?`,
        )
        .bind(moderate[1])
        .first<{
          body: string
          user_id: string
          target_type: string
          target_id: string
          status: string
          author: string
        }>()
      if (!comment) return fail('评论不在了', 404)
      const nextBody =
        body.body === undefined && body.text === undefined
          ? undefined
          : String(body.body ?? body.text ?? '').trim()
      if (nextBody !== undefined) {
        if (!nextBody) return fail('评论内容不能为空')
        if (nextBody.length > MAX_COMMENT) return fail(`最多 ${MAX_COMMENT} 个字`)
        if (nextBody !== comment.body) {
          await db.prepare('UPDATE comments SET body = ? WHERE id = ?').bind(nextBody, moderate[1]).run()
          if (comment.user_id !== me!.id) {
            await db
              .prepare(
                `INSERT INTO notifications
                   (id, user_id, type, target_type, target_id, actor_name, body, category, created_at)
                 VALUES (?, ?, 'edit', ?, ?, ?, ?, 'system', ?)`,
              )
              .bind(
                randomHex(8),
                comment.user_id,
                comment.target_type,
                comment.target_id,
                me!.name,
                '管理员在审核时修改了你的评论',
                nowIso(),
              )
              .run()
          }
          return ok({ changed: true })
        }
        if (!status) return ok({ changed: false })
      }
      if (!['published', 'hidden', 'pending'].includes(status)) return fail('参数不对')
      await db
        .prepare('UPDATE comments SET status = ? WHERE id = ?')
        .bind(status, moderate[1])
        .run()
      if (status === 'published' && comment.status !== 'published') {
        await notifyMentions(db, {
          text: comment.body,
          actorId: comment.user_id,
          actorName: comment.author,
          targetType: comment.target_type,
          targetId: comment.target_id,
        })
      }
      return ok()
    }

    if (path === '/admin/users' && method === 'GET') {
      const denied = need('users:view')
      if (denied) return denied
      const rows = await db
        .prepare(
          `SELECT u.id, u.uid, u.name, u.avatar, u.title, u.titles, u.shown_titles, u.role, u.verified, u.created_at,
                  u.badge_style, u.title_styles, u.avatar_frame, u.avatar_frame_until,
                  u.plates, u.title_expires, u.plate_expires, u.sponsor_until, u.member_id,
                  u.warnings, u.interaction_until, u.publish_until, u.frozen_until,
                  u.novel_review_exempt,
                  IFNULL(s.points, 0) AS points, IFNULL(s.member_points, 0) AS member_points,
                  k.code AS key_code
           FROM users u
           LEFT JOIN user_stats s ON s.user_id = u.id
           LEFT JOIN activation_keys k ON k.used_by = u.id
           ORDER BY u.uid ASC
           LIMIT 500`,
        )
        .all<Record<string, unknown>>()
      return ok({
        users: rows.map((r) => ({
          id: r.id,
          uid: formatUid(r.uid as number | null),
          name: r.name,
          // 头像可能是 data URL，管理列表不需要完整图片；否则 500 个用户会很慢
          avatar: (r.avatar as string | null)?.startsWith('data:') ? null : ((r.avatar as string | null) ?? null),
          role: r.role,
          verified: r.verified === 1,
          novelReviewExempt: Number(r.novel_review_exempt ?? 0) === 1,
          hasInlineAvatar: Boolean((r.avatar as string | null)?.startsWith('data:')),
          label: (r.title as string | null) || describeUid(r.uid as number | null).label,
          perms: parsePerms(r.perms as string | null),
          badgeStyle: (r.badge_style as string | null) ?? null,
          titleStyles: parseTitleStyles(r.title_styles as string | null),
          avatarFrame: (r.avatar_frame as string | null) ?? null,
          avatarFrameUntil: (r.avatar_frame_until as string | null) ?? null,
          plates: parsePlates(r.plates as string | null),
          titleExpires: (() => {
            try {
              return JSON.parse((r.title_expires as string | null) ?? '{}') as Record<string, string>
            } catch {
              return {}
            }
          })(),
          plateExpires: (() => {
            try {
              return JSON.parse((r.plate_expires as string | null) ?? '{}') as Record<string, string>
            } catch {
              return {}
            }
          })(),
          sponsorUntil: (r.sponsor_until as string | null) ?? null,
          points: Number(r.points ?? 0),
          memberPoints: Number(r.member_points ?? 0),
          title: (r.title as string | null) ?? null,
          titles: parseTitles(r.titles as string | null, r.title as string | null),
          shownTitles: parseShown(
            r.shown_titles as string | null,
            r.titles as string | null,
            r.title as string | null,r.title_expires as string | null
          ),
          memberId: (r.member_id as string | null) ?? null,
          keyCode: (r.key_code as string | null) ?? null,
          warnings: Number(r.warnings ?? 0),
          interactionUntil: (r.interaction_until as string | null) ?? null,
          publishUntil: (r.publish_until as string | null) ?? null,
          frozenUntil: (r.frozen_until as string | null) ?? null,
          createdAt: r.created_at,
        })),
      })
    }

    if (path === '/admin/user-avatars' && method === 'GET') {
      const denied = need('users:view')
      if (denied) return denied
      const ids = (url.searchParams.get('ids') ?? '')
        .split(',')
        .map((id) => id.trim())
        .filter((id) => /^[a-z0-9]{1,40}$/.test(id))
        .slice(0, 40)
      if (ids.length === 0) return ok({ avatars: {} })
      const rows = await db
        .prepare(`SELECT id, avatar FROM users WHERE id IN (${ids.map(() => '?').join(',')})`)
        .bind(...ids)
        .all<{ id: string; avatar: string | null }>()
      const avatars: Record<string, string> = {}
      for (const row of rows) {
        if (row.avatar?.startsWith('data:')) avatars[row.id] = row.avatar
      }
      return ok({ avatars })
    }

    const patchUser = /^\/admin\/users\/([a-z0-9]+)$/.exec(path)
    if (patchUser && method === 'POST') {
      const body = await readJson(request)
      if (!body) return fail('请求格式不对')
      const target = await db
        .prepare('SELECT * FROM users WHERE id = ?')
        .bind(patchUser[1])
        .first<UserRow>()
      if (!target) return fail('找不到这个账号', 404)

      if (typeof body.name === 'string') {
        const name = cleanName(body.name)
        if (!name) return fail('昵称需要 2–12 个字符')
        const taken = await db
          .prepare('SELECT id FROM users WHERE name = ? AND id <> ?')
          .bind(name, target.id)
          .first<{ id: string }>()
        if (taken) return fail('这个昵称已经有人用了', 409)
        await db.prepare('UPDATE users SET name = ? WHERE id = ?').bind(name, target.id).run()
      }

      if (typeof body.password === 'string' && body.password.length > 0) {
        const password = cleanPassword(body.password)
        if (!password) return fail('新密码至少 6 位')
        const salt = randomHex(16)
        const hash = await hashPassword(password, salt)
        await db
          .prepare('UPDATE users SET password_hash = ?, salt = ? WHERE id = ?')
          .bind(hash, salt, target.id)
          .run()
      }

      if (typeof body.verified === 'boolean') {
        await db
          .prepare('UPDATE users SET verified = ? WHERE id = ?')
          .bind(body.verified ? 1 : 0, target.id)
          .run()
      }
      if (typeof body.novelReviewExempt === 'boolean') {
        await db
          .prepare('UPDATE users SET novel_review_exempt = ? WHERE id = ?')
          .bind(body.novelReviewExempt ? 1 : 0, target.id)
          .run()
      }

      if (Array.isArray(body.titles)) {
        const list = (body.titles as unknown[])
          .map((t) => (typeof t === 'string' ? t.trim() : ''))
          .filter((t) => t.length > 0 && t.length <= 20)
          .slice(0, MAX_TITLES)
        const current = parseTitles(target.titles, target.title)
        // 展示列表里被删掉的称号要跟着清理
        const shownRaw = target.shown_titles
        let shown: string[] = []
        try {
          shown = shownRaw ? (JSON.parse(shownRaw) as string[]) : []
        } catch {
          shown = []
        }
        const stillShown = shown.filter((t) => list.includes(t))
        await db
          .prepare('UPDATE users SET titles = ?, shown_titles = ?, title = NULL WHERE id = ?')
          .bind(
            JSON.stringify(list),
            JSON.stringify(stillShown.length ? stillShown : list.slice(0, 1)),
            target.id,
          )
          .run()

        const days = numberOf(body.titleDays, 0)
        let expires: Record<string, string> = {}
        try {
          expires = target.title_expires ? (JSON.parse(target.title_expires) as Record<string, string>) : {}
        } catch {
          expires = {}
        }
        const addedTitles = list.filter((t) => !current.includes(t))
        for (const t of addedTitles) {
          if (days > 0) expires[t] = new Date(Date.now() + days * 86400_000).toISOString()
          else delete expires[t]
        }
        for (const t of Object.keys(expires)) {
          if (!list.includes(t)) delete expires[t]
        }
        await db
          .prepare('UPDATE users SET title_expires = ? WHERE id = ?')
          .bind(JSON.stringify(expires), target.id)
          .run()

        // 新称号通知
        const added = list.filter((t) => !current.includes(t))
        if (added.length > 0 && !isShadowAdmin(me)) {
          await db
            .prepare(
              `INSERT INTO notifications (id, user_id, type, actor_name, body, category, created_at)
               VALUES (?, ?, 'title', ?, ?, 'system', ?)`,
            )
            .bind(
              randomHex(8),
              target.id,
              me!.name,
              `恭喜获得新称号「${added[0]}」，去主页看看吧`,
              nowIso(),
            )
            .run()
        }
        void current
      }

      if (body.titleStyles && typeof body.titleStyles === 'object') {
        const clean: Record<string, string> = {}
        for (const [k, v] of Object.entries(body.titleStyles as Record<string, unknown>)) {
          if (typeof v === 'string' && BADGE_STYLES.includes(v)) clean[k] = v
        }
        await db
          .prepare('UPDATE users SET title_styles = ? WHERE id = ?')
          .bind(JSON.stringify(clean), target.id)
          .run()
      }

      if (body.skinVip !== undefined || body.skinSvip !== undefined) {
        if (body.skinVip !== undefined) {
          await db
            .prepare('UPDATE users SET skin_vip = ? WHERE id = ?')
            .bind(body.skinVip ? 1 : 0, target.id)
            .run()
        }
        if (body.skinSvip !== undefined) {
          await db
            .prepare('UPDATE users SET skin_svip = ? WHERE id = ?')
            .bind(body.skinSvip ? 1 : 0, target.id)
            .run()
        }
      }

      if (Array.isArray(body.plates)) {
        const list = (body.plates as unknown[])
          .filter((x): x is string => typeof x === 'string')
          .filter((x) => BADGE_STYLES.includes(x))
        const unique = Array.from(new Set(list))
        const days = numberOf(body.plateDays, 0)
        let expires: Record<string, string> = {}
        try {
          expires = target.plate_expires
            ? (JSON.parse(target.plate_expires) as Record<string, string>)
            : {}
        } catch {
          expires = {}
        }
        for (const plate of Object.keys(expires)) {
          if (!unique.includes(plate)) delete expires[plate]
        }
        const previous = parsePlates(target.plates)
        for (const plate of unique) {
          if (previous.includes(plate)) continue
          if (days > 0) expires[plate] = new Date(Date.now() + days * 86400_000).toISOString()
        }
        await db
          .prepare('UPDATE users SET plates = ?, plate_expires = ? WHERE id = ?')
          .bind(JSON.stringify(unique), JSON.stringify(expires), target.id)
          .run()
      }

      if (typeof body.avatarFrame === 'string' || body.avatarFrame === null) {
        const value = body.avatarFrame === null ? null : String(body.avatarFrame)
        const days = numberOf(body.avatarFrameDays, 0)
        const until =
          value && days > 0 ? new Date(Date.now() + days * 86400_000).toISOString() : null
        const allowed = [null, 'ring-gold', 'ring-neon', 'ring-silver']
        if (!allowed.includes(value)) return fail('头像框不认识')
        await db
          .prepare('UPDATE users SET avatar_frame = ?, avatar_frame_until = ? WHERE id = ?')
          .bind(value, until, target.id)
          .run()
      }

      if (typeof body.badgeStyle === 'string' || body.badgeStyle === null) {
        const allowed = [
          'auto',
          'crew',
          'member',
          'vip',
          'svip',
          'gold',
          'emerald',
          'silver',
          'neon',
          'rosy',
          'plain',
        ]
        const value = body.badgeStyle === null ? null : String(body.badgeStyle)
        if (value !== null && !allowed.includes(value)) return fail('铭牌样式不认识')
        await db
          .prepare('UPDATE users SET badge_style = ? WHERE id = ?')
          .bind(value === 'auto' ? null : value, target.id)
          .run()
      }

      if (body.memberId !== undefined) {
        if (me!.role !== 'superadmin' && !can(me, 'users')) {
          return fail('没有权限绑定成员', 403)
        }
        const next =
          body.memberId === null || body.memberId === ''
            ? null
            : String(body.memberId).slice(0, 64)
        if (next) {
          // 一个成员只允许绑一个账号
          await db
            .prepare('UPDATE users SET member_id = NULL WHERE member_id = ? AND id <> ?')
            .bind(next, target.id)
            .run()
        }
        await db
          .prepare('UPDATE users SET member_id = ? WHERE id = ?')
          .bind(next, target.id)
          .run()
      }

      if (typeof body.role === 'string') {
        if (me!.role !== 'superadmin') return fail('只有总管理员能改身份', 403)
        if (body.role === 'admin' || body.role === 'visitor') {
          if (target.role === 'superadmin') return fail('不能修改总管理员的身份', 403)
          await db
            .prepare('UPDATE users SET role = ? WHERE id = ?')
            .bind(body.role, target.id)
            .run()
        } else {
          return fail('身份只能是 admin 或 visitor')
        }
      }

      if (Array.isArray(body.perms)) {
        if (me!.role !== 'superadmin') return fail('只有总管理员能改权限', 403)
        const perms = (body.perms as unknown[]).filter((p): p is AdminPerm =>
          ALL_PERMS.includes(p as AdminPerm),
        )
        await db
          .prepare('UPDATE users SET perms = ? WHERE id = ?')
          .bind(JSON.stringify(perms), target.id)
          .run()
      }
      if (body.titleExpires && typeof body.titleExpires === 'object') {
        await db
          .prepare('UPDATE users SET title_expires = ? WHERE id = ?')
          .bind(JSON.stringify(body.titleExpires), target.id)
          .run()
      }

      if (body.plateExpires && typeof body.plateExpires === 'object') {
        await db
          .prepare('UPDATE users SET plate_expires = ? WHERE id = ?')
          .bind(JSON.stringify(body.plateExpires), target.id)
          .run()
      }

      if (typeof body.avatarFrameUntil === 'string' || body.avatarFrameUntil === null) {
        await db
          .prepare('UPDATE users SET avatar_frame_until = ? WHERE id = ?')
          .bind(body.avatarFrameUntil, target.id)
          .run()
      }

      if (typeof body.skinVipUntil === 'string' || body.skinVipUntil === null) {
        await db
          .prepare('UPDATE users SET skin_vip_until = ? WHERE id = ?')
          .bind(body.skinVipUntil, target.id)
          .run()
      }

      if (typeof body.skinSvipUntil === 'string' || body.skinSvipUntil === null) {
        await db
          .prepare('UPDATE users SET skin_svip_until = ? WHERE id = ?')
          .bind(body.skinSvipUntil, target.id)
          .run()
      }

      if (typeof body.sponsorUntil === 'string') {
        await db
          .prepare('UPDATE users SET sponsor_until = ? WHERE id = ?')
          .bind(body.sponsorUntil, target.id)
          .run()
      }

      return ok()
    }

    if (path === '/admin/tasks' && method === 'GET') {
      const denied = need('users:edit')
      if (denied) return denied
      const rows = await db
        .prepare('SELECT kind, title, points, daily_limit, active FROM point_tasks ORDER BY kind')
        .all<{
          kind: string
          title: string
          points: number
          daily_limit: number
          active: number
        }>()
      return ok({
        tasks: rows.map((r) => ({
          kind: r.kind,
          title: r.title,
          points: Number(r.points),
          dailyLimit: Number(r.daily_limit),
          active: Number(r.active) === 1,
        })),
      })
    }

    if (path === '/admin/tasks' && method === 'POST') {
      const denied = need('users:edit')
      if (denied) return denied
      const body = await readJson(request)
      const kind = String(body?.kind ?? '').trim()
      if (!kind) return fail('参数不对')
      const title = String(body?.title ?? kind).slice(0, 20)
      await db
        .prepare(
          `INSERT INTO point_tasks (kind, title, points, daily_limit, active)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(kind) DO UPDATE SET
             title = excluded.title, points = excluded.points,
             daily_limit = excluded.daily_limit, active = excluded.active`,
        )
        .bind(
          kind,
          title,
          Math.max(0, numberOf(body?.points, 0)),
          Math.max(0, numberOf(body?.dailyLimit, 1)),
          body?.active === false ? 0 : 1,
        )
        .run()
      return ok({})
    }

    if (path === '/admin/products' && method === 'GET') {
      const denied = need('content:publish')
      if (denied) return denied
      const rows = await db
        .prepare(
          `SELECT id, title, description, price, currency, kind, value, duration_days, active, sort, image
           FROM products ORDER BY active DESC, sort ASC, price ASC`,
        )
        .all<Record<string, unknown>>()
      return ok({
        products: rows.map((r) => ({
          id: r.id,
          title: r.title,
          description: r.description ?? '',
          price: Number(r.price ?? 0),
          currency: r.currency,
          kind: r.kind,
          value: r.value,
          durationDays: Number(r.duration_days ?? 0),
          active: Number(r.active ?? 1) === 1,
          sort: Number(r.sort ?? 0),
          image: (r.image as string | null) ?? null,
        })),
      })
    }

    if (path === '/admin/products' && method === 'POST') {
      const denied = need('content:publish')
      if (denied) return denied
      const body = await readJson(request)
      if (!body) return fail('请求格式不对')
      const title = String(body.title ?? '').trim().slice(0, 40)
      if (!title) return fail('商品名不能为空')
      const id = String(body.id ?? '').trim() || randomHex(6)
      const values = [
        title,
        String(body.description ?? '').slice(0, 120),
        Math.max(0, numberOf(body.price, 0)),
        body.currency === 'member' ? 'member' : 'points',
        String(body.kind ?? 'nameplate'),
        body.value ? String(body.value) : null,
        Math.max(0, numberOf(body.durationDays, 0)),
        body.active === false ? 0 : 1,
        numberOf(body.sort, 0),
        body.image ? String(body.image) : null,
      ] as const
      await db
        .prepare(
          `INSERT INTO products (id, title, description, price, currency, kind, value, duration_days, active, sort, image, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             title = excluded.title, description = excluded.description,
             price = excluded.price, currency = excluded.currency,
             kind = excluded.kind, value = excluded.value,
             duration_days = excluded.duration_days, active = excluded.active,
             sort = excluded.sort, image = excluded.image`,
        )
        .bind(id, ...values, nowIso())
        .run()
      return ok({ id })
    }

    if (path === '/admin/products/batch' && method === 'POST') {
      const denied = need('content:publish')
      if (denied) return denied
      const body = await readJson(request)
      const ids = Array.isArray(body?.ids) ? (body!.ids as unknown[]).map(String) : []
      const active = body?.active === true ? 1 : 0
      for (const id of ids) {
        await db.prepare('UPDATE products SET active = ? WHERE id = ?').bind(active, id).run()
      }
      return ok({ count: ids.length })
    }

    const toggleProduct = /^\/admin\/products\/([a-z0-9-]+)$/.exec(path)
    if (toggleProduct && method === 'POST') {
      const denied = need('content:publish')
      if (denied) return denied
      const body = await readJson(request)
      await db
        .prepare('UPDATE products SET active = ? WHERE id = ?')
        .bind(body?.active === false ? 0 : 1, toggleProduct[1])
        .run()
      return ok({})
    }

    const removeProduct = /^\/admin\/products\/([a-z0-9-]+)$/.exec(path)
    if (removeProduct && method === 'DELETE') {
      const denied = need('content:publish')
      if (denied) return denied
      await db.prepare('DELETE FROM products WHERE id = ?').bind(removeProduct[1]).run()
      return ok({})
    }

    if (path === '/admin/sponsor' && method === 'POST') {
      const denied = need('users:edit')
      if (denied) return denied
      const body = await readJson(request)
      const userId = String(body?.userId ?? '')
      if (!userId) return fail('参数不对')
      if (body?.revoke === true) {
        await db
          .prepare('UPDATE users SET sponsor_until = NULL, sponsor_since = NULL WHERE id = ?')
          .bind(userId)
          .run()
        return ok({ sponsorUntil: null })
      }
      const days = Math.max(1, Math.min(3650, numberOf(body?.days, 30)))
      const row = await db
        .prepare('SELECT sponsor_until FROM users WHERE id = ?')
        .bind(userId)
        .first<{ sponsor_until: string | null }>()
      const base =
        row?.sponsor_until && new Date(row.sponsor_until).getTime() > Date.now()
          ? new Date(row.sponsor_until).getTime()
          : Date.now()
      const until = new Date(base + days * 86400_000).toISOString()
      const already = await db
        .prepare('SELECT sponsor_since FROM users WHERE id = ?')
        .bind(userId)
        .first<{ sponsor_since: string | null }>()
      const since = already?.sponsor_since ?? nowIso()
      await db
        .prepare('UPDATE users SET sponsor_until = ?, sponsor_since = ? WHERE id = ?')
        .bind(until, since, userId)
        .run()
      return ok({ sponsorUntil: until })
    }

    if (path === '/admin/points' && method === 'POST') {
      const denied = need('users:edit')
      if (denied) return denied
      const body = await readJson(request)
      const userId = String(body?.userId ?? '')
      const amount = numberOf(body?.amount, 0)
      const member = body?.member === true
      if (!userId || !amount) return fail('参数不对')
      const column = member ? 'member_points' : 'points'
      await db
        .prepare(
          `INSERT INTO user_stats (user_id, points, member_points, updated_at)
           VALUES (?, 0, 0, ?)
           ON CONFLICT(user_id) DO NOTHING`,
        )
        .bind(userId, nowIso())
        .run()
      await db
        .prepare(`UPDATE user_stats SET ${column} = ${column} + ?, updated_at = ? WHERE user_id = ?`)
        .bind(amount, nowIso(), userId)
        .run()
      return ok({})
    }

    const deleteUser = /^\/admin\/users\/([a-z0-9]+)$/.exec(path)
    if (deleteUser && method === 'DELETE') {
      const denied = need('users:delete')
      if (denied) return denied

      const target = await db
        .prepare('SELECT * FROM users WHERE id = ?')
        .bind(deleteUser[1])
        .first<UserRow>()
      if (!target) return fail('找不到这个账号', 404)
      if (target.id === me!.id) return fail('不能删除自己的账号', 400)
      if (target.role === 'superadmin') return fail('不能删除总管理员', 403)
      if (target.role === 'admin' && me!.role !== 'superadmin') {
        return fail('只有总管理员能删除管理员', 403)
      }

      // 不能把最后一个总管理员删掉（这里 target 已排除 superadmin，双保险）
      const supers = await db
        .prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'superadmin'")
        .first<{ n: number }>()
      if (Number(supers?.n ?? 0) === 0) return fail('系统里至少要有一个总管理员', 400)

      // 连带清理：会话、评论、点赞；激活密钥释放出来
      await db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(target.id).run()
      await db.prepare('DELETE FROM comments WHERE user_id = ?').bind(target.id).run()
      await db.prepare('DELETE FROM reactions WHERE user_id = ?').bind(target.id).run()

      // 书架的连带清理：自己的作品整本删，自己留下的互动也清掉
      const ownNovels = 'SELECT id FROM novels WHERE author_id = ?'
      await db
        .prepare(
          `DELETE FROM chapter_comments WHERE chapter_id IN
             (SELECT id FROM novel_chapters WHERE novel_id IN (${ownNovels}))`,
        )
        .bind(target.id)
        .run()
      await db
        .prepare(`DELETE FROM novel_chapters WHERE novel_id IN (${ownNovels})`)
        .bind(target.id)
        .run()
      await db
        .prepare(`DELETE FROM novel_likes WHERE novel_id IN (${ownNovels})`)
        .bind(target.id)
        .run()
      await db
        .prepare(`DELETE FROM novel_favorites WHERE novel_id IN (${ownNovels})`)
        .bind(target.id)
        .run()
      await db
        .prepare(`DELETE FROM novel_progress WHERE novel_id IN (${ownNovels})`)
        .bind(target.id)
        .run()
      await db.prepare('DELETE FROM novels WHERE author_id = ?').bind(target.id).run()
      await db.prepare('DELETE FROM chapter_comments WHERE user_id = ?').bind(target.id).run()
      await db.prepare('DELETE FROM novel_likes WHERE user_id = ?').bind(target.id).run()
      await db.prepare('DELETE FROM novel_favorites WHERE user_id = ?').bind(target.id).run()
      await db.prepare('DELETE FROM novel_progress WHERE user_id = ?').bind(target.id).run()

      await db
        .prepare('UPDATE activation_keys SET used_by = NULL, used_at = NULL WHERE used_by = ?')
        .bind(target.id)
        .run()
      await db.prepare('DELETE FROM users WHERE id = ?').bind(target.id).run()

      return ok({ deleted: target.id })
    }

    const changeUid = /^\/admin\/users\/([a-z0-9]+)\/uid$/.exec(path)
    if (changeUid && method === 'POST') {
      const deniedUid = need('users:uid')
      if (deniedUid) return deniedUid
      if (me!.role !== 'superadmin') return fail('只有总管理员能改编号', 403)
      const body = await readJson(request)
      if (!body) return fail('请求格式不对')
      const raw = Number(body.uid)
      if (!Number.isInteger(raw) || raw < 1 || raw > 99999) {
        return fail('编号要是 1–99999 的整数')
      }
      const taken = await db
        .prepare('SELECT id FROM users WHERE uid = ? AND id <> ?')
        .bind(raw, changeUid[1])
        .first<{ id: string }>()
      if (taken) return fail('这个编号已经被占用了', 409)
      const target = await db
        .prepare('SELECT id FROM users WHERE id = ?')
        .bind(changeUid[1])
        .first<{ id: string }>()
      if (!target) return fail('找不到这个账号', 404)
      await db.prepare('UPDATE users SET uid = ? WHERE id = ?').bind(raw, target.id).run()
      return ok({ uid: formatUid(raw) })
    }

    // 会员积分 → 普通积分 兑换比例
    if (path === '/admin/exchange-rate' && method === 'GET') {
      const denied = need('content:publish')
      if (denied) return denied
      return ok({
        rate: Math.max(1, Math.floor(Number(await getSetting(db, 'member_exchange_rate', '10')) || 10)),
      })
    }
    if (path === '/admin/exchange-rate' && method === 'POST') {
      const denied = need('content:publish')
      if (denied) return denied
      const body = await readJson(request)
      if (!body) return fail('请求格式不对')
      const rate = Math.floor(Number(body.rate))
      if (!Number.isFinite(rate) || rate < 1 || rate > 100000) {
        return fail('兑换比例要是 1~100000 的整数')
      }
      await db
        .prepare(
          "INSERT INTO settings (key, value) VALUES ('member_exchange_rate', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        )
        .bind(String(rate))
        .run()
      return ok({ rate })
    }

    if (path === '/admin/settings' && method === 'POST') {
      const body = await readJson(request)
      if (!body) return fail('请求格式不对')
      // 书架设置属于内容管理；评论审核开关保持原来的开放范围
      if (body.novelModeration !== undefined || body.novelReviewMode !== undefined) {
        const denied = need('content:publish')
        if (denied) return denied
      }
      const put = (key: string, value: string) =>
        db
          .prepare(
            'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
          )
          .bind(key, value)
          .run()
      if (body.moderation === 'on' || body.moderation === 'off') {
        await put('comment_moderation', body.moderation)
      }
      if (body.novelModeration === 'on' || body.novelModeration === 'off') {
        await put('novel_moderation', body.novelModeration)
      }
      if (body.novelReviewMode === 'book' || body.novelReviewMode === 'chapter') {
        await put('novel_review_mode', body.novelReviewMode)
      }
      return ok({
        moderation: await getSetting(db, 'comment_moderation', 'on'),
        novelModeration: await getSetting(db, 'novel_moderation', 'on'),
        novelReviewMode: await getSetting(db, 'novel_review_mode', 'book'),
      })
    }

    return fail('没有这个接口', 404)
  } catch (err) {
    const message = err instanceof Error ? err.message : '服务器出错了'
    return fail(message, 500)
  }
}

/* ---------------- 密钥生成 ---------------- */

async function issueKeys(
  db: DB,
  kind: string,
  specJson: string,
  count: number,
  days: number,
  note: string,
  createdBy: string,
): Promise<string[]> {
  const codes: string[] = []
  const expires = new Date(Date.now() + days * 86400_000).toISOString()
  for (let i = 0; i < count; i += 1) {
    let code = generateKey()
    // 极小概率撞码，最多重试几次
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const exists = await db
        .prepare('SELECT 1 AS x FROM activation_keys WHERE code = ?')
        .bind(code)
        .first<{ x: number }>()
      if (!exists) break
      code = generateKey()
    }
    await db
      .prepare(
        'INSERT INTO activation_keys (code, kind, spec, note, created_by, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      )
      .bind(code, kind, specJson, note, createdBy, nowIso(), expires)
      .run()
    codes.push(code)
  }
  return codes
}


/** 把密钥里存的规格 JSON 转成一句说明 */
function specLabelOf(raw: unknown): string {
  if (typeof raw !== 'string' || !raw) return '认证密钥'
  try {
    return describeSpec(normaliseSpec(JSON.parse(raw)))
  } catch {
    return '认证密钥'
  }
}
