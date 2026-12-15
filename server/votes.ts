import type { DB } from './db'
import { randomHex } from './crypto'

export type VoteScope = 'bookshelf' | 'site'
export type VoteEligibility = 'all' | 'verified'

export interface VoteRules {
  eligibility: VoteEligibility
  login: { enabled: boolean; amount: number }
  post: { enabled: boolean; amount: number; dailyLimit: number }
  comment: { enabled: boolean; amount: number; dailyLimit: number }
  fixed: { enabled: boolean; mode: 'once' | 'periodic'; interval: 'day' | 'week' | 'month' }
  allowSelfVote: boolean
  allowChangeVote: boolean
  maxTickets: number
}

export const DEFAULT_VOTE_RULES: VoteRules = {
  eligibility: 'verified',
  login: { enabled: true, amount: 1 },
  post: { enabled: true, amount: 1, dailyLimit: 1 },
  comment: { enabled: true, amount: 1, dailyLimit: 1 },
  fixed: { enabled: true, mode: 'once', interval: 'day' },
  allowSelfVote: false,
  allowChangeVote: false,
  maxTickets: 0,
}

export interface VoteEventRow {
  id: string
  scope: VoteScope
  title: string
  ticket_name: string
  description: string
  start_at: string
  end_at: string
  status: string
  rules: string
  show_live: number
  activity_id: string | null
  created_by: string | null
  created_at: string
  updated_at: string
  published_at: string | null
  published_by: string | null
}

export interface VoteEventView {
  id: string
  scope: VoteScope
  title: string
  ticketName: string
  description: string
  startAt: string
  endAt: string
  status: string
  showLive: boolean
  activityId: string | null
  rules: VoteRules
  phase: 'draft' | 'upcoming' | 'active' | 'ended' | 'published'
  publishedAt: string | null
}

export interface VoteOptionRow {
  id: string
  event_id: string
  target_type: string
  target_id: string
  label: string
  sort: number
  created_at: string
}

export function parseVoteRules(raw: string | null | undefined): VoteRules {
  let value: Record<string, unknown> = {}
  try {
    value = raw ? (JSON.parse(raw) as Record<string, unknown>) : {}
  } catch {
    value = {}
  }
  const object = (key: string) =>
    value[key] && typeof value[key] === 'object'
      ? (value[key] as Record<string, unknown>)
      : {}
  const number = (n: unknown, fallback: number, min = 0, max = 1000) => {
    const parsed = Number(n)
    return Number.isFinite(parsed) ? Math.max(min, Math.min(max, Math.floor(parsed))) : fallback
  }
  const login = object('login')
  const post = object('post')
  const comment = object('comment')
  const fixed = object('fixed')
  return {
    eligibility: value.eligibility === 'all' ? 'all' : 'verified',
    login: {
      enabled: login.enabled === undefined ? DEFAULT_VOTE_RULES.login.enabled : Boolean(login.enabled),
      amount: number(login.amount, DEFAULT_VOTE_RULES.login.amount, 1, 100),
    },
    post: {
      enabled: post.enabled === undefined ? DEFAULT_VOTE_RULES.post.enabled : Boolean(post.enabled),
      amount: number(post.amount, DEFAULT_VOTE_RULES.post.amount, 1, 100),
      dailyLimit: number(post.dailyLimit, DEFAULT_VOTE_RULES.post.dailyLimit, 0, 100),
    },
    comment: {
      enabled:
        comment.enabled === undefined ? DEFAULT_VOTE_RULES.comment.enabled : Boolean(comment.enabled),
      amount: number(comment.amount, DEFAULT_VOTE_RULES.comment.amount, 1, 100),
      dailyLimit: number(comment.dailyLimit, DEFAULT_VOTE_RULES.comment.dailyLimit, 0, 100),
    },
    fixed: {
      enabled:
        fixed.enabled === undefined ? DEFAULT_VOTE_RULES.fixed.enabled : Boolean(fixed.enabled),
      mode: fixed.mode === 'periodic' ? 'periodic' : 'once',
      interval:
        fixed.interval === 'week' || fixed.interval === 'month' ? fixed.interval : 'day',
    },
    allowSelfVote:
      value.allowSelfVote === undefined
        ? DEFAULT_VOTE_RULES.allowSelfVote
        : Boolean(value.allowSelfVote),
    allowChangeVote:
      value.allowChangeVote === undefined
        ? DEFAULT_VOTE_RULES.allowChangeVote
        : Boolean(value.allowChangeVote),
    maxTickets: number(value.maxTickets, DEFAULT_VOTE_RULES.maxTickets, 0, 100000),
  }
}

