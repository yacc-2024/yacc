/**
 * 在线模式的 API 客户端。
 * 本地模式（没有后端）不会用到这里的任何函数。
 */

const TOKEN_KEY = 'yacc:token'
const CACHE_PREFIX = 'yacc:cache:'

interface CacheBox<T> {
  at: number
  data: T
}

/** 读本地缓存；过期返回 null */
function readCache<T>(key: string, ttl: number): T | null {
  try {
    const raw = localStorage.getItem(CACHE_PREFIX + key)
    if (!raw) return null
    const box = JSON.parse(raw) as CacheBox<T>
    if (Date.now() - box.at > ttl) return null
    return box.data
  } catch {
    return null
  }
}

/** 只保留最近 25 条缓存，避免 localStorage 越滚越大拖慢读写 */
function pruneCache(): void {
  try {
    const keys: Array<{ k: string; at: number }> = []
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i)
      if (!k || !k.startsWith(CACHE_PREFIX)) continue
      let at = 0
      try {
        at = (JSON.parse(localStorage.getItem(k) ?? '{}') as { at?: number }).at ?? 0
      } catch {
        at = 0
      }
      keys.push({ k, at })
    }
    if (keys.length <= 25) return
    keys.sort((a, b) => a.at - b.at)
    for (const item of keys.slice(0, keys.length - 25)) localStorage.removeItem(item.k)
  } catch {
    /* 忽略 */
  }
}

function writeCache<T>(key: string, data: T): void {
  try {
    localStorage.setItem(CACHE_PREFIX + key, JSON.stringify({ at: Date.now(), data }))
    pruneCache()
  } catch {
    /* 空间满了就算了 */
  }
}

/** 每台设备一个固定编号，用来记住「这台已经授权过」 */
export function deviceId(): string {
  if (typeof localStorage === 'undefined') return ''
  const key = 'yacc:device-id'
  let id = localStorage.getItem(key)
  if (!id) {
    id = Math.random().toString(36).slice(2) + Date.now().toString(36)
    localStorage.setItem(key, id)
  }
  return id
}

/** 给服务器看的设备名，方便在主设备上区分 */
export function deviceLabel(): string {
  if (typeof navigator === 'undefined') return '未知设备'
  const ua = navigator.userAgent
  if (/iPhone/.test(ua)) return 'iPhone'
  if (/iPad/.test(ua)) return 'iPad'
  if (/Android/.test(ua)) return /Mobile/.test(ua) ? '安卓手机' : '安卓平板'
  if (/Macintosh/.test(ua)) return 'Mac 电脑'
  if (/Windows/.test(ua)) return 'Windows 电脑'
  return '浏览器'
}

/**
 * 网页版走同源的 /api；装成 apk 后页面在本地壳里，
 * 构建时用 VITE_API_BASE=https://yacc2026.pages.dev 指到线上。
 */
const API_BASE = (import.meta.env.VITE_API_BASE ?? '').replace(/\/$/, '')
const HEALTH_KEY = 'yacc:health-at'
const HEALTH_TTL = 5 * 60_000
/** 刚拉过内容时，短时间内不要再触发一次后台刷新 */
let contentQuietUntil = 0
let contentRefreshing = false

let onUnauthorized: (() => void) | null = null

/** 请求带着 token 却被拒（多半是被别的设备顶掉），交给上层处理 */
export function setUnauthorizedHandler(fn: (() => void) | null): void {
  onUnauthorized = fn
}

export class ApiError extends Error {
  status: number
  data: unknown
  constructor(message: string, status: number, data?: unknown) {
    super(message)
    this.status = status
    this.data = data
  }
}

export interface MentionRef {
  name: string
  uid: string
}

export interface ForumPost {
  id: string
  body: string
  createdAt: string
  views: number
  author: string
  avatar: string | null
  uid: string
  authorId: string
  badge?: string
  badgeKind?: 'admin' | 'crew' | 'member' | 'guest'
  badgeStyle?: string | null
  titles?: string[]
  shownTitles?: string[]
  titleStyles?: Record<string, string>
  avatarFrame?: string | null
  plates?: string[]
  label: string
  likes: number
  comments?: number
  liked: boolean
  following: boolean
  mutual: boolean
  mine: boolean
  mentions?: MentionRef[]
  pinned?: boolean
  images: string[]
}

export interface CommentItem {
  id: string
  body: string
  image?: string | null
  createdAt: string
  author: string
  avatar: string | null
  avatarFrame?: string | null
  uid: string
  mine: boolean
  mutual: boolean
  mentions?: MentionRef[]
  pinned: boolean
  likes: number
  liked: boolean
  parentId: string | null
  replyToName: string | null
  replies?: CommentItem[]
}

export type AdminPerm = 'content' | 'users' | 'keys' | 'comments' | 'reports:review'

export interface SessionUser {
  id: string
  /** 固定的数字账号 ID，注册后不再变化 */
  uid?: number | null
  name: string
  avatar?: string | null
  /** 管理员发过的所有称号 */
  titles?: string[]
  /** 自己选择展示的称号（最多 3 个） */
  shownTitles?: string[]
  badgeStyle?: string | null
  titleStyles?: Record<string, string>
  plates?: string[]
  role: 'superadmin' | 'admin' | 'member' | 'visitor'
  verified: boolean
  perms?: AdminPerm[]
}

export function getToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY)
  } catch {
    return null
  }
}

export function setToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token)
    else localStorage.removeItem(TOKEN_KEY)
  } catch {
    /* 隐私模式忽略 */
  }
  clearApiCache()
}

/* ---------------- GET 缓存与并发合并 ---------------- */

interface CallOptions {
  method?: string
  body?: unknown
  token?: string | null
  /** 跳过缓存，强制从后端拿最新数据 */
  fresh?: boolean
  /** 内存里算「新」的时间（毫秒），超过后先显示旧数据并在后台刷新 */
  ttl?: number
  /** 同时写入本地持久缓存，页面刷新后也能先显示上次的内容 */
  persistTtl?: number
}

const responseCache = new Map<string, { at: number; data: unknown }>()
const inflightCalls = new Map<string, Promise<unknown>>()
const backgroundRefreshing = new Set<string>()
const lastBackgroundRefresh = new Map<string, number>()
const CACHE_DEFAULT_TTL = 5 * 60_000
const CACHE_MAX_ENTRIES = 200

const API_CACHE_PREFIX = 'yacc:api:'
const API_CACHE_MAX_ENTRIES = 60
const API_CACHE_MAX_CHARS = 120_000
const BACKGROUND_REFRESH_GAP = 10_000

interface PersistedEntry {
  at: number
  data: unknown
}

function persistedKey(key: string): string {
  return API_CACHE_PREFIX + key
}

function readPersisted<T>(key: string, ttl: number): T | null {
  if (typeof localStorage === 'undefined') return null
  try {
    const raw = localStorage.getItem(persistedKey(key))
    if (!raw) return null
    const box = JSON.parse(raw) as PersistedEntry
    if (!box || typeof box.at !== 'number') return null
    if (Date.now() - box.at > ttl) return null
    return box.data as T
  } catch {
    return null
  }
}

function prunePersisted(): void {
  if (typeof localStorage === 'undefined') return
  try {
    const entries: Array<{ key: string; at: number }> = []
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i)
      if (!key || !key.startsWith(API_CACHE_PREFIX)) continue
      let at = 0
      try {
        at = (JSON.parse(localStorage.getItem(key) ?? '{}') as { at?: number }).at ?? 0
      } catch {
        at = 0
      }
      entries.push({ key, at })
    }
    if (entries.length <= API_CACHE_MAX_ENTRIES) return
    entries.sort((a, b) => a.at - b.at)
    for (const entry of entries.slice(0, entries.length - API_CACHE_MAX_ENTRIES)) {
      localStorage.removeItem(entry.key)
    }
  } catch {
    /* 忽略 */
  }
}

function writePersisted(key: string, data: unknown): void {
  if (typeof localStorage === 'undefined') return
  try {
    const text = JSON.stringify({ at: Date.now(), data } satisfies PersistedEntry)
    // 章节正文等大块内容不再塞进 localStorage，避免把存储撑爆
    if (text.length > API_CACHE_MAX_CHARS) return
    localStorage.setItem(persistedKey(key), text)
    prunePersisted()
  } catch {
    /* 空间满了就算了 */
  }
}

function clearPersisted(patterns?: string[]): void {
  if (typeof localStorage === 'undefined') return
  try {
    const keys: string[] = []
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i)
      if (!key || !key.startsWith(API_CACHE_PREFIX)) continue
      if (!patterns || patterns.some((p) => key.includes(p))) keys.push(key)
    }
    for (const key of keys) localStorage.removeItem(key)
  } catch {
    /* 忽略 */
  }
}

