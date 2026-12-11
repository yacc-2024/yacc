import { useCallback, useEffect, useRef, useState } from 'react'
import { useApp } from '../../state/AppContext'
import { api, type AdminMessageDetail, type AdminMessageRow } from '../../lib/api'
import { NavBar, Segmented, Sheet, useConfirm } from '../../components/ui'
import { Icon } from '../../components/Icon'
import { formatDateTime } from '../../lib/format'

type Tab = 'archive' | 'compose'

interface DraftField {
  key: string
  label: string
  placeholder: string
  required: boolean
}

function statusText(status: string): string {
  if (status === 'sent') return '已发送'
  if (status === 'withdrawn') return '已撤回'
  return '草稿'
}

export function MessagesAdmin() {
  const { toast } = useApp()
  const confirm = useConfirm()
  const [tab, setTab] = useState<Tab>('archive')
  const [rows, setRows] = useState<AdminMessageRow[]>([])
  const [loading, setLoading] = useState(true)
  const [detail, setDetail] = useState<AdminMessageDetail | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const detailSeq = useRef(0)

  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [fields, setFields] = useState<DraftField[]>([])
  const [style, setStyle] = useState('normal')
  const [signature, setSignature] = useState('')
  const [targetType, setTargetType] = useState('all')
  const [users, setUsers] = useState<{ id: string; name: string; uid?: string }[]>([])
  const [picked, setPicked] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [selected, setSelected] = useState<string[]>([])
  const [batchBusy, setBatchBusy] = useState(false)

  const load = useCallback(async () => {
    try {
      const res = await api.adminMessages()
      const next = res?.messages ?? []
      setRows(next)
      setSelected((prev) => prev.filter((id) => next.some((row) => row.id === id)))
    } catch (err) {
      toast(err instanceof Error ? err.message : '加载失败', 'error')
    } finally {
      setLoading(false)
    }
  }, [toast])

  useEffect(() => {
    void load()
  }, [load])

  const resetForm = () => {
    setTitle('')
    setBody('')
    setFields([])
    setSignature('')
    setPicked([])
    setStyle('normal')
    setTargetType('all')
  }

  const create = async (send: boolean) => {
    if (!title.trim() || !body.trim()) {
      toast('标题和内容不能为空', 'error')
      return
    }
    setBusy(true)
    try {
      const clean = fields.filter((f) => f.label.trim())
      const res = await api.adminCreateMessage({
        title,
        body,
        fields: clean.map((f) => ({
          key: f.key,
          label: f.label,
          type: 'text',
          placeholder: f.placeholder,
          required: f.required,
        })),
        style,
        signature: signature.trim() || null,
        targetType,
        targetIds: targetType === 'users' ? picked : [],
      })
      let sent = 0
      if (send) {
        const sentRes = await api.adminSendMessage(res.id)
        sent = sentRes.sent
      }
      toast(
        send
          ? `已发送给 ${sent} 人，成员会在「消息 · 系统」里看到`
          : '已保存草稿',
      )
      resetForm()
      await load()
      setTab('archive')
    } catch (err) {
      toast(err instanceof Error ? err.message : '操作失败', 'error')
    } finally {
      setBusy(false)
    }
  }

  const removeArchive = async () => {
    if (!detail) return
    const ok = await confirm({
      title: '删除这条消息档案？',
      message: '消息、收件记录和已封存回复会全部删除，无法恢复。',
      confirmText: '删除档案',
      danger: true,
    })
    if (!ok) return
    try {
      await api.adminDeleteMessage(detail.message.id)
      toast('档案已删除')
      closeDetail()
      await load()
    } catch (err) {
      toast(err instanceof Error ? err.message : '删除失败', 'error')
    }
  }

  const selectedRows = rows.filter((row) => selected.includes(row.id))
  const selectedStatuses = new Set(selectedRows.map((row) => row.status))

  const toggleAll = () => {
    setSelected((prev) => (prev.length === rows.length ? [] : rows.map((row) => row.id)))
  }

  const runBatch = async (action: 'send' | 'withdraw' | 'delete') => {
    if (selected.length === 0) {
      toast('先选择要操作的消息', 'error')
      return
    }
    const ids =
      action === 'send'
        ? selectedRows.filter((row) => row.status === 'draft').map((row) => row.id)
        : action === 'withdraw'
          ? selectedRows.filter((row) => row.status === 'sent').map((row) => row.id)
          : selectedRows.map((row) => row.id)
    if (ids.length === 0) {
      toast(action === 'send' ? '没有选中的草稿' : '没有可撤回的消息', 'error')
      return
    }
    if (action === 'delete') {
      if (!selectedRows.every((row) => row.status === 'withdrawn')) {
        toast('只能批量删除已撤回的消息', 'error')
        return
      }
      const ok = await confirm({
        title: `删除 ${selected.length} 条消息档案？`,
        message: '消息、收件记录和已封存回复会全部删除，无法恢复。',
        confirmText: '批量删除',
        danger: true,
      })
      if (!ok) return
    }
    if (action === 'withdraw') {
      const ok = await confirm({
        title: `撤回 ${selected.length} 条消息？`,
        message: '撤回后成员将看不到这些消息，档案仍会保留。',
        confirmText: '批量撤回',
      })
      if (!ok) return
    }
    setBatchBusy(true)
    try {
      const res = await api.adminBatchMessages(action, ids)
      toast(
        res.failed > 0
          ? `完成 ${res.done} 条，失败 ${res.failed} 条${res.errors[0] ? `：${res.errors[0]}` : ''}`
          : `已完成 ${res.done} 条`,
        res.failed > 0 ? 'error' : undefined,
      )
      setSelected([])
      await load()
    } catch (err) {
      toast(err instanceof Error ? err.message : '批量操作失败', 'error')
    } finally {
      setBatchBusy(false)
    }
  }

  const openDetail = async (id: string) => {
    const seq = ++detailSeq.current
    setDetailLoading(true)
    setDetail(null)
    try {
      const res = await api.adminMessage(id)
      if (seq !== detailSeq.current) return
      setDetail(res)
    } catch (err) {
      if (seq === detailSeq.current) {
        toast(err instanceof Error ? err.message : '档案打不开', 'error')
      }
    } finally {
      if (seq === detailSeq.current) setDetailLoading(false)
    }
  }

  const closeDetail = () => {
    detailSeq.current += 1
    setDetail(null)
    setDetailLoading(false)
  }

  const withdraw = async () => {
    if (!detail) return
    const ok = await confirm({
      title: '撤回这条消息？',
      message: '撤回后成员那边将看不到它，已封存的回复仍可在档案里查看。',
      confirmText: '撤回',
      danger: true,
    })
    if (!ok) return
    try {
      await api.adminWithdrawMessage(detail.message.id)
      toast('已撤回')
      await load()
      await openDetail(detail.message.id)
    } catch (err) {
      toast(err instanceof Error ? err.message : '撤回失败', 'error')
    }
  }

  return (
    <div className="page">
      <NavBar
        title="系统消息"
        back
        action={
          <button
            type="button"
            className="nav__action"
            aria-label="新建消息"
            onClick={() => setTab('compose')}
          >
            <Icon name="plus" size={22} />
          </button>
        }
      />
      <div className="page__body">
        <div style={{ marginTop: 8 }}>
          <Segmented<Tab>
            label="系统消息"
            value={tab}
            onChange={setTab}
            options={[
              { value: 'archive', label: '消息档案' },
              { value: 'compose', label: '写消息' },
            ]}
          />
        </div>

        {tab === 'compose' ? (
          <div className="card" style={{ padding: 16, marginTop: 16 }}>
            <p className="field__label">新建系统消息</p>
            <input
              className="input"
              placeholder="消息标题，如：邀请加入剧组"
              value={title}
              maxLength={60}
              onChange={(e) => setTitle(e.target.value)}
              style={{ marginTop: 8 }}
            />
            <textarea
              className="textarea"
              placeholder="写清楚这条消息要告诉大家什么"
              rows={5}
              value={body}
              maxLength={5000}
              onChange={(e) => setBody(e.target.value)}
              style={{ marginTop: 8 }}
            />

            <label className="field__label" style={{ display: 'block', marginTop: 14 }}>
              消息样式
            </label>
            <select className="input" value={style} onChange={(e) => setStyle(e.target.value)}>
              <option value="normal">普通消息</option>
              <option value="notice">通知（标题居中）</option>
              <option value="good">喜报（大标题居中）</option>
              <option value="invite">邀请（强调框）</option>
            </select>

            <div className="between" style={{ marginTop: 14 }}>
              <span className="field__label" style={{ margin: 0 }}>
                需要成员填写的内容
              </span>
              <button
                type="button"
                className="linklike"
                onClick={() =>
                  setFields((prev) => [
                    ...prev,
                    {
                      key: `f${prev.length + 1}_${Date.now().toString(36)}`,
                      label: '',
                      placeholder: '',
                      required: false,
                    },
                  ])
                }
              >
                ＋ 添加一项
              </button>
            </div>
            {fields.length === 0 ? (
              <p className="field__hint" style={{ marginTop: 4 }}>
                不添加就是纯通知，成员只需要查看。
              </p>
            ) : null}
            {fields.map((field, index) => (
              <div key={field.key} className="msg-field-edit">
                <input
                  className="input"
                  placeholder="字段名，如：你的班级"
                  value={field.label}
                  onChange={(e) =>
                    setFields((prev) =>
                      prev.map((x, k) => (k === index ? { ...x, label: e.target.value } : x)),
                    )
                  }
                />
                <input
                  className="input"
                  placeholder="提示词（可留空）"
                  value={field.placeholder}
                  onChange={(e) =>
                    setFields((prev) =>
                      prev.map((x, k) =>
                        k === index ? { ...x, placeholder: e.target.value } : x,
                      ),
                    )
                  }
                  style={{ marginTop: 8 }}
                />
                <div className="between" style={{ marginTop: 8 }}>
                  <label className="t-caption">
                    <input
                      type="checkbox"
                      checked={field.required}
                      onChange={(e) =>
                        setFields((prev) =>
                          prev.map((x, k) =>
                            k === index ? { ...x, required: e.target.checked } : x,
                          ),
                        )
                      }
                    />{' '}
                    必填
                  </label>
                  <button
                    type="button"
                    className="linklike linklike--danger"
                    onClick={() => setFields((prev) => prev.filter((_, k) => k !== index))}
                  >
                    删除
                  </button>
                </div>
              </div>
            ))}

            <label className="field__label" style={{ display: 'block', marginTop: 14 }}>
              落款（留空不显示）
            </label>
            <input
              className="input"
              placeholder="如：YACC 创作组"
              value={signature}
              maxLength={40}
              onChange={(e) => setSignature(e.target.value)}
            />

            <label className="field__label" style={{ display: 'block', marginTop: 14 }}>
              发送对象
            </label>
            <select
              className="input"
              value={targetType}
              onChange={async (e) => {
                setTargetType(e.target.value)
                if (e.target.value === 'users' && users.length === 0) {
                  try {
                    const res = await api.adminMessageRecipients()
                    setUsers(res.users)
                  } catch (err) {
                    toast(
                      `成员列表加载失败：${err instanceof Error ? err.message : '请稍后重试'}`,
                      'error',
                    )
                  }
                }
              }}
            >
              <option value="all">全体成员</option>
              <option value="school">学校认证</option>
              <option value="crew">剧组认证</option>
              <option value="users">自选成员（可多选）</option>
            </select>
            {targetType === 'users' ? (
              <div style={{ maxHeight: 220, overflowY: 'auto', marginTop: 8 }}>
                {users.map((u) => (
                  <label key={u.id} className="between" style={{ padding: '6px 0' }}>
                    <span className="t-caption">
                      {u.name}
                      {u.uid ? <span className="t-tag faint"> {u.uid}</span> : null}
                    </span>
                    <input
                      type="checkbox"
                      checked={picked.includes(u.id)}
                      onChange={(e) =>
                        setPicked((prev) =>
                          e.target.checked ? [...prev, u.id] : prev.filter((x) => x !== u.id),
                        )
                      }
                    />
                  </label>
                ))}
              </div>
            ) : null}

            <div className="row gap-2" style={{ marginTop: 16 }}>
              <button
                type="button"
                className="btn btn--primary grow"
                disabled={busy}
                onClick={() => void create(true)}
              >
                {busy ? '处理中…' : '发送'}
              </button>
              <button
                type="button"
                className="btn btn--ghost"
                disabled={busy}
                onClick={() => void create(false)}
              >
                存草稿
              </button>
            </div>
          </div>
        ) : loading ? (
          <p className="t-caption faint" style={{ marginTop: 20 }}>正在加载消息档案…</p>
        ) : rows.length === 0 ? (
          <div className="empty" style={{ marginTop: 20 }}>
            <span className="empty__art">
              <Icon name="bell" size={30} />
            </span>
            <p className="empty__title">还没有系统消息</p>
            <p className="empty__desc">写一条通知发给成员，发过的消息和回复都会收进档案。</p>
            <button
              type="button"
              className="btn btn--primary"
              style={{ marginTop: 12 }}
              onClick={() => setTab('compose')}
            >
              写第一条
            </button>
          </div>
        ) : (
          <>
            <div className="msg-batch-bar">
              <label className="msg-batch-check">
                <input
                  type="checkbox"
                  checked={rows.length > 0 && selected.length === rows.length}
                  onChange={toggleAll}
                />
                全选
              </label>
              <span className="t-tag faint">已选 {selected.length} 条</span>
              <span className="grow" />
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                disabled={batchBusy || selectedStatuses.size === 0 || !selectedStatuses.has('draft')}
                onClick={() => void runBatch('send')}
              >
                发送草稿
              </button>
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                disabled={batchBusy || !selectedStatuses.has('sent')}
                onClick={() => void runBatch('withdraw')}
              >
                撤回
              </button>
              <button
                type="button"
                className="btn btn--danger btn--sm"
                disabled={
                  batchBusy ||
                  selected.length === 0 ||
                  !selectedRows.every((row) => row.status === 'withdrawn')
                }
                onClick={() => void runBatch('delete')}
              >
                删除档案
              </button>
            </div>

            <div className="msg-admin-list">
              {rows.map((row) => (
                <div key={row.id} className="msg-admin-row">
                  <input
                    type="checkbox"
                    className="msg-admin-check"
                    aria-label={`选择 ${row.title}`}
                    checked={selected.includes(row.id)}
                    onChange={(e) =>
                      setSelected((prev) =>
                        e.target.checked
                          ? [...prev, row.id]
                          : prev.filter((id) => id !== row.id),
                      )
                    }
                  />
                  <button
                    type="button"
                    className="msg-admin-row__main"
                    onClick={() => void openDetail(row.id)}
                  >
                    <span className="msg-row__icon">
                      <Icon name="bell" size={17} />
                    </span>
                    <span className="grow">
                      <span className="msg-row__head">
                        <span className="msg-row__title clamp-1">{row.title}</span>
                        <span className={`msg-status msg-status--${row.status}`}>
                          {statusText(row.status)}
                        </span>
                      </span>
                      <span className="msg-row__meta">
                        收件 {row.total} · 已读 {row.readCount} · 已回复 {row.submitted} ·{' '}
                        {formatDateTime(row.sentAt ?? row.createdAt)}
                      </span>
                    </span>
                    <Icon name="chevron-right" size={16} />
                  </button>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      <Sheet
        open={detailLoading || !!detail}
        title={detail?.message.title ?? '消息档案'}
        onClose={closeDetail}
        footer={
          detail ? (
            <>
              <button type="button" className="btn btn--ghost" onClick={closeDetail}>
                关闭
              </button>
              {detail.message.status === 'sent' ? (
                <button type="button" className="btn btn--danger" onClick={() => void withdraw()}>
                  撤回
                </button>
              ) : null}
              {detail.message.status === 'withdrawn' ? (
                <button
                  type="button"
                  className="btn btn--danger"
                  onClick={() => void removeArchive()}
                >
                  删除档案
                </button>
              ) : null}
            </>
          ) : null
        }
      >
        {detailLoading ? (
          <p className="t-caption faint">正在调取档案…</p>
        ) : detail ? (
          <div className="msg-detail">
            <p className="msg-detail__meta">
              {statusText(detail.message.status)} ·{' '}
              {formatDateTime(detail.message.sentAt ?? detail.message.createdAt)}
              {detail.message.signature ? ` · ${detail.message.signature}` : ''}
            </p>

            <div className="msg-original">
              <p className="msg-original__title">{detail.message.title}</p>
              <p className="msg-detail__body">{detail.message.body}</p>
              <p className="msg-detail__meta" style={{ marginTop: 10 }}>
                收件 {detail.message.total} · 已读 {detail.message.readCount} · 已回复{' '}
                {detail.message.submitted}
              </p>
            </div>

            <p className="msg-archive__head" style={{ marginTop: 18 }}>
              已封存回复 · {detail.archives.length}
            </p>
            {detail.archives.length === 0 ? (
              <p className="t-caption faint" style={{ marginTop: 6 }}>
                还没有成员回复。需要填写的内容提交后，会连同当时的消息一起封存在这里。
              </p>
            ) : (
              detail.archives.map((archive) => (
                <div key={archive.userId} className="msg-archive-card">
                  <div className="between">
                    <span className="msg-archive-card__who">
                      {archive.name}
                      <span className="t-tag faint"> {archive.uid}</span>
                    </span>
                    <span className="t-tag faint">
                      封存于 {formatDateTime(archive.updatedAt)}
                    </span>
                  </div>
                  {archive.answers.length === 0 ? (
                    <p className="t-caption faint" style={{ marginTop: 6 }}>
                      这条消息没有需要填写的内容。
                    </p>
                  ) : (
                    archive.answers.map((answer) => (
                      <div key={answer.key} className="msg-answer">
                        <span className="msg-answer__label">{answer.label}</span>
                        <p className="msg-answer__value">{answer.value || '—'}</p>
                      </div>
                    ))
                  )}
                </div>
              ))
            )}

            <details className="msg-recipients">
              <summary>接收名单 · {detail.recipients.length}</summary>
              {detail.recipients.map((person) => (
                <div key={person.userId} className="msg-recipient">
                  <span className="grow">
                    {person.name}
                    <span className="t-tag faint"> {person.uid}</span>
                  </span>
                  <span className="t-tag faint">
                    {person.submittedAt
                      ? '已回复'
                      : person.readAt
                        ? '已读'
                        : '未读'}
                  </span>
                </div>
              ))}
            </details>
          </div>
        ) : null}
      </Sheet>
    </div>
  )
}