export function voteEventView(row: VoteEventRow): VoteEventView {
  return {
    id: row.id,
    scope: row.scope,
    title: row.title,
    ticketName: row.ticket_name,
    description: row.description,
    startAt: row.start_at,
    endAt: row.end_at,
    status: row.status,
    showLive: Boolean(row.show_live),
    activityId: row.activity_id,
    rules: parseVoteRules(row.rules),
    phase: votePhase(row),
    publishedAt: row.published_at,
  }
}

export function votePhase(event: Pick<VoteEventRow, 'status' | 'start_at' | 'end_at'>): VoteEventView['phase'] {
  if (event.status === 'published') return 'published'
  if (event.status === 'draft') return 'draft'
  const now = new Date().toISOString()
  if (event.status === 'ended') return 'ended'
  if (now < event.start_at) return 'upcoming'
  if (now >= event.end_at) return 'ended'
  return 'active'
}

export function canVote(
  me: { id: string; role: string; verified: boolean } | null,
  event: Pick<VoteEventRow, 'rules' | 'status'>,
): boolean {
  if (!me || me.role === 'admin' || me.role === 'superadmin') return false
  const rules = parseVoteRules(event.rules)
  if (rules.eligibility === 'all') return true
  return Boolean(me.verified)
}

export function localDay(date = new Date()): string {
  return new Date(date.getTime() + 8 * 3600_000).toISOString().slice(0, 10)
}

export function localPeriod(interval: 'day' | 'week' | 'month', date = new Date()): string {
  if (interval === 'month') return localDay(date).slice(0, 7)
  if (interval === 'week') {
    const day = new Date(date.getTime() + 8 * 3600_000)
    const weekDay = day.getUTCDay() || 7
    day.setUTCDate(day.getUTCDate() - weekDay + 1)
    return `week:${day.toISOString().slice(0, 10)}`
  }
  return localDay(date)
}

export async function insertVoteEvent(
  db: DB,
  input: {
    scope: VoteScope
    title: string
    ticketName: string
    description?: string
    startAt: string
    endAt: string
    status?: string
    rules?: unknown
    activityId?: string | null
    createdBy?: string | null
  },
): Promise<VoteEventRow> {
  const id = randomHex(8)
  const now = new Date().toISOString()
  const rules = parseVoteRules(JSON.stringify(input.rules ?? {}))
  await db
    .prepare(
      `INSERT INTO vote_events
        (id, scope, title, ticket_name, description, start_at, end_at, status, rules,
         show_live, activity_id, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`,
    )
    .bind(
      id,
      input.scope,
      input.title,
      input.ticketName,
      input.description ?? '',
      input.startAt,
      input.endAt,
      input.status ?? 'draft',
      JSON.stringify(rules),
      input.activityId ?? null,
      input.createdBy ?? null,
      now,
      now,
    )
    .run()
  return (await db.prepare('SELECT * FROM vote_events WHERE id = ?').bind(id).first<VoteEventRow>())!
}

export async function getVoteEvent(db: DB, id: string): Promise<VoteEventRow | null> {
  return db.prepare('SELECT * FROM vote_events WHERE id = ?').bind(id).first<VoteEventRow>()
}

export async function getVoteOptions(db: DB, eventId: string): Promise<VoteOptionRow[]> {
  return db
    .prepare('SELECT * FROM vote_options WHERE event_id = ? ORDER BY sort ASC, created_at ASC')
    .bind(eventId)
    .all<VoteOptionRow>()
}

