import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { NavBar } from '../components/ui'
import { api } from '../lib/api'

export function ForgotPassword() {
  const navigate = useNavigate()
  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const [newPwd, setNewPwd] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)

  const submit = async () => {
    setError(null)
    if (!name.trim()) {
      setError('请填写昵称')
      return
    }
    if (!code.trim()) {
      setError('请填写恢复码')
      return
    }
    if (newPwd.length < 6) {
      setError('新密码至少 6 位')
      return
    }
    if (newPwd !== confirm) {
      setError('两次新密码不一样')
      return
    }
    setBusy(true)
    try {
      await api.recoverAccount(name.trim(), code, newPwd)
      setDone(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : '找回失败')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <NavBar title="找回密码" back />
      <div className="page__body">
        {done ? (
          <div className="card" style={{ marginTop: 12, textAlign: 'center', padding: '28px 20px' }}>
            <p className="t-title3">密码已重置</p>
            <p className="t-caption faint" style={{ marginTop: 8, lineHeight: 1.7 }}>
              你的恢复码已使用一次。所有旧设备已退出登录，请用新密码重新登录。
            </p>
            <button
              type="button"
              className="btn btn--primary btn--block"
              style={{ marginTop: 20 }}
              onClick={() =>
                navigate(`/login?name=${encodeURIComponent(name.trim())}`, { replace: true })
              }
            >
              去登录
            </button>
          </div>
        ) : (
          <>
            <p className="t-caption faint" style={{ marginTop: 10, lineHeight: 1.75 }}>
              输入账号昵称和一组未使用的恢复码，即可设置新密码。
              如果你还在某台设备上登录着，也可以直接去
              <Link to="/me/settings/password">账号设置</Link>
              用当前设备重置。
            </p>

            <div className="field" style={{ marginTop: 16 }}>
              <label className="field__label" htmlFor="recover-name">
                账号昵称
              </label>
              <input
                id="recover-name"
                className="input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                autoComplete="username"
              />
            </div>

            <div className="field">
              <label className="field__label" htmlFor="recover-code">
                恢复码
              </label>
              <input
                id="recover-code"
                className="input t-num"
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="YACC-XXXX-XXXX"
                autoComplete="one-time-code"
                spellCheck={false}
              />
            </div>

            <div className="field">
              <label className="field__label" htmlFor="recover-new">
                新密码
              </label>
              <input
                id="recover-new"
                className="input"
                type="password"
                value={newPwd}
                onChange={(e) => setNewPwd(e.target.value)}
                autoComplete="new-password"
                placeholder="至少 6 位"
              />
            </div>

            <div className="field">
              <label className="field__label" htmlFor="recover-confirm">
                再输一次新密码
              </label>
              <input
                id="recover-confirm"
                className="input"
                type="password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                autoComplete="new-password"
              />
            </div>

            {error ? <p className="error-line">{error}</p> : null}

            <button
              type="button"
              className="btn btn--primary btn--block"
              style={{ marginTop: 22 }}
              disabled={busy}
              onClick={() => void submit()}
            >
              {busy ? '验证中…' : '重置密码'}
            </button>
            <p className="t-tag faint" style={{ textAlign: 'center', marginTop: 14 }}>
              恢复码在「我的 → 账号设置 → 恢复码」中生成，每组只能用一次。
            </p>
          </>
        )}
      </div>
    </>
  )
}