/** 写操作后只清掉和它相关的持久缓存，像点赞这种不至于把全站缓存都清空 */
function invalidatePersistedFor(path: string): void {
  // 阅读进度每几秒就写一次，如果每次都清书架缓存会一直命中不了
  if (path.endsWith('/progress')) return
  if (path.startsWith('/novels') || path.startsWith('/me/novels')) {
    clearPersisted(['/novels', '/me/novels'])
    return
  }
  if (path.startsWith('/me/messages')) {
    clearPersisted(['/me/messages'])
    return
  }
  if (path.startsWith('/store')) {
    clearPersisted(['/store'])
    return
  }
  if (path.startsWith('/follows') || path.startsWith('/users')) {
    clearPersisted(['/users', '/member-links'])
    return
  }
  if (path.startsWith('/notifications')) {
    // 消息已读不影响其他页面缓存
    clearPersisted(['/notifications'])
    return
  }
  if (path.startsWith('/pets') || path.startsWith('/admin/pets')) {
    clearPersisted(['/pets', '/users'])
    return
  }
  if (path.startsWith('/posts') || path.startsWith('/comments') || path.startsWith('/reactions')) {
    // 帖子/评论互动只会影响个人主页的计数，不动书架、商城这些缓存
    clearPersisted(['/users', '/member-links'])
    return
  }
  clearPersisted()
}

function clearMemoryCache(): void {
  responseCache.clear()
}

/** 手动清掉缓存：下拉刷新、登录/登出后调用 */
export function clearApiCache(): void {
  clearMemoryCache()
  clearPersisted()
}

function refreshInBackground(
  path: string,
  key: string,
  token: string | null,
  persistTtl?: number,
): void {
  const now = Date.now()
  if (backgroundRefreshing.has(key)) return
  if (now - (lastBackgroundRefresh.get(key) ?? 0) < BACKGROUND_REFRESH_GAP) return
  lastBackgroundRefresh.set(key, now)
  backgroundRefreshing.add(key)
  void (async () => {
    try {
      const res = await request<Envelope<unknown>>(path, { method: 'GET', token })
      responseCache.set(key, { at: Date.now(), data: res.data })
      if (persistTtl) writePersisted(key, res.data)
    } catch {
      /* 后台刷新失败就继续用旧数据 */
    } finally {
      backgroundRefreshing.delete(key)
    }
  })()
}

async function request<T>(
  path: string,
  options: { method?: string; body?: unknown; token?: string | null } = {},
): Promise<T> {
  const headers: Record<string, string> = {}
  if (options.body !== undefined) headers['content-type'] = 'application/json'
  const token = options.token ?? getToken()
  if (token) headers.authorization = `Bearer ${token}`

  const requestInit: RequestInit = {
    method: options.method ?? 'GET',
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  }
  let res = await fetch(`${API_BASE}/api${path}`, requestInit)
  // GET 遇到短暂的 502/503/504（例如函数冷启动或平台抖动）时重试一次；
  // 不要在写请求上自动重试，避免重复审核、重复发帖。
  if (
    (options.method ?? 'GET').toUpperCase() === 'GET' &&
    [502, 503, 504].includes(res.status)
  ) {
    await new Promise((resolve) => window.setTimeout(resolve, 350))
    res = await fetch(`${API_BASE}/api${path}`, requestInit)
  }

  let payload: unknown = null
  try {
    payload = await res.json()
  } catch {
    payload = null
  }

  if (!res.ok) {
    const message =
      (payload as { error?: string } | null)?.error ?? `请求失败（${res.status}）`
    const isAuthRoute = path.startsWith('/auth/login') || path.startsWith('/auth/register')
    if (res.status === 401 && token && !isAuthRoute) {
      clearApiCache()
      onUnauthorized?.()
    }
    throw new ApiError(message, res.status, payload)
  }
  return payload as T
}

interface Envelope<T> {
  ok: boolean
  data: T
}

async function call<T>(path: string, options: CallOptions = {}): Promise<T> {
  const method = (options.method ?? 'GET').toUpperCase()
  const token = options.token ?? getToken()
  const key = `${token ?? ''}|${path}`

  if (method !== 'GET') {
    const res = await request<Envelope<T>>(path, {
      method,
      body: options.body,
      token: options.token,
    })
    clearMemoryCache()
    invalidatePersistedFor(path)
    return res.data
  }

  // 登录态必须每次问服务端，不能吃缓存，否则别处下线后这边察觉不到
  if (path.startsWith('/auth/')) {
  const res = await request<Envelope<T>>(path, { method: 'GET', token: options.token })
    return res.data
  }

  const ttl = options.ttl ?? CACHE_DEFAULT_TTL

  if (!options.fresh) {
    const hit = responseCache.get(key)
    if (hit) {
      if (Date.now() - hit.at < ttl) return hit.data as T
      // 旧数据先给页面，后台再拉新的：页面切换不用再等一次网络
      refreshInBackground(path, key, token, options.persistTtl)
      return hit.data as T
    }

    if (options.persistTtl) {
      const stored = readPersisted<T>(key, options.persistTtl)
      if (stored !== null) {
        responseCache.set(key, { at: 0, data: stored })
        refreshInBackground(path, key, token, options.persistTtl)
        return stored
      }
    }

    const pending = inflightCalls.get(key)
    if (pending) return pending as Promise<T>
  }

  const promise = (async () => {
    const res = await request<Envelope<T>>(path, { method: 'GET', token: options.token })
    if (responseCache.size > CACHE_MAX_ENTRIES) responseCache.clear()
    responseCache.set(key, { at: Date.now(), data: res.data })
    if (options.persistTtl) writePersisted(key, res.data)
    return res.data
  })()

  inflightCalls.set(key, promise)
  try {
    return await promise
  } finally {
    inflightCalls.delete(key)
  }
}

/* ---------------- 书架 ---------------- */

export type ShelfStatus = 'draft' | 'pending' | 'published' | 'rejected'
export type ShelfVisibility = 'public' | 'verified'

export interface ShelfNovel {
  id: string
  title: string
  intro: string
  coverSeed: string | null
  hasCover: boolean
  coverVersion: string | null
  tags: string[]
  category: string
  views: number
  visibility: ShelfVisibility
  status: ShelfStatus
  reviewNote: string | null
  wordCount: number
  uploadMode: 'book' | 'chapter'
  createdAt: string
  updatedAt: string
  publishedAt: string | null
  author: string | null
  authorId: string
  avatar: string | null
  uid: string
  likes: number
  favorites: number
  chapterCount: number
  publishedChapters: number
  favoritedAt?: string
}

export interface ShelfChapter {
  id: string
  novelId: string
  title: string
  sort: number
  wordCount: number
  status: ShelfStatus
  reviewNote: string | null
  createdAt: string
  updatedAt: string
  content?: string
  /** 管理端审核队列会带上作品信息 */
  novelTitle?: string
  author?: string
  visibility?: ShelfVisibility
}

export interface ShelfProgress {
  chapterId: string
  percent: number
  updatedAt: string
}

export interface ShelfDetail {
  novel: ShelfNovel
  chapters: ShelfChapter[]
  liked: boolean
  favorited: boolean
  owner: boolean
  progress: ShelfProgress | null
}

export interface ShelfChapterDetail {
  chapter: ShelfChapter
  novel: {
    id: string
    title: string
    visibility: ShelfVisibility
    status: ShelfStatus
    author: string | null
    avatar: string | null
    authorId: string
  }
  prevId: string | null
  nextId: string | null
  likeCount: number
  liked: boolean
}

export interface ShelfComment {
  id: string
  body: string
  image?: string | null
  createdAt: string
  author: string
  avatar: string | null
  avatarFrame: string | null
  uid: string
  mine: boolean
  mutual: boolean
  mentions?: MentionRef[]
}

export interface ShelfContinueItem {
  novelId: string
  novelTitle: string
  coverSeed: string | null
  hasCover: boolean
  coverVersion: string | null
  tags: string[]
  author: string
  avatar: string | null
  uid: string
  chapterId: string
  chapterTitle: string | null
  chapterSort: number
  percent: number
  updatedAt: string
}

/* ---------------- 举报与处罚 ---------------- */

export type ReportTargetType =
  | 'novel'
  | 'chapter'
  | 'post'
  | 'comment'
  | 'chapter_comment'
  | 'user'

export interface ReportItem {
  id: string
  reporterId: string
  reporter: string
  targetType: ReportTargetType
  targetId: string
  targetAuthorId: string | null
  targetLabel: string
  reason: string
  detail: string
  status: 'pending' | 'handled' | 'dismissed'
  createdAt: string
  handledAt: string | null
  action: string | null
  note: string | null
  author: string | null
  authorUid: string
  authorWarnings: number
  authorInteractionUntil: string | null
  authorPublishUntil: string | null
  authorFrozenUntil: string | null
  chapterNovelId?: string | null
}

export interface PenaltyItem {
  id: string
  kind: 'warning' | 'interaction' | 'publish' | 'freeze'
  reason: string
  note: string
  reportId: string | null
  startsAt: string
  endsAt: string | null
  createdAt: string
  liftedAt: string | null
  actor: string
}

/* ---------------- 系统消息 ---------------- */

export interface MessageField {
  key: string
  label: string
  type?: string
  placeholder?: string
  required?: boolean
}

export interface MessageAnswer {
  key: string
  label: string
  value: string
}

export interface MeMessageResponse {
  answers: MessageAnswer[]
  submittedAt: string
  updatedAt: string
  canEdit: boolean
}

