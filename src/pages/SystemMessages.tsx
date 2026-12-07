import { useEffect, useMemo, useState } from 'react'
import { useApp } from '../state/AppContext'
import { api } from '../lib/api'
import { NavBar, EmptyState } from '../components/ui'

interface Field {
  key: string
  label: string
  type: string
  placeholder?: string
  required?: boolean
}
interface Msg {
  id: string
  title: string
  style?: string
  signature?: string | null
  body: string
  fields: string
  sent_at: string
  read_at: string | null
  submitted_at: string | null
}

export function SystemMessages() {
  const { toast } = useApp()
  const [list, setList] = useState<Msg[]>([])
  const [openId, setOpenId] = useState<string | null>(null)
  const [values, setValues] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)

  const load = async () => {
    try {
      const res = await api.meMessages()
      setList(res.messages as Msg[])
    } catch {
      toast('加载失败', 'error')
    }
  }
  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const open = list.find((m) => m.id === openId) ?? null
  const fields = useMemo<Field[]>(() => {
    if (!open) return []
    try {
      return JSON.parse(open.fields || '[]') as Field[]
    } catch {
      return []
    }
  }, [open])

  const submit = async () => {
    if (!open) return
    for (const f of fields) {
      if (f.required && !values[f.key]?.trim()) {
        toast(`请填写「${f.label}」`, 'error')
        return
      }
    }
    setSaving(true)
    try {
      await api.meSubmitMessage(open.id, values)
      toast('已提交')
      setValues({})
      setOpenId(null)
      await load()
    } catch (err) {
      const message = err instanceof Error ? err.message : '提交失败'
      toast(message, 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="page">
      <NavBar title="系统消息" back />
      <div className="page__body stack">
        {list.length === 0 ? <EmptyState title="没有系统消息" desc="管理员发布后会出现在这里。" /> : null}
        {list.map((m) => (
          <div key={m.id} className="card" style={{ padding: 16 }}>
            <div className="between">
              <span
                className="t-body"
                style={{
                  fontWeight: 700,
                  flex: 1,
                  textAlign: m.style === 'normal' ? 'left' : 'center',
                  fontSize: m.style === 'good' ? 20 : m.style === 'notice' ? 17 : 15,
                  letterSpacing: m.style === 'good' ? 2 : 0,
                }}
              >
                {m.style === 'good' ? '🎉 ' : ''}{m.title}
              </span>
              {!m.read_at ? <span className="chip" style={{ pointerEvents: 'none' }}>未读</span> : null}
            </div>
            <p className="t-caption faint" style={{ marginTop: 4 }}>{m.sent_at?.slice(0, 10)}</p>
            <p className="t-body" style={{ marginTop: 8, whiteSpace: 'pre-wrap' }}>{m.body}</p>
            {m.signature ? (
              <p className="t-caption faint" style={{ marginTop: 10, textAlign: 'right' }}>
                {m.signature} · {(m.sent_at ?? '').slice(0, 10)}
              </p>
            ) : null}

            {openId === m.id ? (
              <div style={{ marginTop: 12 }}>
                {fields.map((f) => (
                  <div key={f.key} style={{ marginTop: 8 }}>
                    <p className="field__label">
                      {f.label}
                      {f.required ? ' *' : ''}
                    </p>
                    <input
                      className="input"
                      placeholder={f.placeholder || ''}
                      value={values[f.key] ?? ''}
                      onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
                    />
                  </div>
                ))}
                <div className="row gap-2" style={{ marginTop: 12 }}>
                  <button className="btn btn--primary" disabled={saving} onClick={() => void submit()}>
                    {m.submitted_at ? '修改提交' : '提交'}
                  </button>
                  <button className="btn btn--ghost" onClick={() => setOpenId(null)}>收起</button>
                </div>
                {m.submitted_at ? (
                  <p className="field__hint">已提交于 {m.submitted_at.slice(0, 16).replace('T', ' ')}，7 天内可修改。</p>
                ) : null}
              </div>
            ) : (
              <button
                className="btn btn--ghost"
                style={{ marginTop: 12 }}
                onClick={async () => {
                  setOpenId(m.id)
                  setValues({})
                  if (!m.read_at) {
                    await api.meReadMessage(m.id)
                    await load()
                  }
                }}
              >
                {m.submitted_at ? '查看/修改' : fields.length ? '填写' : '查看'}
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}