export async function voteBalance(db: DB, eventId: string, userId: string): Promise<number> {
  const [earned, used] = await Promise.all([
    db
      .prepare(
        'SELECT COALESCE(SUM(amount), 0) AS n FROM vote_ticket_ledger WHERE event_id = ? AND user_id = ?',
      )
      .bind(eventId, userId)
      .first<{ n: number }>(),
    db
      .prepare(
        'SELECT COALESCE(SUM(count), 0) AS n FROM vote_ballots WHERE event_id = ? AND user_id = ?',
      )
      .bind(eventId, userId)
      .first<{ n: number }>(),
  ])
  return Number(earned?.n ?? 0) - Number(used?.n ?? 0)
}

export async function grantVoteTicket(
  db: DB,
  input: {
    eventId: string
    userId: string
    amount: number
    source: string
    sourceKey: string
    note?: string
    createdBy?: string
  },
): Promise<void> {
  if (input.amount <= 0) return
  await db
    .prepare(
      `INSERT OR IGNORE INTO vote_ticket_ledger
        (id, event_id, user_id, amount, source, source_key, note, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      randomHex(8),
      input.eventId,
      input.userId,
      Math.floor(input.amount),
      input.source,
      input.sourceKey,
      input.note ?? null,
      input.createdBy ?? null,
      new Date().toISOString(),
    )
    .run()
}

export async function grantLoginVote(db: DB, event: VoteEventRow, userId: string): Promise<void> {
  if (votePhase(event) !== 'active') return
  const rules = parseVoteRules(event.rules)
  if (!rules.login.enabled) return
  await grantVoteTicket(db, {
    eventId: event.id,
    userId,
    amount: rules.login.amount,
    source: 'login',
    sourceKey: localDay(),
    note: '每日登录',
  })
}

/** 发帖 / 评论后按活动规则发票；同一天同一来源只记一次。 */
export async function grantActionVote(
  db: DB,
  user: { id: string; role: string; verified: boolean },
  source: 'post' | 'comment',
  refId: string,
): Promise<void> {
  const events = await db
    .prepare("SELECT * FROM vote_events WHERE status = 'active'")
    .all<VoteEventRow>()
  for (const event of events) {
    if (votePhase(event) !== 'active') continue
    if (!canVote(user, event)) continue
    const rules = parseVoteRules(event.rules)
    const rule = rules[source]
    if (!rule.enabled || rule.dailyLimit <= 0) continue
    const day = localDay()
    const count = await db
      .prepare(
        `SELECT COUNT(*) AS n FROM vote_ticket_ledger
         WHERE event_id = ? AND user_id = ? AND source = ? AND source_key LIKE ?`,
      )
      .bind(event.id, user.id, source, `${day}:%`)
      .first<{ n: number }>()
    if (Number(count?.n ?? 0) >= rule.dailyLimit) continue
    await grantVoteTicket(db, {
      eventId: event.id,
      userId: user.id,
      amount: rule.amount,
      source,
      sourceKey: `${day}:${refId}`,
      note: source === 'post' ? '发帖' : '评论',
    })
  }
}

export async function voteCounts(
  db: DB,
  eventId: string,
): Promise<Array<{ optionId: string; base: number; adjustment: number; count: number }>> {
  const [baseRows, adjustRows] = await Promise.all([
    db
      .prepare(
        `SELECT option_id, COALESCE(SUM(count), 0) AS n
         FROM vote_ballots WHERE event_id = ? GROUP BY option_id`,
      )
      .bind(eventId)
      .all<{ option_id: string; n: number }>(),
    db
      .prepare(
        `SELECT option_id, COALESCE(SUM(delta), 0) AS n
         FROM vote_adjustments WHERE event_id = ? GROUP BY option_id`,
      )
      .bind(eventId)
      .all<{ option_id: string; n: number }>(),
  ])
  const map = new Map<string, { base: number; adjustment: number }>()
  for (const row of baseRows) {
    map.set(row.option_id, { base: Number(row.n ?? 0), adjustment: 0 })
  }
  for (const row of adjustRows) {
    const current = map.get(row.option_id) ?? { base: 0, adjustment: 0 }
    current.adjustment = Number(row.n ?? 0)
    map.set(row.option_id, current)
  }
  return Array.from(map.entries()).map(([optionId, v]) => ({
    optionId,
    base: v.base,
    adjustment: v.adjustment,
    count: v.base + v.adjustment,
  }))
}