export interface MeMessage {
  id: string
  title: string
  body: string
  fields: MessageField[]
  style: string
  signature: string | null
  sentAt: string | null
  read: boolean
  readAt: string | null
  response: MeMessageResponse | null
}

export interface AdminMessageRow {
  id: string
  title: string
  status: string
  targetType: string
  createdAt: string
  sentAt: string | null
  withdrawnAt: string | null
  total: number
  readCount: number
  submitted: number
}

export interface AdminMessageRecipient {
  userId: string
  name: string
  uid: string
  avatar: string | null
  readAt: string | null
  submittedAt: string | null
}

export interface AdminMessageArchive {
  userId: string
  name: string
  uid: string
  avatar: string | null
  answers: MessageAnswer[]
  messageTitle: string
  messageBody: string
  submittedAt: string
  updatedAt: string
  sealedAt: string
}

export interface AdminMessageDetail {
  message: {
    id: string
    title: string
    body: string
    fields: MessageField[]
    style: string
    signature: string | null
    targetType: string
    status: string
    createdAt: string
    sentAt: string | null
    withdrawnAt: string | null
    total: number
    readCount: number
    submitted: number
  }
  recipients: AdminMessageRecipient[]
  archives: AdminMessageArchive[]
}

/* ---------------- 接口 ---------------- */

export interface VoteRulesView {
  eligibility: 'all' | 'verified'
  login: { enabled: boolean; amount: number }
  post: { enabled: boolean; amount: number; dailyLimit: number }
  comment: { enabled: boolean; amount: number; dailyLimit: number }
  fixed: { enabled: boolean; mode: 'once' | 'periodic'; interval: 'day' | 'week' | 'month' }
  allowSelfVote: boolean
  allowChangeVote: boolean
  maxTickets: number
}

export interface VoteEventView {
  id: string
  scope: 'bookshelf' | 'site'
  title: string
  ticketName: string
  description: string
  startAt: string
  endAt: string
  status: string
  showLive: boolean
  activityId: string | null
  rules: VoteRulesView
  phase: 'draft' | 'upcoming' | 'active' | 'ended' | 'published'
  publishedAt: string | null
}

export interface VoteOptionView {
  id: string
  event_id: string
  target_type: string
  target_id: string
  label: string
  sort: number
  created_at: string
}

export interface VoteCountView {
  optionId: string
  base: number
  adjustment: number
  count: number
}

export interface AdminVoteEvent extends VoteEventView {
  options: VoteOptionView[]
  counts: VoteCountView[]
}

/* ---------------- 灵宠 ---------------- */

export interface PetView {
  id: string
  name: string
  gender: string
  element: string
  rarity: string
  level: number
  exp: number
  expNext: number | null
  atk: number
  def: number
  hp: number
  intel: number
  energy: number | null
  energyMax: number | null
  mood: string | null
  status: string
  power: number
  form: string
  deifiedAt: string | null
  shown: boolean
  buff?: { kind: string; until: string; mult: number } | null
  effects?: Array<{ name: string; kind: string; expMul: number; until: string }>
  createdAt?: string
  baseAtk?: number
  baseDef?: number
  baseHp?: number
  baseIntel?: number
  species?: {
    id: string
    name: string | null
    description: string
    imageUrl: string | null
  } | null
}

export interface PetSpeciesAdmin {
  id: string
  name: string
  description: string
  imageUrl: string | null
  rarity: string | null
  gender: string | null
  baseLevel: number
  active: boolean
  sort: number
  hasImage: boolean
  createdAt: string
  updatedAt: string
}

export interface PetItemView {
  id: string
  name: string
  description: string
  kind: string
  value: number
  price: number
  active: boolean
  sort: number
  limitEnabled: boolean
  limitCount: number
  bought?: number
  limitLeft?: number | null
}

export interface PetCheckin {
  justChecked: boolean
  streak: number
  reward: { points: number; items: Array<{ itemId: string; name: string; count: number }> } | null
}

export interface PetInventoryItem {
  itemId: string
  count: number
  name: string
  description: string
  kind: string
  value: number
  price: number
  active: boolean
}

export interface PetQuiz {
  id: string
  petId: string
  name: string
  text: string
  options: string[]
}

export type PetActionEvent =
  | { type: 'quiz'; id: string; petId: string; name: string; text: string; options: string[] }
  | {
      type: 'effect'
      name: string
      kind: string
      text: string
      effect: { name: string; expMul: number; minutes: number }
    }

export interface PetPersonalBoardItem {
  rank: number
  owner: { name: string; uid: string }
  power: number
  petCount: number
}

export interface PetSpeciesGrant {
  id: string
  userId: string
  userName: string
  userUid: string
  note: string
  createdAt: string
}

export interface PetSpeciesGrantUser {
  id: string
  name: string
  uid: string
  verified: boolean
}

export interface PetSpeciesSubmitInfo {
  canSubmit: boolean
  grants: Array<{ id: string; note: string; createdAt: string }>
  submissions: PetSpeciesAdmin[]
}

export interface PetPityTier {
  every: number
  rarity: string
  available: number
  claimed: number
  progress: number
}

export interface PetPitySpecies {
  id: string
  name: string
  description: string
  rarity: string | null
  imageUrl: string | null
  gender?: string | null
}

export interface PetPityView {
  enabled: boolean
  totalDraws: number
  random: PetPityTier
  select: PetPityTier
  selectPool: PetPitySpecies[]
  /** 本次 /pets/me 自动发放的随机保底灵宠（只有刚触发时才有） */
  autoGranted?: PetView[]
}

export interface PetMeData {
  pets: PetView[]
  room: { open: boolean; slotsUnlocked: number; openedAt: string | null }
  starterClaimed: boolean
  points: number
  pendingBatches: Array<{
    id: string
    createdAt: string
    cost?: number
    refund?: number
    items: PetView[]
  }>
  quests: Array<{ key: string; exp: number; need: number; progress: number; completed: boolean }>
  checkin: PetCheckin | null
  inventory: PetInventoryItem[]
  quizzes: PetQuiz[]
  pity: PetPityView
  addGrantCount: number
  config: {
    gacha: {
      singleCost: number
      tenCost: number
      rates: Record<string, number>
      tenPity: string | null
      tenAbandonRefundRate: number
    }
    level: {
      expPerLevel: number
      caps: Record<string, number>
      growthRate: number
      roomOpenLevel: number
    }
    forms: Record<string, number>
    slots: { max: number; unlockCost: number[] }
    battle: {
      dailyLimit: number
      sameOpponentPerDay: number
      winExpMul: number
      winPoints: number
      maxRounds: number
    }
    deify: { minLevel: number; minPower: number }
    naming: { maxLength: number }
    actions: Record<string, { energy: number; cooldownSec: number }>
    energy: { initial: number; max: number; regenMinutes: number }
    energyCost: { perLevelDiscount: number; minRatio: number }
    energyBuff: { chance: number; multiplier: number; minutes: number }
  }
  isVerified: boolean
}

export interface PetBattleView {
  id: string
  winnerSide: 'attacker' | 'defender'
  createdAt: string
  attacker: { user: { name: string; uid: string }; pet: PetView | null }
  defender: { user: { name: string; uid: string }; pet: PetView | null }
  log: {
    winnerSide: string
    firstSide: string
    hpAttacker: number
    hpDefender: number
    maxRounds: number
    rounds: Array<{
      round: number
      side: 'attacker' | 'defender'
      damage: number
      hpAttacker: number
      hpDefender: number
    }>
  }
  reward: { exp: number; points: number; winnerSide: string } | null
}

export interface AssetGrantRecord {
  id: string
  asset: 'points' | 'member_points' | 'product'
  amount: number
  productId: string | null
  productTitle: string | null
  scope: string
  note: string
  recipients: number
  createdAt: string
  creatorName: string
}

export interface AdminGrantResult {
  id: string
  recipients: number
  asset: string
  amount: number
  scope: string
  productId: string | null
  productTitle: string | null
  note: string
}

