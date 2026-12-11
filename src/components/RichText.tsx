import { Link } from 'react-router-dom'
import type { MentionRef } from '../lib/api'

const MENTION_RE =
  /(^|[^\w@])@([^\s@，。！？、,.!?：:；;（）()【】\[\]“”"'《》<>]{2,12})/g

/**
 * 把正文里的 @昵称 渲染成蓝色/强调色链接，点击进入对应主页。
 * 只把服务端确认存在的账号变成链接，未知昵称保持普通文字。
 */
export function RichText({
  text,
  mentions,
  className,
}: {
  text: string
  mentions?: MentionRef[] | null
  className?: string
}) {
  const map = new Map((mentions ?? []).map((item) => [item.name, item.uid]))
  if (map.size === 0) return <span className={className}>{text}</span>

  const nodes: React.ReactNode[] = []
  let last = 0
  let index = 0
  MENTION_RE.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = MENTION_RE.exec(text))) {
    const prefix = match[1] ?? ''
    const name = match[2]
    const atStart = match.index + prefix.length
    if (atStart > last) nodes.push(text.slice(last, atStart))
    const uid = map.get(name)
    if (uid) {
      nodes.push(
        <Link
          key={`mention-${index}`}
          to={`/u/${uid}`}
          className="mention-link"
          onClick={(e) => e.stopPropagation()}
        >
          @{name}
        </Link>,
      )
    } else {
      nodes.push(`@${name}`)
    }
    index += 1
    last = match.index + match[0].length
  }
  if (last < text.length) nodes.push(text.slice(last))
  return <span className={className}>{nodes}</span>
}
