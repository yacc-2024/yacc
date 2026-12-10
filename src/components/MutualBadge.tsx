/** 互相关注标志：参考抖音的「朋友 / 互关」标签 */
export function MutualBadge({ className = '' }: { className?: string }) {
  return (
    <span
      className={`mutual-badge ${className}`.trim()}
      title="你们互相关注"
      aria-label="互相关注"
    >
      互关
    </span>
  )
}
