import type { ForumPost } from '../lib/api'
import { TitleBadges } from './Badge'

/**
 * 帖子的称号铭牌：列表、首页、详情共用，保证同一用户在哪儿看到都一样。
 * 论坛空间紧，只展示用户主页里选定的第一个称号。
 */
export function PostBadges({ post }: { post: ForumPost }) {
  const titles = (post.titles ?? [post.badge]).filter(
    (title): title is string => typeof title === 'string' && title.trim().length > 0,
  )
  const shownTitles = (post.shownTitles ?? [])
    .filter((title): title is string => typeof title === 'string' && title.trim().length > 0)
    .slice(0, 1)

  return (
    <TitleBadges
      role={post.badgeKind === 'admin' ? 'admin' : 'visitor'}
      uid={post.badgeKind === 'crew' ? 10000 : post.badgeKind === 'member' ? 20000 : null}
      badgeStyle={post.badgeStyle ?? null}
      titleStyles={post.titleStyles ?? {}}
      titles={titles}
      shownTitles={shownTitles}
    />
  )
}