export const api = {
  /** 探测后端是否存在；不存在就退回本地模式 */
  async health(): Promise<boolean> {
    try {
      const at = typeof sessionStorage === 'undefined' ? 0 : Number(sessionStorage.getItem(HEALTH_KEY) ?? 0)
      if (
        at &&
        Date.now() - at < HEALTH_TTL &&
        (typeof navigator === 'undefined' || navigator.onLine !== false)
      ) {
        return true
      }
    } catch {
      /* 忽略 */
    }
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const res = await request<Envelope<{ service: string }>>('/health')
        if (res.ok === true && res.data?.service === 'yacc') {
          try {
            sessionStorage.setItem(HEALTH_KEY, String(Date.now()))
          } catch {
            /* 忽略 */
          }
          return true
        }
      } catch (err) {
        // 503/502 是服务端短暂抖动，不代表要切到离线模式；否则已登录管理员会被误判成未登录
        if (err instanceof ApiError && err.status >= 500 && err.status < 600) return true
        /* 冷启动可能第一次超时，重试一次 */
      }
      if (attempt === 0) await new Promise((r) => setTimeout(r, 800))
    }
    try {
      sessionStorage.removeItem(HEALTH_KEY)
    } catch {
      /* 忽略 */
    }
    return false
  },

  /** 内容不是信封结构，单独处理 */
  /** 先返回本地缓存让界面立刻出现，同时在后台拉最新内容 */
  adminMessages: () => call<{ messages: AdminMessageRow[] }>('/admin/messages'),
  adminMessageRecipients: () =>
    call<{ users: Array<{ id: string; name: string; uid: string }> }>(
      '/admin/message-recipients',
    ),
  adminMessage: (id: string) =>
    call<AdminMessageDetail>(`/admin/messages/${id}`),
  adminCreateMessage: (body: unknown) =>
    call<{ id: string }>('/admin/messages', { method: 'POST', body }),
  adminSendMessage: (id: string) =>
    call<{ sent: number }>(`/admin/messages/${id}/send`, { method: 'POST' }),
  adminWithdrawMessage: (id: string) =>
    call<unknown>(`/admin/messages/${id}/withdraw`, { method: 'POST' }),
  adminDeleteMessage: (id: string) =>
    call<Record<string, never>>(`/admin/messages/${id}`, { method: 'DELETE' }),
  adminBatchMessages: (action: 'send' | 'withdraw' | 'delete', ids: string[]) =>
    call<{ done: number; failed: number; errors: string[] }>('/admin/messages/batch', {
      method: 'POST',
      body: { action, ids },
    }),
  meMessages: (fresh = false) =>
    call<{ messages: MeMessage[]; unread: number }>(
      '/me/messages',
      fresh
        ? { fresh: true }
        : {
            ttl: 10_000,
            persistTtl: 5 * 60_000,
          },
    ),
  meReadMessage: (id: string) =>
    call<unknown>(`/me/messages/${id}/read`, { method: 'POST' }),
  meSubmitMessage: (id: string, data: unknown) =>
    call<{ response: MeMessageResponse }>(`/me/messages/${id}/submit`, {
      method: 'POST',
      body: { data },
    }),
  uploadMessageFile: (id: string, file: unknown) =>
    call<{ id: string }>(`/messages/${id}/files`, { method: 'POST', body: file }),
  messageFile: (id: string) =>
    call<{ name: string; mime: string; content: string }>(`/messages/files/${id}`),

  async getContent(): Promise<{ content: unknown; publishedAt: string | null } | null> {
    const cached = readCache<{ content: unknown; publishedAt: string | null }>('content', 7 * 86400_000)
    if (cached) {
      if (Date.now() < contentQuietUntil) return cached
      if (!contentRefreshing) {
        contentRefreshing = true
        void fetch(`${API_BASE}/api/content`, { headers: authHeader() })
          .then(async (res) => {
            if (!res.ok) return
            const fresh = { content: await res.json(), publishedAt: res.headers.get('x-published-at') }
            writeCache('content', fresh)
          })
          .catch(() => {})
          .finally(() => {
            contentRefreshing = false
          })
      }
      return cached
    }

    const res = await fetch(`${API_BASE}/api/content`, { headers: authHeader() })
    if (res.status === 404) return null
    if (!res.ok) throw new ApiError('内容加载失败', res.status)
    const fresh = { content: await res.json(), publishedAt: res.headers.get('x-published-at') }
    writeCache('content', fresh)
    contentQuietUntil = Date.now() + 3000
    return fresh
  },

  login: (name: string, password: string) =>
    call<{ token: string; user: SessionUser }>('/auth/login', {
      method: 'POST',
      body: { name, password, device: deviceLabel(), deviceId: deviceId() },
    }),

  requestStatus: (id: string) =>
    call<{ status: string; token: string | null }>(`/auth/request-status?id=${encodeURIComponent(id)}`),

  authRequests: () =>
    call<{
      requests: Array<{ id: string; device: string; deviceId?: string; createdAt: string }>
    }>('/auth/requests'),

  decideRequest: (
    id: string,
    action: 'approve' | 'deny',
    mode: 'concurrent' | 'exclusive' = 'concurrent',
  ) =>
    call<Record<string, never>>(`/auth/requests/${id}`, {
      method: 'POST',
      body: { action, mode },
    }),

  sessions: () =>
    call<{
      sessions: Array<{
        key: string
        name: string
        mode: 'primary' | 'concurrent' | 'exclusive' | string
        current: boolean
        primary: boolean
        trusted: boolean
        online: boolean
        createdAt: string
        lastSeenAt: string | null
      }>
      mePrimary: boolean
      meKey: string
    }>('/auth/sessions'),

  removeDevice: (key: string) =>
    call<Record<string, never>>(`/auth/devices/${encodeURIComponent(key)}`, { method: 'DELETE' }),

  transferPrimary: (key: string) =>
    call<{ primaryDeviceId: string }>('/auth/primary-device', {
      method: 'POST',
      body: { deviceId: key },
    }),

  revokeCurrentSession: () =>
    call<Record<string, never>>('/auth/session', { method: 'DELETE' }),

  register: (name: string, password: string, key: string) =>
    call<{ token: string; user: SessionUser }>('/auth/register', {
      method: 'POST',
      body: { name, password, key },
    }),

  activateAdmin: (name: string, password: string, code: string) =>
    call<{ token: string; user: SessionUser; keys: string[] }>('/auth/activate-admin', {
      method: 'POST',
      body: { name, password, code },
    }),

  me: () => call<{ user: SessionUser }>('/auth/me'),

  mentionDirectory: () =>
    call<{ users: MentionRef[] }>('/mention-directory', {
      ttl: 10 * 60_000,
      persistTtl: 30 * 60_000,
    }),

  mentionUsers: (query: string) =>
    call<{
      users: Array<{
        uid: string
        name: string
        avatar: string | null
        label: string
        verified: boolean
      }>
    }>(`/mention-users?q=${encodeURIComponent(query)}`, { ttl: 30_000 }),

  report: (input: {
    targetType: 'novel' | 'chapter' | 'post' | 'comment' | 'chapter_comment' | 'user'
    targetId: string
    reason: string
    detail?: string
  }) => call<{ id: string }>('/reports', { method: 'POST', body: input }),

  agreementStatus: () =>
    call<{
      version: string
      accepted: Record<string, boolean>
      acceptedAt: Record<string, string>
    }>('/me/agreements'),

  acceptAgreements: (agreements: string[]) =>
    call<{
      version: string
      accepted: Record<string, boolean>
      acceptedAt: Record<string, string>
    }>('/me/agreements', { method: 'POST', body: { agreements } }),


  logout: () => call<Record<string, never>>('/auth/logout', { method: 'POST' }),

  profile: (patch: {
    name?: string
    avatar?: string | null
    shownTitles?: string[]
    badgeStyle?: string | null
    titleStyles?: Record<string, string>
  plates?: string[]
    signature?: string
    hideBadge?: boolean
    profileStyle?: string
    avatarFrame?: string | null
    privacy?: {
      showFollowing: boolean
      showFollowers: boolean
      showPopularity: boolean
      showPosts: boolean
    }
  }) =>
    call<{ user: SessionUser }>('/auth/profile', { method: 'POST', body: patch }),

  changePassword: (oldPassword: string, newPassword: string) =>
    call<Record<string, never>>('/auth/password', {
      method: 'POST',
      body: { oldPassword, newPassword },
    }),

  resetPasswordOnDevice: (newPassword: string) =>
    call<Record<string, never>>('/auth/password/device', {
      method: 'POST',
      body: { newPassword },
    }),

  recoverAccount: (name: string, code: string, newPassword: string) =>
    call<{ recovered: boolean }>('/auth/recover', {
      method: 'POST',
      body: { name, code, newPassword },
    }),

  recoveryCodeStatus: () =>
    call<{ remaining: number }>('/me/recovery-codes'),
  requestDeviceRecovery: (name: string) =>
    call<{ id: string; token: string; expiresAt: string }>('/auth/recover/request', {
      method: 'POST',
      body: { name, device: deviceLabel(), deviceId: deviceId() },
    }),

  recoveryRequestStatus: (requestId: string, token: string) =>
    call<{ status: string }>('/auth/recover/status', {
      method: 'POST',
      body: { requestId, token },
    }),

  completeDeviceRecovery: (requestId: string, token: string, newPassword: string) =>
    call<{ recovered: boolean }>('/auth/recover/complete', {
      method: 'POST',
      body: { requestId, token, newPassword },
    }),

  authRecoveryRequests: () =>
    call<{
      requests: Array<{
        id: string
        device: string
        createdAt: string
        expiresAt: string
      }>
    }>('/auth/recovery-requests'),

  decideRecoveryRequest: (id: string, action: 'approve' | 'deny') =>
    call<{ status: string }>(`/auth/recovery-requests/${id}`, {
      method: 'POST',
      body: { action },
    }),

  requestAdminPasswordReset: (name: string, reason: string, contact: string) =>
    call<{ submitted: boolean }>('/auth/password-reset-request', {
      method: 'POST',
      body: { name, reason, contact },
    }),

  generateRecoveryCodes: () =>
    call<{ codes: string[] }>('/me/recovery-codes', { method: 'POST' }),

  posts: async (limit = 20, offset = 0, userId = '') => {
    const path = `/posts?limit=${limit}&offset=${offset}${userId ? `&userId=${encodeURIComponent(userId)}` : ''}`
    const key = `posts:${path}`
    const cached = readCache<{ posts: ForumPost[] }>(key, 120_000)
    if (cached) {
      // 先返回缓存，后台悄悄更新
      void call<{ posts: ForumPost[] }>(path).then((fresh) => writeCache(key, fresh)).catch(() => {})
      return cached
    }
    const fresh = await call<{ posts: ForumPost[] }>(path)
    writeCache(key, fresh)
    return fresh
  },

  createPost: (body: string, images: string[]) =>
    call<{ id: string }>('/posts', { method: 'POST', body: { body, images } }),

  post: async (id: string) => {
    const key = `post:${id}`
    const cached = readCache<{ post: ForumPost }>(key, 120_000)
    if (cached) {
      void call<{ post: ForumPost }>(`/posts/${id}`).then((fresh) => writeCache(key, fresh)).catch(() => {})
      return cached
    }
    const fresh = await call<{ post: ForumPost }>(`/posts/${id}`)
    writeCache(key, fresh)
    return fresh
  },

  deletePost: (id: string) => call<Record<string, never>>(`/posts/${id}`, { method: 'DELETE' }),

  pinPost: (id: string, pinned: boolean) =>
    call<Record<string, never>>(`/posts/${id}/pin`, { method: 'POST', body: { pinned } }),

  userContent: async (uid: string) => {
    type Content = {
      posts: Array<{
        id: string
        body: string
        createdAt: string
        pinned: boolean
        likes: number
        commentCount: number
        imageId: string | null
      }>
      comments: Array<{
        id: string
        body: string
        createdAt: string
        targetType: string
        targetId: string
      }>
    }
    const key = `content:${uid}`
    const cached = readCache<Content>(key, 90_000)
    if (cached) {
      void call<Content>(`/users/${uid}/content`)
        .then((fresh) => writeCache(key, fresh))
        .catch(() => {})
      return cached
    }
    const fresh = await call<Content>(`/users/${uid}/content`)
    writeCache(key, fresh)
    return fresh
  },

  userContentUncached: (uid: string) =>
    call<{
      posts: Array<{
        id: string
        body: string
        createdAt: string
        pinned: boolean
        likes: number
        commentCount: number
        imageId: string | null
      }>
      comments: Array<{
        id: string
        body: string
        createdAt: string
        targetType: string
        targetId: string
      }>
    }>(`/users/${uid}/content`),

  likePost: (id: string) =>
    call<{ liked: boolean; likes: number }>(`/posts/${id}/like`, { method: 'POST' }),

  follow: (userId: string, action: 'follow' | 'unfollow') =>
    call<{ following: boolean; mutual: boolean }>(`/follows/${userId}`, {
      method: 'POST',
      body: { action },
    }),

  followList: (uid: string, kind: 'following' | 'followers') =>
    call<{
      hidden: boolean
      list: Array<{
        uid: string
        name: string
        avatar: string | null
        avatarFrame: string | null
        mutual: boolean
        since: string
      }>
    }>(`/users/${uid}/${kind}`, { persistTtl: 10 * 60_000 }),

  sponsors: () =>
    call<{
      sponsors: Array<{
        uid: string
        name: string
        avatar: string | null
        until: string
        since: string
      }>
    }>('/sponsors', { ttl: 30 * 60_000, persistTtl: 6 * 3600_000 }),

  store: () =>
    call<{
      points: number
      memberPoints: number
      exchangeRate: number
      products: Array<{
        id: string
        title: string
        description: string
        price: number
        currency: string
        kind: string
        value: string | null
        durationDays: number
        image: string | null
      }>
      mine: Array<{
        id: string
        productId: string
        title: string
        kind: string
        value: string | null
        createdAt: string
        expiresAt: string | null
      }>
      equipped: { avatarFrame: string | null; badgeStyle: string | null; plates: string[] }
    }>('/store', { persistTtl: 10 * 60_000 }),

  buyProduct: (productId: string) =>
    call<{ id: string; balance: number }>('/store/buy', { method: 'POST', body: { productId } }),

  exchangePoints: (amount: number) =>
    call<{
      rate: number
      exchanged: number
      addedPoints: number
      points: number
      memberPoints: number
    }>('/store/exchange', { method: 'POST', body: { amount } }),

  adminExchangeRate: () => call<{ rate: number }>('/admin/exchange-rate'),

  setExchangeRate: (rate: number) =>
    call<{ rate: number }>('/admin/exchange-rate', { method: 'POST', body: { rate } }),

  equipItem: (purchaseId: string, unequip = false) =>
    call<{ equipped: string }>('/store/equip', {
      method: 'POST',
      body: { purchaseId, unequip },
    }),

  adminSponsor: (userId: string, days: number, revoke = false) =>
    call<{ sponsorUntil: string | null }>('/admin/sponsor', {
      method: 'POST',
      body: revoke ? { userId, revoke: true } : { userId, days },
    }),

  adminPoints: (userId: string, amount: number, member: boolean) =>
    call<Record<string, never>>('/admin/points', {
      method: 'POST',
      body: { userId, amount, member },
    }),

  adminTasks: () => api.admin.tasks(),

  saveTask: (payload: Record<string, unknown>) => api.admin.saveTask(payload),


  voteEvents: (scope?: 'bookshelf' | 'site') =>
    call<{ events: Array<VoteEventView & { myBalance: number | null }> }>(
      `/vote-events${scope ? `?scope=${scope}` : ''}`,
    ),

  voteEvent: (id: string) =>
    call<{
      event: VoteEventView
      options: VoteOptionView[]
      counts: VoteCountView[]
      my: { balance: number; ballots: Array<{ option_id: string; count: number }>; canVote: boolean } | null
      result: { options: Array<VoteOptionView & { count: number; rank: number }> } | null
    }>(`/vote-events/${id}`),

  castVote: (
    id: string,
    payload: { optionId: string; count: number; action?: 'vote' | 'unvote' },
  ) =>
    call<{
      balance: number
      ballots: Array<{ option_id: string; count: number }>
    }>(`/vote-events/${id}/vote`, { method: 'POST', body: payload }),

  adminVoteEvents: () => call<{ events: AdminVoteEvent[] }>('/admin/vote-events'),

  createVoteEvent: (payload: Record<string, unknown>) =>
    call<{ event: VoteEventView; options: VoteOptionView[] }>('/admin/vote-events', {
      method: 'POST',
      body: payload,
    }),

  saveVoteEvent: (id: string, payload: Record<string, unknown>) =>
    call<{ event: VoteEventView }>(`/admin/vote-events/${id}`, {
      method: 'POST',
      body: payload,
    }),

  grantVoteTickets: (id: string, payload: { userIds?: string[]; amount: number; note?: string }) =>
    call<{ granted: number }>(`/admin/vote-events/${id}/grant`, { method: 'POST', body: payload }),

  adjustVote: (id: string, payload: { optionId: string; delta: number; reason: string }) =>
    call<{ counts: VoteCountView[] }>(`/admin/vote-events/${id}/adjust`, {
      method: 'POST',
      body: payload,
    }),

  publishVote: (id: string) =>
    call<{ result: { options: Array<VoteOptionView & { count: number; rank: number }> } }>(
      `/admin/vote-events/${id}/publish`,
      { method: 'POST', body: {} },
    ),

  adminProducts: () => api.admin.products(),

  saveProduct: (payload: Record<string, unknown>) => api.admin.saveProduct(payload),

  setProductActive: (id: string, active: boolean) => api.admin.setProductActive(id, active),

  deleteProduct: (id: string) => api.admin.deleteProduct(id),

  batchProducts: (ids: string[], active: boolean) => api.admin.batchProducts(ids, active),

  memberLinks: async () => {
    type Links = {
      links: Array<{ memberId: string; uid: string; name: string; avatar: string | null }>
    }
    const cached = readCache<Links>('member-links', 10 * 60_000)
    if (cached) {
      void call<Links>('/members/links')
        .then((fresh) => writeCache('member-links', fresh))
        .catch(() => {})
      return cached
    }
    const fresh = await call<Links>('/members/links')
    writeCache('member-links', fresh)
    return fresh
  },

  userProfile: async (uid: string) => {
    const key = `profile:${uid}`
    const cached = readCache<{ user: never }>(key, 120_000)
    if (cached) {
      void call<{ user: never }>(`/users/${uid}`).then((fresh) => writeCache(key, fresh)).catch(() => {})
      return cached
    }
    const fresh = await call<{ user: never }>(`/users/${uid}`)
    writeCache(key, fresh)
    return fresh
  },

  userProfileUncached: (uid: string) =>
    call<{
      user: {
        level: number
        points: number
        popularity: number
        avatarFrame: string | null
        uid: string
        rawUid: number | null
        name: string
        avatar: string | null
        role: string
        verified: boolean
        memberSince: string
        memberId: string | null
        followers: number
        followingCount: number
        likes: number
        isFollowing: boolean
        followsMe: boolean
        isSponsor: boolean
        sponsorUntil: string | null
        profileStyle: string | null
        isMe: boolean
        signature: string | null
        hideBadge: boolean
        visitors: Array<{ uid: string; name: string; avatar: string | null; at: string }>
        badgeStyle: string | null
        titleStyles: Record<string, string>
        userId: string
        postCount: number
        label: string
        titles: string[]
        shownTitles: string[]
        commentCount: number
      }
    }>(`/users/${uid}`, { persistTtl: 10 * 60_000 }),

  comments: (targetType: string, targetId: string) =>
    call<{
      comments: CommentItem[]
      me: SessionUser | null
      moderation: string
    }>(`/comments?targetType=${encodeURIComponent(targetType)}&targetId=${encodeURIComponent(targetId)}`),

  replyComment: (input: {
    targetType: string
    targetId: string
    body: string
    image?: string
    parentId: string
  }) => call<{ id: string; status: string }>('/comments', { method: 'POST', body: input }),

  pinComment: (id: string, pinned: boolean) =>
    call<Record<string, never>>(`/comments/${id}/pin`, { method: 'POST', body: { pinned } }),

  likeComment: (id: string) =>
    call<{ liked: boolean; likes: number }>(`/comments/${id}/like`, { method: 'POST' }),

  notifications: async () => {
    type Inbox = {
      notifications: Array<{
        id: string
        type: string
        category?: string
        commentId: string | null
        targetType: string | null
        targetId: string | null
        actorName: string
        body: string
        createdAt: string
        read: boolean
      }>
      unread: number
      systemUnread?: number
    }
    const cached = readCache<Inbox>('notifications', 10_000)
    if (cached) {
      void call<Inbox>('/notifications')
        .then((fresh) => writeCache('notifications', fresh))
        .catch(() => {})
      return cached
    }
    const fresh = await call<Inbox>('/notifications', { ttl: 10_000 })
    writeCache('notifications', fresh)
    return fresh
  },

  notificationsUncached: () =>
    call<{
      notifications: Array<{
        id: string
        type: string
        category?: string
        commentId: string | null
        targetType: string | null
        targetId: string | null
        actorName: string
        body: string
        createdAt: string
        read: boolean
      }>
      unread: number
      systemUnread?: number
    }>('/notifications', { fresh: true }),

  readNotification: (id: string) =>
    call<Record<string, never>>(`/notifications/${id}/read`, { method: 'POST' }),

  readNotifications: () =>
    call<Record<string, never>>('/notifications/read', { method: 'POST' }),

  postComment: (targetType: string, targetId: string, body: string, image?: string) =>
    call<{ id: string; status: string }>('/comments', {
      method: 'POST',
      body: { targetType, targetId, body, image },
    }),

  deleteComment: (id: string) =>
    call<Record<string, never>>(`/comments/${id}`, { method: 'DELETE' }),

  reactions: (targetType: string, targetId: string) =>
    call<{ count: number; mine: boolean }>(
      `/reactions?targetType=${encodeURIComponent(targetType)}&targetId=${encodeURIComponent(targetId)}`,
    ),

  toggleReaction: (targetType: string, targetId: string) =>
    call<{ active: boolean; count: number }>('/reactions/toggle', {
      method: 'POST',
      body: { targetType, targetId },
    }),

  settings: () =>
    call<{
      moderation: string
      novelModeration: 'on' | 'off'
      novelReviewMode: 'book' | 'chapter'
    }>('/settings', { ttl: 30 * 60_000, persistTtl: 6 * 3600_000 }),

  /* ---------- 书架 ---------- */

  shelfNovels: (
    params: { sort?: string; category?: string; q?: string; limit?: number; offset?: number } = {},
  ) => {
    const qs = new URLSearchParams()
    for (const [key, value] of Object.entries(params)) {
      if (value === undefined || value === '') continue
      qs.set(key, String(value))
    }
    const suffix = qs.toString()
    return call<{ novels: ShelfNovel[] }>(`/novels${suffix ? `?${suffix}` : ''}`, {
      ttl: 10 * 60_000,
      persistTtl: 6 * 3600_000,
    })
  },

  shelfNovel: (id: string) => call<ShelfDetail>(`/novels/${id}`),

  shelfCreateNovel: (body: {
    title: string
    intro?: string
    tags?: string[]
    visibility?: ShelfVisibility
    uploadMode?: 'book' | 'chapter'
  }) => call<{ id: string }>('/novels', { method: 'POST', body }),

  shelfUpdateNovel: (
    id: string,
    body: {
      title?: string
      intro?: string
      category?: string
      tags?: string[]
      visibility?: ShelfVisibility
      coverSeed?: string
      uploadMode?: 'book' | 'chapter'
    },
  ) => call<{ id: string }>(`/novels/${id}`, { method: 'PUT', body }),

  shelfDeleteNovel: (id: string) =>
    call<Record<string, never>>(`/novels/${id}`, { method: 'DELETE' }),

  uploadNovelCover: (id: string, input: { name: string; mime: string; content: string }) =>
    call<{ hasCover: boolean }>(`/novels/${id}/cover`, { method: 'POST', body: input }),

  removeNovelCover: (id: string) =>
    call<{ hasCover: boolean }>(`/novels/${id}/cover`, { method: 'DELETE' }),

  shelfSubmitNovel: (id: string) =>
    call<{ status: ShelfStatus }>(`/novels/${id}/submit`, { method: 'POST' }),

  shelfChapters: (id: string) =>
    call<{ chapters: ShelfChapter[] }>(`/novels/${id}/chapters`, {
      persistTtl: 6 * 3600_000,
    }),

  shelfCreateChapter: (novelId: string, body: { title: string; content?: string }) =>
    call<{ id: string; sort: number }>(`/novels/${novelId}/chapters`, {
      method: 'POST',
      body,
    }),

  shelfChapter: (novelId: string, chapterId: string) =>
    call<ShelfChapterDetail>(`/novels/${novelId}/chapters/${chapterId}`, {
      persistTtl: 6 * 3600_000,
    }),

  shelfLikeChapter: (novelId: string, chapterId: string) =>
    call<{ liked: boolean; count: number }>(
      `/novels/${novelId}/chapters/${chapterId}/like`,
      { method: 'POST' },
    ),

  shelfUpdateChapter: (
    novelId: string,
    chapterId: string,
    body: { title?: string; content?: string; sort?: number },
  ) =>
    call<{ id: string; status: ShelfStatus }>(`/novels/${novelId}/chapters/${chapterId}`, {
      method: 'PUT',
      body,
    }),

  shelfDeleteChapter: (novelId: string, chapterId: string) =>
    call<Record<string, never>>(`/novels/${novelId}/chapters/${chapterId}`, {
      method: 'DELETE',
    }),

  shelfOrderChapters: (novelId: string, ids: string[]) =>
    call<{ count: number }>(`/novels/${novelId}/chapters/order`, {
      method: 'POST',
      body: { ids },
    }),

  shelfSubmitChapter: (novelId: string, chapterId: string) =>
    call<{ status: ShelfStatus }>(`/novels/${novelId}/chapters/${chapterId}/submit`, {
      method: 'POST',
    }),

  shelfLike: (id: string) =>
    call<{ liked: boolean; likes: number }>(`/novels/${id}/like`, { method: 'POST' }),

  shelfFavorite: (id: string) =>
    call<{ favorited: boolean; favorites: number }>(`/novels/${id}/favorite`, {
      method: 'POST',
    }),

  shelfProgress: (id: string, chapterId: string, percent: number) =>
    call<{ percent: number }>(`/novels/${id}/progress`, {
      method: 'POST',
      body: { chapterId, percent },
    }),

  shelfMyNovels: () =>
    call<{ novels: ShelfNovel[] }>('/me/novels', { persistTtl: 5 * 60_000 }),

  shelfFavorites: () =>
    call<{ novels: ShelfNovel[] }>('/me/novels/favorites', { persistTtl: 5 * 60_000 }),

  shelfContinue: () =>
    call<{ items: ShelfContinueItem[] }>('/me/novels/progress', {
      persistTtl: 5 * 60_000,
    }),

  shelfComments: (novelId: string, chapterId: string) =>
    call<{ comments: ShelfComment[] }>(`/novels/${novelId}/chapters/${chapterId}/comments`),

  shelfComment: (novelId: string, chapterId: string, body: string, image?: string) =>
    call<{ id: string }>(`/novels/${novelId}/chapters/${chapterId}/comments`, {
      method: 'POST',
      body: { body, image },
    }),

  adminEditComment: (id: string, body: string) =>
    call<{ changed: boolean }>(`/admin/comments/${id}`, {
      method: 'POST',
      body: { body },
    }),

  adminShelfQueue: (kind: 'book' | 'chapter' = 'book', status = 'pending') =>
    call<{ novels?: ShelfNovel[]; chapters?: ShelfChapter[] }>(
      `/admin/novels?kind=${kind}&status=${status}`,
    ),

  adminNovelEdit: (id: string) =>
    call<{
      novel: { id: string; title: string; intro: string; category: string; status: string; word_count: number }
      chapters: Array<{ id: string; title: string; content: string; sort: number; status: string }>
    }>(`/admin/novels/${id}/edit`),

  adminSaveNovelEdit: (
    id: string,
    payload: {
      title?: string
      intro?: string
      category?: string
      chapters?: Array<{ id: string; title: string; content: string; sort?: number }>
    },
  ) => call<{ changed: boolean }>(`/admin/novels/${id}/edit`, { method: 'POST', body: payload }),

  adminReviewNovel: (id: string, action: 'approve' | 'reject', note = '') =>
    call<{ status: ShelfStatus }>(`/admin/novels/${id}/review`, {
      method: 'POST',
      body: { action, note },
    }),

  adminReviewChapter: (
    novelId: string,
    chapterId: string,
    action: 'approve' | 'reject',
    note = '',
  ) =>
    call<{ status: ShelfStatus }>(`/admin/novels/${novelId}/chapters/${chapterId}/review`, {
      method: 'POST',
      body: { action, note },
    }),

  adminShelfSettings: () =>
    call<{ novelModeration: 'on' | 'off'; novelReviewMode: 'book' | 'chapter' }>(
      '/admin/settings',
    ),

  setShelfSettings: (body: {
    novelModeration?: 'on' | 'off'
    novelReviewMode?: 'book' | 'chapter'
  }) =>
    call<{ novelModeration: 'on' | 'off'; novelReviewMode: 'book' | 'chapter' }>(
      '/admin/settings',
      { method: 'POST', body },
    ),


  /* ---------- 灵宠 ---------- */

  petsMe: () => call<PetMeData>('/pets/me'),

  petsStarter: () =>
    call<{ pet: PetView }>('/pets/starter', { method: 'POST', body: {} }),

  petsDraw: (mode: 'single' | 'ten') =>
    call<
      | { mode: 'single'; pet: PetView; cost: number }
      | {
          mode: 'ten'
          cost: number
          refund?: number
          batch: { id: string; items: PetView[] }
        }
    >('/pets/draw', { method: 'POST', body: { mode } }),

  petsDrawAbandon: (batchId: string) =>
    call<{ refunded: number }>('/pets/draw/abandon', {
      method: 'POST',
      body: { batchId },
    }),

  petsChoose: (batchId: string, index: number) =>
    call<{ pet: PetView }>('/pets/draw/choose', {
      method: 'POST',
      body: { batchId, index },
    }),

  petsPityClaimRandom: () =>
    call<{ pet: PetView; pity: PetPityView }>('/pets/pity/claim-random', {
      method: 'POST',
      body: {},
    }),

  petsPityClaimSelect: (speciesId: string) =>
    call<{ pet: PetView; pity: PetPityView }>('/pets/pity/claim-select', {
      method: 'POST',
      body: { speciesId },
    }),

  petsAction: (id: string, kind: 'meditate' | 'train' | 'explore') =>
    call<{
      pet: PetView
      gains: Record<string, number | string>
      energy: number
      event: PetActionEvent | null
    }>(`/pets/${id}/action`, { method: 'POST', body: { kind } }),

  petsAnswerQuiz: (id: string, choice: number) =>
    call<{
      correct: boolean
      kind: string
      name: string
      expMul: number
      minutes: number
      pet: PetView | null
    }>('/pets/quiz-answer', { method: 'POST', body: { id, choice } }),

  petsRename: (id: string, name: string) =>
    call<{ id: string; name: string }>(`/pets/${id}/rename`, {
      method: 'POST',
      body: { name },
    }),

  petsDisplay: (id: string, show: boolean) =>
    call<{ id: string; shown: boolean }>(`/pets/${id}/display`, {
      method: 'POST',
      body: { show },
    }),

  petsRelease: (id: string) =>
    call<{ released: boolean }>(`/pets/${id}/release`, { method: 'POST', body: {} }),

  petsUnlockSlot: () =>
    call<{ slotsUnlocked: number; cost: number }>('/pets/slots/unlock', {
      method: 'POST',
      body: {},
    }),

  petsBattle: (id: string, targetPetId: string) =>
    call<{
      id: string
      winnerSide: string
      reward: { exp: number; points: number } | null
      attackerName: string
      defenderName: string
    }>(`/pets/${id}/battle`, { method: 'POST', body: { targetPetId } }),

  petsTrialBattle: (id: string) =>
    call<{
      id: string
      winnerSide: string
      reward: { exp: number; points: number } | null
      attackerName: string
      defenderName: string
    }>(`/pets/${id}/battle`, { method: 'POST', body: { trial: true } }),

  petsBattleView: (id: string) => call<PetBattleView>(`/pets/battles/${id}`),

  petsSpeciesSubmitInfo: () => call<PetSpeciesSubmitInfo>('/pets/species-submit'),

  petsSpeciesSubmit: (input: {
    name: string
    description: string
    rarity: string
    gender: string
    baseLevel: number
    image: { mime: string; content: string; name?: string }
  }) =>
    call<{ species: PetSpeciesAdmin }>('/pets/species-submit', {
      method: 'POST',
      body: input,
    }),

  adminPetSpeciesGrants: () => call<{ grants: PetSpeciesGrant[] }>('/admin/pet-species-grants'),

  adminPetSpeciesGrantUsers: () =>
    call<{ users: PetSpeciesGrantUser[] }>('/admin/pet-species-grants/users'),

  createPetSpeciesGrant: (input: { userId: string; note?: string }) =>
    call<{ grant: PetSpeciesGrant }>('/admin/pet-species-grants', {
      method: 'POST',
      body: input,
    }),

  revokePetSpeciesGrant: (id: string) =>
    call<{ revoked: boolean }>(`/admin/pet-species-grants/${id}`, {
      method: 'DELETE',
      body: {},
    }),

  petsShop: () => call<{ items: PetItemView[] }>('/pets/shop'),

  petsCodex: () =>
    call<{
      total: number
      collected: number
      items: Array<{
        id: string
        name: string
        description: string
        rarity: string | null
        imageUrl: string | null
        active: boolean
        owned: boolean
        ownedCount: number
      }>
    }>('/pets/codex'),

  petsBuy: (itemId: string, count = 1) =>
    call<{ itemId: string; count: number; spent: number }>('/pets/shop/buy', {
      method: 'POST',
      body: { itemId, count },
    }),

  petsUseItem: (petId: string, itemId: string, count = 1) =>
    call<{ pet: PetView; itemId: string; remaining: number; used: number }>(`/pets/${petId}/use`, {
      method: 'POST',
      body: { itemId, count },
    }),

  adminPetItems: () => call<{ items: PetItemView[] }>('/admin/pet-items'),

  saveAdminPetItem: (input: {
    id?: string
    name: string
    description?: string
    kind: string
    value?: number
    price?: number
    active?: boolean
    sort?: number
    limitEnabled?: boolean
    limitCount?: number
  }) => call<{ item: PetItemView }>('/admin/pet-items', { method: 'POST', body: input }),

  deleteAdminPetItem: (id: string) =>
    call<{ deleted: boolean }>(`/admin/pet-items/${id}`, { method: 'DELETE', body: {} }),

  petsQuestView: (scope: 'power' | 'deify') =>
    call<{ scope: string }>('/pets/quests/view', { method: 'POST', body: { scope } }),

  petsLeaderboard: (scope: 'power' | 'deify' | 'personal') =>
    call<{
      scope: string
      weekly?: { weekKey: string; expiresAt: string }
      items: Array<
        | (PetView & {
            rank: number
            owner: { name: string; uid: string }
            weeklyTitle?: { title: string; style: string; rank: number } | null
          })
        | PetPersonalBoardItem
      >
    }>(`/pets/leaderboard?scope=${scope}`, { ttl: 30_000 }),

  petsProfile: (uid: string) =>
    call<{
      owner: { name: string; uid: string; verified: boolean }
      pet: PetView | null
    }>(`/pets/profile/${uid}`, { ttl: 30_000 }),

  adminPetConfig: () => call<{ config: unknown }>('/admin/pets/config'),

  saveAdminPetConfig: (config: unknown) =>
    call<{ config: unknown }>('/admin/pets/config', { method: 'POST', body: { config } }),

  adminPetList: (q = '', offset = 0, limit = 20) =>
    call<{
      items: Array<PetView & { owner: { name: string; uid: string } }>
      total: number
      offset: number
      limit: number
    }>(`/admin/pets?q=${encodeURIComponent(q)}&offset=${offset}&limit=${limit}`),

  adminUpdatePet: (id: string, patch: Record<string, unknown>) =>
    call<{ pet: PetView }>(`/admin/pets/${id}`, { method: 'POST', body: patch }),

  adminReleasePet: (id: string) =>
    call<{ released: boolean }>(`/admin/pets/${id}`, { method: 'DELETE', body: {} }),

  adminPetSpecies: () => call<{ items: PetSpeciesAdmin[] }>('/admin/pet-species'),

  adminGrants: () =>
    call<{
      items: AssetGrantRecord[]
      userTotal: number
      verifiedTotal: number
    }>('/admin/grants'),

  adminGrant: (payload: {
    asset: 'points' | 'member_points' | 'product'
    amount: number
    scope: 'all' | 'verified'
    productId?: string
    note?: string
  }) => call<AdminGrantResult>('/admin/grants', { method: 'POST', body: payload }),

  saveAdminPetSpecies: (input: {
    id?: string
    name: string
    description?: string
    active?: boolean
    sort?: number
    rarity?: string | null
    gender?: string | null
    baseLevel?: number
  }) => call<{ species: PetSpeciesAdmin }>('/admin/pet-species', { method: 'POST', body: input }),

  uploadPetSpeciesImage: (id: string, payload: { mime: string; content: string; name?: string }) =>
    call<{ hasImage: boolean }>(`/admin/pet-species/${id}/image`, { method: 'POST', body: payload }),

  deletePetSpeciesImage: (id: string) =>
    call<{ hasImage: boolean }>(`/admin/pet-species/${id}/image`, { method: 'DELETE', body: {} }),

  deletePetSpecies: (id: string) =>
    call<{ deleted: boolean }>(`/admin/pet-species/${id}`, { method: 'DELETE', body: {} }),

  admin: {
    passwordResets: (status = 'pending') =>
      call<{
        requests: Array<{
          id: string
          name: string
          uid: string
          verified: boolean
          reason: string
          contact: string
          status: string
          createdAt: string
        }>
      }>(`/admin/password-resets?status=${encodeURIComponent(status)}`),

    handlePasswordReset: (id: string, action: 'approve' | 'reject') =>
      call<{ status: string; temporaryPassword?: string }>(
        `/admin/password-resets/${id}`,
        { method: 'POST', body: { action } },
      ),

    loginRequests: () =>
      call<{
        requests: Array<{
          id: string
          userId: string
          userName: string
          userUid: string
          device: string
          createdAt: string
        }>
      }>('/admin/login-requests'),

    decideLoginRequest: (
      id: string,
      action: 'approve' | 'deny',
      mode?: 'concurrent' | 'exclusive',
    ) =>
      call<{ action?: string; mode?: string }>(`/admin/login-requests/${id}`, {
        method: 'POST',
        body: { action, ...(mode ? { mode } : {}) },
      }),

    reports: (status = 'pending') =>
      call<{ reports: ReportItem[] }>(`/admin/reports?status=${encodeURIComponent(status)}`),

    reviewReport: (
      id: string,
      action: 'dismiss' | 'warn' | 'restrict' | 'suspend' | 'freeze',
      payload: { days?: number; note?: string } = {},
    ) =>
      call<Record<string, unknown>>(`/admin/reports/${id}`, {
        method: 'POST',
        body: { action, ...payload },
      }),

    penalizeUser: (
      userId: string,
      kind: 'warning' | 'interaction' | 'publish' | 'freeze',
      payload: { days?: number; note: string; reason?: string },
    ) =>
      call<Record<string, unknown>>(`/admin/users/${userId}/penalty`, {
        method: 'POST',
        body: { kind, ...payload },
      }),

    liftPenalty: (userId: string, kind: 'interaction' | 'publish' | 'freeze') =>
      call<Record<string, unknown>>(`/admin/users/${userId}/penalty/lift`, {
        method: 'POST',
        body: { kind },
      }),

    penalties: (userId: string) =>
      call<{ penalties: PenaltyItem[] }>(`/admin/users/${userId}/penalties`),

    tasks: () =>
      call<{
        tasks: Array<{
          kind: string
          title: string
          points: number
          dailyLimit: number
          active: boolean
        }>
      }>('/admin/tasks'),

    saveTask: (payload: Record<string, unknown>) =>
      call<Record<string, never>>('/admin/tasks', { method: 'POST', body: payload }),

    products: () =>
      call<{
        products: Array<{
          id: string
          title: string
          description: string
          price: number
          currency: string
          kind: string
          value: string | null
          durationDays: number
          active: boolean
          sort: number
          image: string | null
        }>
      }>('/admin/products'),

    saveProduct: (payload: Record<string, unknown>) =>
      call<{ id: string }>('/admin/products', { method: 'POST', body: payload }),

    setProductActive: (id: string, active: boolean) =>
      call<Record<string, never>>(`/admin/products/${id}`, {
        method: 'POST',
        body: { active },
      }),

    deleteProduct: (id: string) =>
      call<Record<string, never>>(`/admin/products/${id}`, { method: 'DELETE' }),

    batchProducts: (ids: string[], active: boolean) =>
      call<{ count: number }>('/admin/products/batch', { method: 'POST', body: { ids, active } }),

    versions: () =>
      call<{
        versions: Array<{ version: number; publishedAt: string; publisher: string; size: number }>
      }>('/admin/versions'),

    rollback: (version: number) =>
      call<{ version: number }>('/admin/rollback', { method: 'POST', body: { version } }),

    publish: (content: unknown, baseUpdatedAt?: string) =>
      call<{ version: number }>('/admin/publish', {
        method: 'POST',
        body: { content, baseUpdatedAt },
      }),

    activity: () =>
      call<{
        activity: Array<{
          id: string
          userName: string
          action: string
          detail: string
          createdAt: string
        }>
      }>('/admin/activity'),

    keys: () =>
      call<{
        keys: Array<{
          code: string
          kind: string
          spec: string | null
          specLabel: string
          note: string
          createdAt: string
          usedAt: string | null
          usedBy: string | null
          expiresAt: string | null
        }>
      }>('/admin/keys'),

    createKeys: (
      spec: {
        kind: 'crew' | 'member' | 'admin'
        role?: number
        season?: number
        grade?: number
        klass?: number
        memberId?: string
        memberName?: string
        perms?: AdminPerm[]
      },
      count: number,
      expiresInDays: number,
      note: string,
    ) =>
      call<{ keys: string[] }>('/admin/keys', {
        method: 'POST',
        body: { ...spec, count, expiresInDays, note },
      }),

    revokeKey: (code: string) =>
      call<Record<string, never>>(`/admin/keys/${code}`, { method: 'DELETE' }),

    comments: (status: string) =>
      call<{
        comments: Array<{
          id: string
          body: string
          status: string
          createdAt: string
          targetType: string
          targetId: string
          author: string
        }>
      }>(`/admin/comments?status=${status}`),

    moderate: (id: string, status: 'published' | 'hidden' | 'pending' | 'delete') =>
      call<Record<string, never>>(`/admin/comments/${id}`, {
        method: 'POST',
        body: { status },
      }),

    users: () =>
      call<{
        users: Array<{
          id: string
          uid: string
          name: string
          avatar: string | null
          role: string
          verified: boolean
          novelReviewExempt?: boolean
          hasInlineAvatar?: boolean
          label: string
          titles: string[]
          perms: string[]
          badgeStyle: string | null
          titleStyles: Record<string, string>
          memberId: string | null
          keyCode: string | null
          warnings?: number
          interactionUntil?: string | null
          publishUntil?: string | null
          frozenUntil?: string | null
          createdAt: string
        }>
      }>('/admin/users'),

    userAvatars: (ids: string[]) =>
      call<{ avatars: Record<string, string> }>(
        `/admin/user-avatars?ids=${encodeURIComponent(ids.join(','))}`,
      ),

    setVerified: (id: string, verified: boolean) =>
      call<Record<string, never>>(`/admin/users/${id}`, {
        method: 'POST',
        body: { verified },
      }),

    updateUser: (
      id: string,
      patch: {
        name?: string
        password?: string
        verified?: boolean
        novelReviewExempt?: boolean
        titles?: string[]
        memberId?: string | null
        perms?: string[]
        role?: 'admin' | 'visitor'
        badgeStyle?: string | null
  titleStyles?: Record<string, string>
  plates?: string[]
      },
    ) =>
      call<Record<string, never>>(`/admin/users/${id}`, { method: 'POST', body: patch }),

    deleteUser: (id: string) =>
      call<{ deleted: string }>(`/admin/users/${id}`, { method: 'DELETE' }),

    setUid: (id: string, uid: number) =>
      call<{ uid: string }>(`/admin/users/${id}/uid`, { method: 'POST', body: { uid } }),

    setModeration: (moderation: 'on' | 'off') =>
      call<{ moderation: string }>('/admin/settings', {
        method: 'POST',
        body: { moderation },
      }),

  },
}

function authHeader(): Record<string, string> {
  const token = getToken()
  return token ? { authorization: `Bearer ${token}` } : {}
}

/* ---------------- 登录态缓存 ---------------- */

const USER_KEY = 'yacc:user'

/** 把用户信息缓存一份，网络不好时也能显示成已登录 */
export function cacheUser(user: SessionUser): void {
  try {
    localStorage.setItem(USER_KEY, JSON.stringify(user))
  } catch {
    /* 忽略 */
  }
}

export function readCachedUser(): SessionUser | null {
  try {
    const raw = localStorage.getItem(USER_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as SessionUser
    return parsed?.id && parsed?.name ? parsed : null
  } catch {
    return null
  }
}

export function clearCachedUser(): void {
  try {
    localStorage.removeItem(USER_KEY)
  } catch {
    /* 忽略 */
  }
}

/** 只有确认是「未登录/过期」才清 token */
export function isAuthError(err: unknown): boolean {
  return err instanceof ApiError && err.status === 401
}
