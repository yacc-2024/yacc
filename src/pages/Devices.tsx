import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useApp } from '../state/AppContext'
import { NavBar, EmptyState, useConfirm } from '../components/ui'
import { api } from '../lib/api'
import { relativeTime } from '../lib/format'
import { usePolling } from '../hooks/usePolling'
import { Icon } from '../components/Icon'

interface DeviceRow {
  key: string
  name: string
  mode: string
  current: boolean
  primary: boolean
  trusted: boolean
  online: boolean
  createdAt: string
  lastSeenAt: string | null
}

function modeText(mode: string): string {
  if (mode === 'primary') return '主设备'
  if (mode === 'exclusive') return '单机设备'
  return '同时登录'
}

export function Devices() {
  const { mode, account, toast, signOut } = useApp()
  const navigate = useNavigate()
  const confirm = useConfirm()
  const [sessions, setSessions] = useState<DeviceRow[]>([])
  const [requests, setRequests] = useState<
    Array<{ id: string; device: string; createdAt: string }>
  >([])
  const [recoveryRequests, setRecoveryRequests] = useState<
    Array<{ id: string; device: string; createdAt: string; expiresAt: string }>
  >([])
  const [mePrimary, setMePrimary] = useState(false)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState('')

  const refresh = useCallback(async () => {
    if (mode !== 'online' || !account) {
      setLoading(false)
      return
    }
    try {
      const [s, r, rr] = await Promise.all([
        api.sessions(),
        api.authRequests(),
        api.authRecoveryRequests(),
      ])
      setSessions(s.sessions)
      setMePrimary(s.mePrimary)
      setRequests(r.requests)
      setRecoveryRequests(rr.requests)
    } catch {
      /* 被踢下线时交给全局处理 */
    } finally {
      setLoading(false)
    }
  }, [mode, account])

  useEffect(() => {
    void refresh()
  }, [refresh])

  usePolling(() => refresh(), 8_000, mode === 'online' && !!account)

  const decide = async (id: string, action: 'approve' | 'deny', loginMode?: 'concurrent' | 'exclusive') => {
    if (action === 'approve' && loginMode === 'exclusive') {
      const ok = await confirm({
        title: '允许单机登录？',
        message:
          '批准后，这台设备和其他在线设备都会退出登录，只保留申请中的新设备。之后这台新设备会被记住，下次登录不再申请。',
        confirmText: '批准并退出本设备',
        danger: true,
      })
      if (!ok) return
    }
    setBusy(id)
    try {
      if (action === 'deny') {
        await api.decideRequest(id, 'deny')
        toast('已拒绝这次登录')
        await refresh()
        return
      }
      await api.decideRequest(id, 'approve', loginMode ?? 'concurrent')
      if (loginMode === 'exclusive') {
        toast('已批准，本设备已退出登录')
        await signOut()
        navigate('/login', { replace: true })
        return
      }
      toast('已批准同时登录')
      await refresh()
    } catch (err) {
      toast(err instanceof Error ? err.message : '操作失败', 'error')
    } finally {
      setBusy('')
    }
  }

  const decideRecovery = async (id: string, action: 'approve' | 'deny') => {
    const ok = await confirm({
      title: action === 'approve' ? '批准这次密码重置？' : '拒绝这次密码重置？',
      message:
        action === 'approve'
          ? '批准后，申请的设备可以设置新密码。重置完成后，所有设备（包括本设备）都会退出登录。'
          : '拒绝后申请设备需要重新发起，或使用恢复码。',
      confirmText: action === 'approve' ? '批准重置' : '拒绝',
      danger: action === 'deny',
    })
    if (!ok) return
    setBusy(id)
    try {
      await api.decideRecoveryRequest(id, action)
      toast(action === 'approve' ? '已批准密码重置' : '已拒绝')
      await refresh()
    } catch (err) {
      toast(err instanceof Error ? err.message : '操作失败', 'error')
    } finally {
      setBusy('')
    }
  }

  const removeDevice = async (device: DeviceRow) => {
    const ok = await confirm({
      title: `移除「${device.name || '这台设备'}」？`,
      message: '这台设备会退出登录，之前的授权也会被删除，下次登录需要重新申请。',
      confirmText: '移除',
      danger: true,
    })
    if (!ok) return
    setBusy(device.key)
    try {
      await api.removeDevice(device.key)
      toast('已移除这台设备')
      await refresh()
    } catch (err) {
      toast(err instanceof Error ? err.message : '操作失败', 'error')
    } finally {
      setBusy('')
    }
  }

  const transfer = async (device: DeviceRow) => {
    const ok = await confirm({
      title: `把「${device.name || '这台设备'}」设为主设备？`,
      message:
        '转让后，这台设备不再能管理其他设备；新的主设备可以移除设备、批准登录和再次转让。',
      confirmText: '转让主设备',
    })
    if (!ok) return
    setBusy(device.key)
    try {
      await api.transferPrimary(device.key)
      toast('主设备已转让')
      await refresh()
    } catch (err) {
      toast(err instanceof Error ? err.message : '操作失败', 'error')
    } finally {
      setBusy('')
    }
  }

  return (
    <>
      <NavBar title="设备管理" back />
      <div className="page__body">
        {recoveryRequests.length > 0 ? (
          <section style={{ marginTop: 8 }}>
            <h2 className="section__title" style={{ marginBottom: 10 }}>
              密码重置请求 · {recoveryRequests.length}
            </h2>
            {recoveryRequests.map((r) => (
              <div key={r.id} className="card" style={{ marginBottom: 10, padding: 16 }}>
                <p className="t-body" style={{ fontWeight: 600 }}>
                  {r.device || '未知设备'} 请求重置密码
                </p>
                <p className="t-caption faint" style={{ marginTop: 4 }}>
                  {relativeTime(r.createdAt)}发起 · 10 分钟内有效
                </p>
                <div className="row gap-2" style={{ marginTop: 12 }}>
                  <button
                    type="button"
                    className="btn btn--primary btn--sm grow"
                    disabled={busy === r.id}
                    onClick={() => void decideRecovery(r.id, 'approve')}
                  >
                    批准重置
                  </button>
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm grow"
                    disabled={busy === r.id}
                    onClick={() => void decideRecovery(r.id, 'deny')}
                  >
                    拒绝
                  </button>
                </div>
                <p className="t-tag faint" style={{ marginTop: 8, lineHeight: 1.6 }}>
                  批准后对方才能设置新密码；重置完成会让所有设备退出。
                </p>
              </div>
            ))}
          </section>
        ) : null}

        {requests.length > 0 ? (
          <section style={{ marginTop: 8 }}>
            <h2 className="section__title" style={{ marginBottom: 10 }}>
              等待批准的登录 · {requests.length}
            </h2>
            {requests.map((r) => (
              <div key={r.id} className="card" style={{ marginBottom: 10, padding: 16 }}>
                <p className="t-body" style={{ fontWeight: 600 }}>
                  {r.device || '未知设备'} 想登录这个账号
                </p>
                <p className="t-caption faint" style={{ marginTop: 4 }}>
                  {relativeTime(r.createdAt)}发起
                </p>
                <div className="device-choice">
                  <button
                    type="button"
                    className="device-choice__item"
                    disabled={busy === r.id}
                    onClick={() => void decide(r.id, 'approve', 'concurrent')}
                  >
                    <span className="device-choice__title">同时登录</span>
                    <span className="device-choice__desc">两台设备都保持在线，互不挤占</span>
                  </button>
                  <button
                    type="button"
                    className="device-choice__item device-choice__item--danger"
                    disabled={busy === r.id}
                    onClick={() => void decide(r.id, 'approve', 'exclusive')}
                  >
                    <span className="device-choice__title">单机登录</span>
                    <span className="device-choice__desc">本设备退出，新设备成为唯一在线设备</span>
                  </button>
                </div>
                <button
                  type="button"
                  className="linklike"
                  style={{ marginTop: 10 }}
                  disabled={busy === r.id}
                  onClick={() => void decide(r.id, 'deny')}
                >
                  拒绝这次登录
                </button>
              </div>
            ))}
          </section>
        ) : null}

        <section style={{ marginTop: 16 }}>
          <div className="between" style={{ marginBottom: 10 }}>
            <h2 className="section__title">登录设备 · {sessions.length}</h2>
            {mePrimary ? <span className="device-me">当前是主设备</span> : null}
          </div>

          {loading ? (
            <p className="t-caption faint">加载中…</p>
          ) : sessions.length === 0 ? (
            <EmptyState icon="lock" title="没有登录设备" desc="登录后这里会显示。" />
          ) : (
            <div className="list">
              {sessions.map((s) => (
                <div key={s.key} className="list__row list__row--plain device-row">
                  <span className={`device-icon${s.primary ? ' device-icon--primary' : ''}`}>
                    <Icon name={s.primary ? 'check' : 'person'} size={17} />
                  </span>
                  <span className="grow">
                    <span className="list__title" style={{ display: 'block' }}>
                      {s.name || '未知设备'}
                      {s.current ? <span className="title-chip">当前设备</span> : null}
                      {s.primary ? <span className="title-chip title-chip--accent">主设备</span> : null}
                    </span>
                    <span className="list__sub" style={{ display: 'block' }}>
                      {modeText(s.mode)} · {s.online ? '在线' : '已授权但未登录'}
                      {s.lastSeenAt ? ` · ${relativeTime(s.lastSeenAt)}` : ''}
                    </span>
                  </span>
                  {mePrimary && !s.current && !s.primary ? (
                    <span className="device-actions">
                      <button
                        type="button"
                        className="linklike"
                        disabled={busy === s.key}
                        onClick={() => void transfer(s)}
                      >
                        设为主设备
                      </button>
                      <button
                        type="button"
                        className="linklike linklike--danger"
                        disabled={busy === s.key}
                        onClick={() => void removeDevice(s)}
                      >
                        移除
                      </button>
                    </span>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </section>

        <div className="device-hint">
          <p>
            <strong>主设备</strong>：注册这个账号时用的那台设备，登录不需要批准。它可以在下面移除其他设备，也可以把主设备转让给别人。
          </p>
          <p>
            <strong>同时登录</strong>：手机和平板可以一起在线，互不挤占。
          </p>
          <p>
            <strong>单机登录</strong>：批准后只保留新设备，其他设备退出。被批准过的设备会被记住，下次登录不再申请。
          </p>
          {!mePrimary ? <p>只有主设备可以移除设备或转让主设备。</p> : null}
        </div>
      </div>
    </>
  )
}
