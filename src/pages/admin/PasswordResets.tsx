import { useCallback, useEffect, useState } from 'react'
import { useApp } from '../../state/AppContext'
import { NavBar, EmptyState, Segmented, Sheet, useConfirm } from '../../components/ui'
import { api } from '../../lib/api'
import { formatDateTime } from '../../lib/format'

type Status = 'pending' | 'all' | 'approved' | 'rejected'

interface ResetRequest {
  id: string
  name: string
  uid: string
  verified: boolean
  reason: string
  contact: string
  status: string
  createdAt: string
}

export function PasswordResetsAdmin() {
  const { toast } = useApp()
  const confirm = useConfirm()
  const [status, setStatus] = useState<Status>('pending')
  const [list, setList] = useState<ResetRequest[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState('')
  const [temporaryPassword, setTemporaryPassword] = useState('')
  const [forName, setForName] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await api.admin.passwordResets(status)
      setList(res.requests)
    } catch (err) {
      toast(err instanceof Error ? err.message : '加载失败', 'error')
    } finally {
      setLoading(false)
    }
  }, [status, toast])

  useEffect(() => {
    void load()
  }, [load])

  const handle = async (request: ResetRequest, action: 'approve' | 'reject') => {
    const ok = await confirm({
      title: action === 'approve' ? `为「${request.name}」生成临时密码？` : '拒绝这条申请？',
      message:
        action === 'approve'
          ? '该账号当前所有会话会退出，并生成一组一次性临时密码。请通过可靠渠道交给本人。'
          : '拒绝后用户可以重新提交申请。',
      confirmText: action === 'approve' ? '生成临时密码' : '拒绝',
      danger: action === 'reject',
    })
    if (!ok) return
    setBusy(request.id)
    try {
      const res = await api.admin.handlePasswordReset(request.id, action)
      if (action === 'approve' && res.temporaryPassword) {
        setTemporaryPassword(res.temporaryPassword)
        setForName(request.name)
      } else {
        toast('已拒绝申请')
      }
      await load()
    } catch (err) {
      toast(err instanceof Error ? err.message : '操作失败', 'error')
    } finally {
      setBusy('')
    }
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(temporaryPassword)
      toast('临时密码已复制')
    } catch {
      toast('复制失败，请手动复制', 'error')
    }
  }

  return (
    <div className="page">
      <NavBar title="密码重置申请" back />
      <div className="page__body">
        <Segmented<Status>
          label="申请状态"
          value={status}
          onChange={setStatus}
          options={[
            { value: 'pending', label: '待处理' },
            { value: 'all', label: '全部' },
            { value: 'approved', label: '已处理' },
            { value: 'rejected', label: '已拒绝' },
          ]}
        />

        {loading ? (
          <p className="t-caption faint" style={{ marginTop: 20 }}>正在加载申请…</p>
        ) : list.length === 0 ? (
          <EmptyState
            icon="lock"
            title={status === 'pending' ? '没有待处理申请' : '没有相关记录'}
            desc="成员在找回密码页提交申请后会出现在这里。"
          />
        ) : (
          <div className="report-admin-list">
            {list.map((request) => (
              <div key={request.id} className="report-admin-card">
                <div className="between">
                  <span className="report-admin-card__target">
                    {request.name}
                    <span className="t-tag faint"> {request.uid}</span>
                  </span>
                  <span className={`report-admin-card__status report-admin-card__status--${request.status === 'pending' ? 'handled' : 'dismissed'}`}>
                    {request.status === 'pending'
                      ? '待处理'
                      : request.status === 'approved'
                        ? '已生成临时密码'
                        : '已拒绝'}
                  </span>
                </div>
                <p className="t-caption" style={{ marginTop: 6 }}>
                  原因：{request.reason}
                </p>
                {request.contact ? (
                  <p className="t-tag faint" style={{ marginTop: 4 }}>
                    联系方式：{request.contact}
                  </p>
                ) : null}
                <p className="t-tag faint" style={{ marginTop: 4 }}>
                  提交于 {formatDateTime(request.createdAt)}
                  {request.verified ? ' · 已认证' : ' · 未认证'}
                </p>

                {request.status === 'pending' ? (
                  <div className="report-admin-card__actions">
                    <button
                      type="button"
                      className="btn btn--primary btn--sm"
                      disabled={busy === request.id}
                      onClick={() => void handle(request, 'approve')}
                    >
                      生成临时密码
                    </button>
                    <button
                      type="button"
                      className="btn btn--ghost btn--sm"
                      disabled={busy === request.id}
                      onClick={() => void handle(request, 'reject')}
                    >
                      拒绝
                    </button>
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        )}

        <p className="t-tag faint" style={{ marginTop: 20, lineHeight: 1.7 }}>
          临时密码只显示一次，生成后请尽快通过可靠渠道交给本人，并提醒对方登录后修改密码。
        </p>
      </div>

      <Sheet
        open={!!temporaryPassword}
        title="临时密码"
        onClose={() => setTemporaryPassword('')}
        footer={
          <>
            <button type="button" className="btn btn--ghost" onClick={copy}>
              复制密码
            </button>
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => setTemporaryPassword('')}
            >
              我已记录
            </button>
          </>
        }
      >
        <p className="t-caption faint" style={{ lineHeight: 1.7 }}>
          为「{forName}」生成的临时密码。关闭后不再显示，请通过可靠渠道交给本人。
        </p>
        <div className="recovery-code" style={{ marginTop: 16 }}>
          <span className="t-num">{temporaryPassword}</span>
        </div>
        <p className="t-tag faint" style={{ marginTop: 12, lineHeight: 1.7 }}>
          该账号原有登录已全部失效。对方登录后建议立即修改密码。
        </p>
      </Sheet>
    </div>
  )
}
