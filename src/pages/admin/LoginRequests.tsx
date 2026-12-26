import { useCallback, useEffect, useState } from 'react'
import { useApp } from '../../state/AppContext'
import { NavBar, EmptyState, useConfirm } from '../../components/ui'
import { api } from '../../lib/api'
import { formatDateTime } from '../../lib/format'

interface LoginRequestRow {
  id: string
  userId: string
  userName: string
  userUid: string
  device: string
  createdAt: string
}

export function LoginRequestsAdmin() {
  const { toast } = useApp()
  const confirm = useConfirm()
  const [list, setList] = useState<LoginRequestRow[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState('')

  const load = useCallback(async () => {
    try {
      const res = await api.admin.loginRequests()
      setList(res.requests)
    } catch {
      /* 权限被收走时由全局处理 */
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
    const t = setInterval(() => void load(), 10_000)
    return () => clearInterval(t)
  }, [load])

  const decide = async (
    request: LoginRequestRow,
    action: 'approve' | 'deny',
    mode?: 'concurrent' | 'exclusive',
  ) => {
    if (action === 'approve' && mode === 'exclusive') {
      const ok = await confirm({
        title: `让「${request.userName}」单机登录？`,
        message:
          '批准后，该成员其他在线设备都会退出登录，只保留申请中的新设备。之后这台设备会被记住。',
        confirmText: '批准单机登录',
        danger: true,
      })
      if (!ok) return
    }
    if (action === 'deny') {
      const ok = await confirm({
        title: `拒绝「${request.userName}」的登录申请？`,
        message: '拒绝后，申请设备需要重新发起登录申请。',
        confirmText: '拒绝',
        danger: true,
      })
      if (!ok) return
    }
    setBusy(request.id)
    try {
      await api.admin.decideLoginRequest(request.id, action, mode)
      toast(
        action === 'deny'
          ? '已拒绝这次登录申请'
          : mode === 'exclusive'
            ? '已批准单机登录'
            : '已批准同时登录',
      )
      await load()
    } catch (err) {
      toast(err instanceof Error ? err.message : '操作失败', 'error')
      await load()
    } finally {
      setBusy('')
    }
  }

  return (
    <div className="page">
      <NavBar title="登录授权申请" back />
      <div className="page__body">
        <p className="t-caption faint" style={{ marginBottom: 10 }}>
          成员在新设备登录时会发出授权申请（5 分钟内有效）。可以在这里代为批准或拒绝。
          批准同时登录会保留对方所有在线设备；批准单机登录只保留这台新设备。
        </p>

        {loading ? (
          <p className="t-caption faint" style={{ marginTop: 20 }}>
            正在加载申请…
          </p>
        ) : list.length === 0 ? (
          <EmptyState
            icon="lock"
            title="没有待处理的登录申请"
            desc="成员在新设备登录时会出现在这里。"
          />
        ) : (
          <div className="report-admin-list">
            {list.map((request) => (
              <div key={request.id} className="report-admin-card">
                <div className="between">
                  <span className="report-admin-card__target">
                    {request.userName}
                    <span className="t-tag faint"> {request.userUid}</span>
                  </span>
                  <span className="report-admin-card__status report-admin-card__status--handled">
                    待处理
                  </span>
                </div>
                <p className="t-caption faint" style={{ marginTop: 4 }}>
                  设备：{request.device || '未知设备'}
                </p>
                <p className="t-caption faint">
                  申请时间：{formatDateTime(request.createdAt)}
                </p>
                <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn--primary"
                    disabled={busy === request.id}
                    onClick={() => void decide(request, 'approve', 'concurrent')}
                  >
                    批准同时登录
                  </button>
                  <button
                    type="button"
                    className="btn btn--ghost"
                    disabled={busy === request.id}
                    onClick={() => void decide(request, 'approve', 'exclusive')}
                  >
                    批准单机登录
                  </button>
                  <button
                    type="button"
                    className="btn btn--danger"
                    disabled={busy === request.id}
                    onClick={() => void decide(request, 'deny')}
                  >
                    拒绝
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
