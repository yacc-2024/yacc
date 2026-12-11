import { useMentionDirectory } from '../hooks/useMentionDirectory'
import { RichText } from './RichText'

/** 公告、活动、关于等官方内容：@昵称 也可以跳转到成员主页 */
export function OfficialRichText({
  text,
  className,
}: {
  text: string
  className?: string
}) {
  const mentions = useMentionDirectory()
  return <RichText text={text} mentions={mentions} className={className} />
}
