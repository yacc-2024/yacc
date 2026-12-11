import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { api } from '../lib/api'
import { Avatar } from './ui'
import { Icon } from './Icon'

interface MentionUser {
  uid: string
  name: string
  avatar: string | null
  label: string
}

const TOKEN_RE =
  /(^|[^\w@])@([^\s@，。！？、,.!?：:；;（）()【】\[\]“”"'《》<>]{0,12})$/
const MENTIONABLE = /^[^\s@，。！？、,.!?：:；;（）()【】\[\]“”"'《》<>]{2,12}$/

/**
 * 带 @ 成员选择器的输入框。
 * 输入 @ 后在屏幕下方弹出可搜索的成员列表，选中后插入 @昵称。
 */
export function MentionField({
  value,
  onChange,
  placeholder,
  className,
  rows = 2,
  maxLength,
  ariaLabel,
  style,
  singleLine = false,
  onEnter,
  disabled,
  id,
}: {
  value: string
  onChange: (value: string) => void
  placeholder?: string
  className?: string
  rows?: number
  maxLength?: number
  ariaLabel?: string
  style?: CSSProperties
  singleLine?: boolean
  onEnter?: () => void
  disabled?: boolean
  id?: string
}) {
  const ref = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [tokenStart, setTokenStart] = useState(0)
  const [results, setResults] = useState<MentionUser[]>([])
  const [active, setActive] = useState(0)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!open) return
    let alive = true
    const timer = window.setTimeout(() => {
      setLoading(true)
      void api
        .mentionUsers(query)
        .then((res) => {
          if (!alive) return
          setResults(
            res.users.filter((user) => MENTIONABLE.test(user.name)).slice(0, 12),
          )
          setActive(0)
        })
        .catch(() => {
          if (alive) setResults([])
        })
        .finally(() => {
          if (alive) setLoading(false)
        })
    }, 160)
    return () => {
      alive = false
      window.clearTimeout(timer)
    }
  }, [open, query])

  const readToken = (el: HTMLInputElement | HTMLTextAreaElement) => {
    const caret = el.selectionStart ?? el.value.length
    const before = el.value.slice(0, caret)
    const match = TOKEN_RE.exec(before)
    if (!match) {
      setOpen(false)
      return
    }
    const name = match[2] ?? ''
    setTokenStart(caret - name.length - 1)
    setQuery(name)
    setOpen(true)
  }

  const choose = (user: MentionUser) => {
    const el = ref.current
    const caret = el?.selectionStart ?? value.length
    const before = value.slice(0, tokenStart)
    const after = value.slice(caret)
    const inserted = `@${user.name} `
    onChange(before + inserted + after)
    setOpen(false)
    requestAnimationFrame(() => {
      const node = ref.current
      if (!node) return
      const pos = tokenStart + inserted.length
      node.focus()
      node.setSelectionRange(pos, pos)
    })
  }

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (open) {
      if (event.key === 'ArrowDown') {
        event.preventDefault()
        setActive((prev) => (results.length ? (prev + 1) % results.length : 0))
        return
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault()
        setActive((prev) =>
          results.length ? (prev - 1 + results.length) % results.length : 0,
        )
        return
      }
      if (event.key === 'Enter') {
        event.preventDefault()
        if (results[active]) choose(results[active])
        return
      }
      if (event.key === 'Escape') {
        event.preventDefault()
        setOpen(false)
        return
      }
    }
    if (singleLine && event.key === 'Enter') {
      event.preventDefault()
      onEnter?.()
    }
  }

  const shared = {
    id,
    value,
    placeholder,
    className,
    maxLength,
    disabled,
    style,
    'aria-label': ariaLabel,
    onKeyDown,
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      onChange(event.target.value)
      readToken(event.currentTarget)
    },
    onSelect: (event: React.SyntheticEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      readToken(event.currentTarget),
  }

  return (
    <div className="mention-field">
      {singleLine ? (
        <input ref={ref as React.RefObject<HTMLInputElement>} {...shared} />
      ) : (
        <textarea ref={ref as React.RefObject<HTMLTextAreaElement>} rows={rows} {...shared} />
      )}

      {open
        ? createPortal(
            <div className="mention-panel" role="listbox" aria-label="选择要 @ 的成员">
          <div className="mention-panel__head">
            <span>选择要 @ 的成员</span>
            <button
              type="button"
              className="mention-panel__close"
              aria-label="关闭成员选择器"
              onClick={() => setOpen(false)}
            >
              <Icon name="close" size={16} />
            </button>
          </div>
          <div className="mention-panel__list">
            {loading ? (
              <p className="mention-panel__empty">正在搜索…</p>
            ) : results.length === 0 ? (
              <p className="mention-panel__empty">没有找到可 @ 的成员</p>
            ) : (
              results.map((user, index) => (
                <button
                  key={user.uid}
                  type="button"
                  role="option"
                  aria-selected={active === index}
                  className={`mention-person${active === index ? ' mention-person--active' : ''}`}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => choose(user)}
                >
                  <Avatar name={user.name} src={user.avatar} size={32} />
                  <span className="grow mention-person__name">
                    {user.name}
                    <span className="t-tag faint"> {user.uid}</span>
                  </span>
                  <span className="t-tag faint">{user.label}</span>
                </button>
              ))
            )}
          </div>
        </div>,
            document.body,
          )
        : null}
    </div>
  )
}
