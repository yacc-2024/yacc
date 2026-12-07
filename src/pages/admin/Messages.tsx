import { useEffect, useState } from 'react'
import { useApp } from '../../state/AppContext'
import { api } from '../../lib/api'
import { NavBar } from '../../components/ui'

interface Row {
  id: string
  title: string
  status: string
  target_type: string
  total: number
  read_count: number
  submitted: number
  created_at: string
}

export function MessagesAdmin() {
  const { toast } = useApp()
  const [rows, setRows] = useState<Row[]>([])
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [fields, setFields] = useState<{ key: string; label: string; placeholder: string; required: boolean }[]>([])
  const [style, setStyle] = useState('normal')
  const [signature, setSignature] = useState('')
  const [targetType, setTargetType] = useState('all')
  const [users, setUsers] = useState<{ id: string; name: string }[]>([])
  const [picked, setPicked] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [responses, setResponses] = useState<{ message_id: string; user_id: string; name: string; data: string; updated_at: string }[]>([])

  const load = async () => {
    try {
      const res = await api.adminMessages()
      setRows(res.messages as Row[])
    } catch {
      toast('加载失败', 'error')
    }
  }
  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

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
        fields: clean.map((f) => ({ key: f.key, label: f.label, type: 'text', placeholder: f.placeholder, required: f.required })),
        style,
        signature: signature.trim() || null,
        targetType,
        targetIds: targetType === 'users' ? picked : [],
      })
      if (send) await api.adminSendMessage(res.id)
      toast(send ? '已发送' : '已保存草稿')
      setTitle(''); setBody(''); setFields([]); setSignature(''); setPicked([])
      await load()
    } catch {
      toast('操作失败', 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="page">
      <NavBar title="系统消息" back />
      <div className="page__body stack">
        <div className="card" style={{ padding: 16 }}>
          <p className="field__label">新建消息</p>
          <input className="input" placeholder="消息名，如：邀请加入剧组" value={title}
            onChange={(e) => setTitle(e.target.value)} style={{ marginTop: 8 }} />
          <textarea className="input" placeholder="消息内容" rows={4} value={body}
            onChange={(e) => setBody(e.target.value)} style={{ marginTop: 8 }} />
          <label className="field__label" style={{ display: 'block', marginTop: 12 }}>消息样式</label>
          <select className="input" value={style} onChange={(e) => setStyle(e.target.value)}>
            <option value="normal">普通消息（标题常规）</option>
            <option value="notice">通知（标题居中）</option>
            <option value="good">喜报（大标题居中）</option>
            <option value="invite">邀请（标题居中 + 强调框）</option>
          </select>

          <div className="between" style={{ marginTop: 12 }}>
            <span className="field__label" style={{ margin: 0 }}>用户填写项</span>
            <button
              type="button"
              className="linklike"
              onClick={() =>
                setFields((prev) => [
                  ...prev,
                  { key: `f${prev.length + 1}_${Date.now().toString(36)}`, label: '', placeholder: '', required: false },
                ])
              }
            >
              + 添加一项
            </button>
          </div>
          {fields.map((f, i) => (
            <div key={f.key} className="card" style={{ padding: 12, marginTop: 8 }}>
              <input
                className="input"
                placeholder="字段名，如：你的班级"
                value={f.label}
                onChange={(e) =>
                  setFields((prev) => prev.map((x, k) => (k === i ? { ...x, label: e.target.value } : x)))
                }
              />
              <input
                className="input"
                placeholder="提示词（留空则不显示）"
                value={f.placeholder}
                onChange={(e) =>
                  setFields((prev) => prev.map((x, k) => (k === i ? { ...x, placeholder: e.target.value } : x)))
                }
                style={{ marginTop: 8 }}
              />
              <div className="between" style={{ marginTop: 8 }}>
                <label className="t-caption">
                  <input
                    type="checkbox"
                    checked={f.required}
                    onChange={(e) =>
                      setFields((prev) => prev.map((x, k) => (k === i ? { ...x, required: e.target.checked } : x)))
                    }
                  />{' '}
                  必填
                </label>
                <button
                  type="button"
                  className="linklike"
                  onClick={() => setFields((prev) => prev.filter((_, k) => k !== i))}
                >
                  删除
                </button>
              </div>
            </div>
          ))}

          <label className="field__label" style={{ display: 'block', marginTop: 12 }}>落款（留空不显示）</label>
          <input className="input" placeholder="如：YACC 创作组" value={signature} onChange={(e) => setSignature(e.target.value)} />

          <label className="field__label" style={{ display: 'block', marginTop: 12 }}>发送对象</label>
          <select
            className="input"
            value={targetType}
            onChange={async (e) => {
              setTargetType(e.target.value)
              if (e.target.value === 'users' && users.length === 0) {
                const res = await api.admin.users()
                setUsers(res.users.map((u) => ({ id: u.id, name: u.name })))
              }
            }}
          >
            <option value="all">全体成员</option>
            <option value="school">学校认证</option>
            <option value="crew">剧组认证</option>
            <option value="users">自选成员（可多选）</option>
          </select>
          {targetType === 'users' ? (
            <div style={{ maxHeight: 200, overflowY: 'auto', marginTop: 8 }}>
              {users.map((u) => (
                <label key={u.id} className="between" style={{ padding: '4px 0' }}>
                  <span className="t-caption">{u.name}</span>
                  <input
                    type="checkbox"
                    checked={picked.includes(u.id)}
                    onChange={(e) =>
                      setPicked((prev) => (e.target.checked ? [...prev, u.id] : prev.filter((x) => x !== u.id)))
                    }
                  />
                </label>
              ))}
            </div>
          ) : null}

          <div className="row gap-2" style={{ marginTop: 12 }}>
            <button className="btn btn--primary" disabled={busy} onClick={() => void create(true)}>发送</button>
            <button className="btn btn--ghost" disabled={busy} onClick={() => void create(false)}>存草稿</button>
          </div>
        </div>

        <div className="card" style={{ padding: 16 }}>
          <div className="between">
            <span className="field__label" style={{ margin: 0 }}>回执</span>
            <button
              type="button"
              className="linklike"
              onClick={async () => {
                const res = await api.adminMessageResponses()
                setResponses(res.responses as typeof responses)
              }}
            >
              刷新
            </button>
          </div>
          {responses.length === 0 ? (
            <p className="t-caption faint" style={{ marginTop: 6 }}>点「刷新」查看用户提交的内容。</p>
          ) : (
            responses.map((r, i) => (
              <div key={`${r.message_id}-${r.user_id}-${i}`} style={{ marginTop: 10 }}>
                <p className="t-caption">
                  {r.name || r.user_id} · {r.updated_at.slice(0, 16).replace('T', ' ')}
                </p>
                <p className="t-body" style={{ whiteSpace: 'pre-wrap' }}>{r.data}</p>
              </div>
            ))
          )}
        </div>

        <p className="field__label">已发送的消息</p>
        {rows.length === 0 ? <p className="t-caption faint">还没有消息。</p> : null}
        {rows.map((r) => (
          <div key={r.id} className="card" style={{ padding: 16 }}>
            <div className="between">
              <span className="t-body" style={{ fontWeight: 600 }}>{r.title}</span>
              <span className="t-caption faint">{r.status === 'sent' ? '已发送' : r.status === 'withdrawn' ? '已撤回' : '草稿'}</span>
            </div>
            <p className="t-caption faint" style={{ marginTop: 4 }}>
              收件 {r.total} · 已读 {r.read_count} · 已填 {r.submitted}
            </p>
            {r.status === 'sent' ? (
              <button className="btn btn--ghost" style={{ marginTop: 8 }}
                onClick={async () => {
                  await api.adminWithdrawMessage(r.id)
                  toast('已撤回')
                  await load()
                }}>
                撤回
              </button>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  )
}
