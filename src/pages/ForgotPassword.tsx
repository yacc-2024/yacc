import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { NavBar, Segmented } from '../components/ui'
import { api } from '../lib/api'

type Method = 'code' | 'device' | 'admin'

export function ForgotPassword() {
  const navigate = useNavigate()
  const [method, setMethod] = useState<Method>('code')
  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const [newPwd, setNewPwd] = useState('')
  const [confirm, setConfirm] = useState('')
  const [reason, setReason] = useState('')
  const [contact, setContact] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)
  const [adminSubmitted, setAdminSubmitted] = useState(false)

  const [deviceRequest, setDeviceRequest] = useState<{
    id: string
    token: string
    status: string
  } | null>(null)

  useEffect(() => {
    if (method !== 'device' || !deviceRequest || deviceRequest.status !== 'pending') return
    let alive = true
    const timer = window.setInterval(async () => {
      try {
        const res = await api.recoveryRequestStatus(deviceRequest.id, deviceRequest.token)
        if (!alive) return
        if (res.status !== deviceRequest.status) {
          setDeviceRequest((prev) => (prev ? { ...prev, status: res.status } : prev))
        }
      } catch {
        /* 继续等待 */
      }
    }, 2000)
    return () => {
      alive = false
      window.clearInterval(timer)
    }
  }, [method, deviceRequest])

  const validatePassword = () => {
    if (newPwd.length < 6) {
      setError('新密码至少 6 位')
      return false
    }
    if (newPwd !== confirm) {
      setError('两次新密码不一样')
      return false
    }
    setError(null)
    return true
  }

  const recoverWithCode = async () => {
    if (!name.trim()) {
      setError('请填写昵称')
      return
    }
    if (!code.trim()) {
      setError('请填写恢复码')
      return
    }
    if (!validatePassword()) return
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

  const requestDevice = async () => {
    if (!name.trim()) {
      setError('请填写昵称')
      return
    }
    setError(null)
    setBusy(true)
    try {
      const res = await api.requestDeviceRecovery(name.trim())
      setDeviceRequest({ id: res.id, token: res.token, status: 'pending' })
    } catch (err) {
      setError(err instanceof Error ? err.message : '发起失败')
    } finally {
      setBusy(false)
    }
  }

  const completeDevice = async () => {
    if (!deviceRequest) return
    if (!validatePassword()) return
    setBusy(true)
    try {
      await api.completeDeviceRecovery(deviceRequest.id, deviceRequest.token, newPwd)
      setDone(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : '重置失败')
    } finally {
      setBusy(false)
    }
  }

  const submitAdminRequest = async () => {
    if (!name.trim()) {
      setError('请填写昵称')
      return
    }
    if (!reason.trim()) {
      setError('请填写重置原因')
      return
    }
    setError(null)
    setBusy(true)
    try {
      await api.requestAdminPasswordReset(name.trim(), reason, contact)
      setAdminSubmitted(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : '提交失败')
    } finally {
      setBusy(false)
    }
  }

  const resetState = (next: Method) => {
    setMethod(next)
    setError(null)
    setDeviceRequest(null)
    setAdminSubmitted(false)
    setNewPwd('')
    setConfirm('')
  }

  return (
    <>
      <NavBar title="找回密码" back />
      <div className="page__body">
        {done ? (
          <div className="card" style={{ marginTop: 12, textAlign: 'center', padding: '28px 20px' }}>
            <p className="t-title3">密码已重置</p>
            <p className="t-caption faint" style={{ marginTop: 8, lineHeight: 1.7 }}>
              所有旧设备已退出登录，请用新密码重新登录。恢复码或设备授权均已使用。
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
            <Segmented<Method>
              label="找回方式"
              value={method}
              onChange={resetState}
              options={[
                { value: 'code', label: '恢复码' },
                { value: 'device', label: '设备批准' },
                { value: 'admin', label: '管理员申请' },
              ]}
            />

            {method === 'code' ? (
              <p className="t-caption faint" style={{ marginTop: 14, lineHeight: 1.7 }}>
                输入昵称和一组未使用的恢复码。如果你还在某台设备上登录着，也可以直接去
                <Link to="/me/settings/password">账号设置</Link> 用当前设备重置。
              </p>
            ) : method === 'device' ? (
              <p className="t-caption faint" style={{ marginTop: 14, lineHeight: 1.7 }}>
                如果你还有一台设备登录着，发起请求后在那台设备的「设备管理」里批准，即可设置新密码。
                批准后这台设备会收到结果，旧设备是否退出取决于重置完成后的操作。
              </p>
            ) : (
              <p className="t-caption faint" style={{ marginTop: 14, lineHeight: 1.7 }}>
                没有恢复码、也没有在线设备时，可以提交申请，由管理员核对身份后生成一次性临时密码。
              </p>
            )}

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

            {method === 'code' ? (
              <>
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
              </>
            ) : null}

            {method === 'admin' ? (
              <>
                <div className="field">
                  <label className="field__label" htmlFor="recover-reason">
                    重置原因
                  </label>
                  <textarea
                    id="recover-reason"
                    className="textarea"
                    rows={3}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="例如：忘记密码，恢复码也没有保存"
                  />
                </div>
                <div className="field">
                  <label className="field__label" htmlFor="recover-contact">
                    联系方式（可选）
                  </label>
                  <input
                    id="recover-contact"
                    className="input"
                    value={contact}
                    onChange={(e) => setContact(e.target.value)}
                    placeholder="方便管理员核对身份"
                  />
                </div>
              </>
            ) : null}

            {method === 'device' && deviceRequest ? (
              <div className="card" style={{ marginTop: 14, padding: 16 }}>
                <p className="t-body" style={{ fontWeight: 600 }}>
                  {deviceRequest.status === 'pending'
                    ? '等待已登录设备批准…'
                    : deviceRequest.status === 'approved'
                      ? '已批准，请设置新密码'
                      : deviceRequest.status === 'denied'
                        ? '已被拒绝'
                        : '请求已过期'}
                </p>
                <p className="t-caption faint" style={{ marginTop: 6, lineHeight: 1.65 }}>
                  {deviceRequest.status === 'pending'
                    ? '请在另一台仍登录着这个账号的设备上，进入「设备管理」批准这次密码重置。'
                    : deviceRequest.status === 'approved'
                      ? '设置完成后，所有旧设备会退出登录。'
                      : '请重新发起，或使用恢复码 / 管理员申请。'}
                </p>
              </div>
            ) : null}

            {(method === 'code' ||
              (method === 'device' && deviceRequest?.status === 'approved')) ? (
              <>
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
              </>
            ) : null}

            {error ? <p className="error-line">{error}</p> : null}

            {method === 'code' ? (
              <button
                type="button"
                className="btn btn--primary btn--block"
                style={{ marginTop: 22 }}
                disabled={busy}
                onClick={() => void recoverWithCode()}
              >
                {busy ? '验证中…' : '重置密码'}
              </button>
            ) : method === 'device' ? (
              !deviceRequest || deviceRequest.status === 'denied' || deviceRequest.status === 'expired' ? (
                <button
                  type="button"
                  className="btn btn--primary btn--block"
                  style={{ marginTop: 22 }}
                  disabled={busy}
                  onClick={() => void requestDevice()}
                >
                  {busy ? '发起中…' : '请求已登录设备批准'}
                </button>
              ) : deviceRequest.status === 'approved' ? (
                <button
                  type="button"
                  className="btn btn--primary btn--block"
                  style={{ marginTop: 22 }}
                  disabled={busy}
                  onClick={() => void completeDevice()}
                >
                  {busy ? '重置中…' : '完成重置'}
                </button>
              ) : null
            ) : adminSubmitted ? (
              <div className="card" style={{ marginTop: 22, padding: 16 }}>
                <p className="t-body" style={{ fontWeight: 600 }}>申请已提交</p>
                <p className="t-caption faint" style={{ marginTop: 6, lineHeight: 1.65 }}>
                  管理员核对身份后会生成一次性临时密码，请留意管理员的通知。
                </p>
              </div>
            ) : (
              <button
                type="button"
                className="btn btn--primary btn--block"
                style={{ marginTop: 22 }}
                disabled={busy}
                onClick={() => void submitAdminRequest()}
              >
                {busy ? '提交中…' : '提交重置申请'}
              </button>
            )}

            <p className="t-tag faint" style={{ textAlign: 'center', marginTop: 14, lineHeight: 1.7 }}>
              恢复码在「我的 → 账号设置 → 恢复码」中生成，每组只能用一次。
            </p>
          </>
        )}
      </div>
    </>
  )
}
