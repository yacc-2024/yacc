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
  const [fieldLabel, setFieldLabel] = useState('')
  const [required, setRequired] = useState(true)
  const [targetType, setTargetType] = useState('all')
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
      const fields = fieldLabel.trim()
        ? [{ key: 'f1', label: fieldLabel.trim(), type: 'text', required }]
        : []
      const res = await api.adminCreateMessage({ title, body, fields, targetType })
      if (send) await api.adminSendMessage(res.id)
      toast(send ? '已发送' : '已保存草稿')
      setTitle(''); setBody(''); setFieldLabel('')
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
          <input className="input" placeholder="需要用户填写的字段（留空则不需要）" value={fieldLabel}
            onChange={(e) => setFieldLabel(e.target.value)} style={{ marginTop: 8 }} />
          <label className="between" style={{ marginTop: 8 }}>
            <span className="t-caption">该字段必填</span>
            <input type="checkbox" checked={required} onChange={(e) => setRequired(e.target.checked)} />
          </label>
          <label className="field__label" style={{ display: 'block', marginTop: 12 }}>发送对象</label>
          <select className="input" value={targetType} onChange={(e) => setTargetType(e.target.value)}>
            <option value="all">全体成员</option>
            <option value="school">学校认证</option>
            <option value="crew">剧组认证</option>
          </select>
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
