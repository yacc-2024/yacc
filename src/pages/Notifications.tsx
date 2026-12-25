import { useCallback, useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useApp } from '../state/AppContext'
import { NavBar, EmptyState, Sheet } from '../components/ui'
import { Icon, type IconName } from '../components/Icon'
import { api, type MeMessage, type MessageAnswer } from '../lib/api'
import { formatDateTime } from '../lib/format'
import { usePolling } from '../hooks/usePolling'
import { Spinner, usePageRefresh } from '../components/PullToRefresh'

interface Notice {
  id: string
  type: string
  commentId: string | null
  targetType: string | null
  targetId: string | null
  actorName: string
  body: string
  category?: string
  createdAt: string
  read: boolean
}

type Tab = 'all' | 'social' | 'system'

const TAB_LABEL: Record<Tab, string> = {
  all: '全部',
  social: '社交',
  system: '系统',
}

function noticeIcon(type: string): IconName {
  if (type === 'follow') return 'users'
  if (type === 'like') return 'heart'
  if (type === 'title' || type === 'reward') return 'coin'
  if (type === 'penalty' || type === 'warning') return 'info'
  if (type === 'mention') return 'at'
  if (type === 'pet_battle') return 'heart'
  return 'message'
}

export function Notifications() {
  const navigate = useNavigate()
  const { mode, account, toast } = useApp()
  const [params, setParams] = useSearchParams()
  const tabParam = params.get('tab')
  const tab: Tab = tabParam === 'social' || tabParam === 'system' ? tabParam : 'all'

  const [notices, setNotices] = useState<Notice[]>([])
  const [messages, setMessages] = useState<MeMessage[]>([])
  const [loading, setLoading] = useState(true)
  const [selected, setSelected] = useState<MeMessage | null>(null)
  const [values, setValues] = useState<Record<string, string>>({})
  const [editing, setEditing] = useState(false)
  const [saving, setSaving] = useState(false)

  const refresh = useCallback(async () => {
    if (mode !== 'online' || !account) {
      setLoading(false)
      return
    }
    try {
      // 消息中心要实时：不能先拿本地旧缓存，尤其是系统消息。
      // 两类消息分开请求，一边接口出问题时不至于把另一边也一起吞掉。
      const [n, m] = await Promise.allSettled([
        api.notificationsUncached(),
        api.meMessages(true),
      ])
      if (n.status === 'fulfilled') setNotices(n.value.notifications ?? [])
      if (m.status === 'fulfilled') setMessages(m.value.messages ?? [])
      if (n.status === 'rejected' && m.status === 'rejected') {
        // 两边都失败时保留旧内容，不覆盖成空
      }
    } finally {
      setLoading(false)
    }
  }, [mode, account])

  useEffect(() => {
    void refresh()
  }, [refresh])

  usePolling(() => refresh(), 20_000, mode === 'online' && !!account)
  usePageRefresh(refresh)

  const setTab = (next: Tab) => {
    const search = new URLSearchParams(params)
    if (next === 'all') search.delete('tab')
    else search.set('tab', next)
    setParams(search, { replace: true })
  }

  const openMessage = (msg: MeMessage) => {
    setSelected(msg)
    setValues({})
    setEditing(false)
    if (!msg.read) {
      const next = { ...msg, read: true }
      setSelected(next)
      setMessages((prev) => prev.map((m) => (m.id === msg.id ? next : m)))
      void api.meReadMessage(msg.id).catch(() => {})
    }
  }

  const openNotice = async (notice: Notice) => {
    if (!notice.read) {
      setNotices((prev) => prev.map((n) => (n.id === notice.id ? { ...n, read: true } : n)))
      void api.readNotification(notice.id).catch(() => {})
    }
    if (notice.targetType && notice.targetId) {
      if (notice.targetType === 'post') navigate(`/forum/${notice.targetId}`)
      else if (notice.targetType === 'novel') navigate(`/shelf/${notice.targetId}`)
      else if (notice.targetType === 'user') navigate(`/u/${notice.targetId}`)
      else if (notice.targetType === 'comment') navigate('/forum')
      else if (notice.targetType === 'pet_battle') navigate(`/pets/battle/${notice.targetId}`)
      else navigate(`/watch/${notice.targetId}`)
    }
  }

  const startEdit = () => {
    if (!selected?.response) return
    const next: Record<string, string> = {}
    for (const answer of selected.response.answers) next[answer.key] = answer.value
    setValues(next)
    setEditing(true)
  }

  const submit = async () => {
    if (!selected) return
    for (const field of selected.fields) {
      if (field.required && !values[field.key]?.trim()) {
        toast(`请填写「${field.label}」`, 'error')
        return
      }
    }
    setSaving(true)
    try {
      const res = await api.meSubmitMessage(selected.id, values)
      const response = {
        ...res.response,
        canEdit: true,
      }
      const next = { ...selected, response }
      setSelected(next)
      setMessages((prev) => prev.map((m) => (m.id === next.id ? next : m)))
      setEditing(false)
      toast('已回复，管理员可以查看')
    } catch (err) {
      toast(err instanceof Error ? err.message : '提交失败', 'error')
    } finally {
      setSaving(false)
    }
  }

  const systemUnread = messages.filter((m) => !m.read).length
  const socialUnread = notices.filter((n) => !n.read && n.category !== 'system').length
  const systemNoticeUnread = notices.filter((n) => !n.read && n.category === 'system').length

  const entries: Array<
    | { kind: 'notice'; at: string; notice: Notice }
    | { kind: 'message'; at: string; message: MeMessage }
  > = [
    ...notices.map((notice) => ({
      kind: 'notice' as const,
      at: notice.createdAt,
      notice,
    })),
    ...messages.map((message) => ({
      kind: 'message' as const,
      at: message.sentAt ?? '',
      message,
    })),
  ]
    .filter((entry) => {
      if (tab === 'all') return true
      if (entry.kind === 'message') return tab === 'system'
      return tab === 'system'
        ? entry.notice.category === 'system'
        : entry.notice.category !== 'system'
    })
    .sort((a, b) => (a.at < b.at ? 1 : -1))

  const counts: Record<Tab, number> = {
    all: socialUnread + systemUnread + systemNoticeUnread,
    social: socialUnread,
    system: systemUnread + systemNoticeUnread,
  }

  const selectedAnswers: MessageAnswer[] = selected?.response?.answers ?? []

  return (
    <>
      <NavBar title="消息" back />
      <div className="page__body" style={{ paddingBottom: 0 }}>
        <div className="seg" style={{ marginTop: 8 }}>
          {(['all', 'social', 'system'] as Tab[]).map((value) => (
            <button
              key={value}
              type="button"
              className="seg__item"
              aria-selected={tab === value}
              onClick={() => setTab(value)}
            >
              {TAB_LABEL[value]}
              {counts[value] > 0 ? <span className="msg-tab-dot" aria-label={`${counts[value]} 条未读`} /> : null}
            </button>
          ))}
        </div>
      </div>

      <div className="page__body">
        {loading ? (
          <Spinner label="正在加载消息" />
        ) : entries.length === 0 ? (
          <EmptyState
            icon="bell"
            title="还没有消息"
            desc={
              tab === 'system'
                ? '奖励与系统通知会出现在这里。'
                : '有人关注、点赞或回复你时，会出现在这里。'
            }
          />
        ) : (
          <div className="msg-list">
            {entries.map((entry) =>
              entry.kind === 'message' ? (
                <button
                  key={`m-${entry.message.id}`}
                  type="button"
                  className={`msg-row${entry.message.read ? '' : ' msg-row--unread'}`}
                  onClick={() => openMessage(entry.message)}
                >
                  <span className="msg-row__icon">
                    <Icon name="bell" size={17} />
                  </span>
                  <span className="grow">
                    <span className="msg-row__head">
                      <span className="msg-row__title clamp-1">{entry.message.title}</span>
                      {!entry.message.read ? <span className="msg-unread">未读</span> : null}
                    </span>
                    <span className="msg-row__body clamp-2">{entry.message.body}</span>
                    <span className="msg-row__meta">
                      {formatDateTime(entry.message.sentAt ?? '')}
                      {entry.message.response
                        ? ' · 已回复'
                        : entry.message.fields.length > 0
                          ? ' · 待填写'
                          : ''}
                    </span>
                  </span>
                  <Icon name="chevron-right" size={16} />
                </button>
              ) : (
                <button
                  key={`n-${entry.notice.id}`}
                  type="button"
                  className={`msg-row${entry.notice.read ? '' : ' msg-row--unread'}`}
                  onClick={() => void openNotice(entry.notice)}
                >
                  <span className="msg-row__icon">
                    <Icon name={noticeIcon(entry.notice.type)} size={17} />
                  </span>
                  <span className="grow">
                    <span className="msg-row__head">
                      <span className="msg-row__title clamp-1">
                        {entry.notice.actorName}
                        {entry.notice.type === 'follow'
                          ? ' 关注了你'
                          : entry.notice.type === 'like'
                            ? ' 赞了你'
                            : entry.notice.type === 'title'
                              ? ' 给了你新称号'
                              : entry.notice.type === 'penalty'
                                ? ' 发来一条处罚通知'
                                : entry.notice.type === 'mention'
                                  ? ' 在内容里 @ 了你'
                                  : entry.notice.type === 'pet_battle'
                                    ? ' 的灵宠挑战了你'
                                    : entry.notice.category === 'system'
                                  ? ' 发来一条系统通知'
                                  : ' 回复了你'}
                      </span>
                      {!entry.notice.read ? <span className="msg-unread">未读</span> : null}
                    </span>
                    {entry.notice.body ? (
                      <span className="msg-row__body clamp-2">{entry.notice.body}</span>
                    ) : null}
                    <span className="msg-row__meta">{formatDateTime(entry.notice.createdAt)}</span>
                  </span>
                  <Icon name="chevron-right" size={16} />
                </button>
              ),
            )}
          </div>
        )}
      </div>

      <Sheet
        open={!!selected}
        title={selected?.title}
        onClose={() => {
          setSelected(null)
          setEditing(false)
        }}
        footer={
          selected ? (
            <>
              <button
                type="button"
                className="btn btn--ghost"
                onClick={() => {
                  setSelected(null)
                  setEditing(false)
                }}
              >
                关闭
              </button>
              {selected.fields.length > 0 && !selected.response ? (
                <button
                  type="button"
                  className="btn btn--primary"
                  disabled={saving}
                  onClick={() => void submit()}
                >
                  {saving ? '提交中…' : '提交回复'}
                </button>
              ) : null}
              {selected.response && editing ? (
                <button
                  type="button"
                  className="btn btn--primary"
                  disabled={saving}
                  onClick={() => void submit()}
                >
                  {saving ? '保存中…' : '保存修改'}
                </button>
              ) : null}
              {selected.response && !editing && selected.response.canEdit ? (
                <button type="button" className="btn btn--ghost" onClick={startEdit}>
                  修改回复
                </button>
              ) : null}
            </>
          ) : null
        }
      >
        {selected ? (
          <div className="msg-detail">
            <p className="msg-detail__meta">
              {formatDateTime(selected.sentAt ?? '')}
              {selected.signature ? ` · ${selected.signature}` : ''}
            </p>
            <p className="msg-detail__body">{selected.body}</p>

            {selected.response && !editing ? (
              <div className="msg-archive">
                <p className="msg-archive__head">
                  <Icon name="check" size={14} /> 已回复
                  <span className="t-tag faint">
                    {formatDateTime(selected.response.updatedAt)}
                  </span>
                </p>
                {selectedAnswers.map((answer) => (
                  <div key={answer.key} className="msg-answer">
                    <span className="msg-answer__label">{answer.label}</span>
                    <p className="msg-answer__value">{answer.value || '—'}</p>
                  </div>
                ))}
                {!selected.response.canEdit ? (
                  <p className="t-tag faint" style={{ marginTop: 8 }}>
                    已超过 7 天，回复内容已封存。
                  </p>
                ) : null}
              </div>
            ) : null}

            {selected.fields.length > 0 && (!selected.response || editing) ? (
              <div className="msg-reply">
                {selected.fields.map((field) => (
                  <div key={field.key} className="field">
                    <label className="field__label" htmlFor={`msg-${field.key}`}>
                      {field.label}
                      {field.required ? ' *' : ''}
                    </label>
                    <input
                      id={`msg-${field.key}`}
                      className="input"
                      value={values[field.key] ?? ''}
                      placeholder={field.placeholder ?? ''}
                      onChange={(e) =>
                        setValues((prev) => ({ ...prev, [field.key]: e.target.value }))
                      }
                    />
                  </div>
                ))}
              </div>
            ) : null}

            {selected.fields.length === 0 && !selected.response ? (
              <p className="t-caption faint">这是一条通知，看完就可以了。</p>
            ) : null}
          </div>
        ) : null}
      </Sheet>
    </>
  )
}
