import { useState, type ReactNode } from 'react'
import { Icon } from './Icon'

/** 可折叠分区：默认收起，标题右侧显示摘要 */
export function Fold({
  title,
  summary,
  defaultOpen = false,
  children,
}: {
  title: string
  summary?: string
  defaultOpen?: boolean
  children: ReactNode
}) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <section className="fold">
      <button type="button" className="fold__head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="fold__title">{title}</span>
        {summary && !open ? <span className="fold__summary">{summary}</span> : null}
        <span className={`fold__chev${open ? ' fold__chev--open' : ''}`}>
          <Icon name="chevron-down" size={16} />
        </span>
      </button>
      {open ? <div className="fold__body">{children}</div> : null}
    </section>
  )
}
