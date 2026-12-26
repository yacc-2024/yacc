/** 身份 / 称号框：论坛、主页、我的页共用 */

export type BadgeKind = 'admin' | 'crew' | 'member' | 'guest'
export type BadgeStyle =
  | 'auto'
  | 'crew'
  | 'member'
  | 'vip'
  | 'svip'
  | 'gold'
  | 'emerald'
  | 'silver'
  | 'neon'
  | 'rosy'
  | 'plain'
  | 'tianbang1'
  | 'tianbang2'
  | 'tianbang3'
  | 'tianbang4'

export function badgeKindOf(
  role: string | undefined,
  uid: number | null | undefined,
  verified?: boolean,
): BadgeKind {
  if (role === 'admin' || role === 'superadmin') return 'admin'
  const code = String(uid ?? '').padStart(5, '0')
  if (code[0] === '1') return 'crew'
  if (code[0] === '2') return 'member'
  if (verified) return 'member'
  return 'guest'
}

export function badgeLabelOf(kind: BadgeKind): string {
  if (kind === 'admin') return '管理员'
  if (kind === 'crew') return '剧组成员'
  if (kind === 'member') return '认证成员'
  return '普通访客'
}

/** 后台可选的铭牌（用外观描述命名） */
export const BADGE_STYLES: Array<{ value: BadgeStyle; label: string }> = [
  { value: 'auto', label: '跟随身份' },
  { value: 'crew', label: '蓝底认证' },
  { value: 'member', label: '金底认证' },
  { value: 'vip', label: '紫粉渐变' },
  { value: 'svip', label: '黑金六边' },
  { value: 'gold', label: '金色丝带' },
  { value: 'emerald', label: '翡翠渐变' },
  { value: 'silver', label: '银灰渐变' },
  { value: 'neon', label: '霓虹渐变' },
  { value: 'rosy', label: '玫瑰渐变' },
  { value: 'plain', label: '普通铭牌' },
  { value: 'tianbang1', label: '天榜·破晓执炬' },
  { value: 'tianbang2', label: '天榜·守夜星辰' },
  { value: 'tianbang3', label: '天榜·回声之刃' },
  { value: 'tianbang4', label: '天榜·微光同行' },
]

const TIANBANG_SEALS: Record<string, string> = {
  tianbang1: '壹',
  tianbang2: '贰',
  tianbang3: '叁',
  tianbang4: '灵',
}

/** 灵宠天榜 · 每周称号铭牌（对应设计稿） */
export function WeeklyTitleBadge({ title, style }: { title: string; style: string }) {
  const tier = Object.prototype.hasOwnProperty.call(TIANBANG_SEALS, style) ? style : 'tianbang4'
  const n = tier.slice(-1)
  return (
    <span className={`weekly-plaque weekly-plaque--${n}`}>
      <span className="weekly-plaque__inner" aria-hidden="true" />
      <svg className="weekly-plaque__wing" viewBox="0 0 7 14" aria-hidden="true">
        <path d="M1 1 L6 3.5 L1 7 L6 10.5 L1 13" fill="none" stroke="currentColor" strokeWidth="1" />
      </svg>
      <span className="weekly-plaque__seal" aria-hidden="true">
        {TIANBANG_SEALS[tier]}
      </span>
      <span className="weekly-plaque__title">{title}</span>
      <span className="weekly-plaque__micro" aria-hidden="true">
        WEEKLY · TOP 20
      </span>
      <svg className="weekly-plaque__wing weekly-plaque__wing--r" viewBox="0 0 7 14" aria-hidden="true">
        <path d="M1 1 L6 3.5 L1 7 L6 10.5 L1 13" fill="none" stroke="currentColor" strokeWidth="1" />
      </svg>
    </span>
  )
}

export function Badge({
  kind,
  style,
  label,
}: {
  kind: BadgeKind
  style?: string | null
  label?: string
}) {
  const cls = style && style !== 'auto' ? style : kind
  // 灵宠每周天榜称号：按设计稿用专属铭牌组件
  if (cls.startsWith('tianbang')) {
    return <WeeklyTitleBadge title={label ?? ''} style={cls} />
  }
  // 认证类：蓝 V（剧组）/ 黄 V（学校认证）
  if (cls === 'crew' || cls === 'member') {
    return (
      <span className={`badge-v badge-v--${cls === 'crew' ? 'blue' : 'gold'}`}>
        <span className="badge-v__mark" aria-hidden="true">
          <svg
            viewBox="0 0 12 12"
            width="10"
            height="10"
            style={{ transform: 'skewX(-14deg)', transformOrigin: 'center' }}
          >
            <path
              d="M3 3 L6 9 L9 3"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="butt"
              strokeLinejoin="miter"
            />
          </svg>
        </span>
        <span>{label ?? badgeLabelOf(kind)}</span>
      </span>
    )
  }
  return (
    <span className={`svip svip--${cls}`}>
      {cls === 'admin' ? <span className="svip__star">★</span> : null}
      {cls === 'member' ? <span className="svip__check">✓</span> : null}
      {label ?? badgeLabelOf(kind)}
    </span>
  )
}

/** 身份徽章 + 自定义称号铭牌，统一由这里渲染，避免各页面不一致 */
export function TitleBadges({
  role,
  uid,
  verified,
  badgeStyle,
  titleStyles,
  titles,
  shownTitles,
}: {
  role: string | undefined
  uid: number | null | undefined
  verified?: boolean
  badgeStyle?: string | null
  titleStyles?: Record<string, string> | null
  titles?: string[] | null
  shownTitles?: string[] | null
}) {
  const kind = badgeKindOf(role, uid, verified)
  const shown = (shownTitles ?? []).filter((t) => typeof t === 'string' && t.trim())
  const list = shown.length > 0 ? shown : (titles ?? []).slice(0, 1)

  if (list.length === 0) {
    // 没有任何称号时按身份显示（认证账号默认带身份铭牌）
    return kind === 'guest' ? null : <Badge kind={kind} style={badgeStyle ?? null} />
  }

  const IDENTITY = ['管理员', '剧组成员', '认证成员']

  return (
    <>
      {list.map((t) => (
        <Badge
          key={t}
          kind={kind}
          style={IDENTITY.includes(t) ? null : (titleStyles?.[t] ?? null)}
          label={t}
        />
      ))}
    </>
  )
}
