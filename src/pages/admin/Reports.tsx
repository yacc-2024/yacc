import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useApp } from '../../state/AppContext'
import { NavBar, EmptyState, Segmented, Sheet, useConfirm } from '../../components/ui'
import { Icon } from '../../components/Icon'
import { formatDateTime } from '../../lib/format'
import {
  api,
  type PenaltyItem,
  type ReportItem,
} from '../../lib/api'

type Filter = 'pending' | 'all' | 'handled' | 'dismissed'
type PenaltyAction = 'warn' | 'restrict' | 'suspend' | 'freeze'

interface ActionTarget {
  report?: ReportItem
  user?: {
    id: string
    name: string
    uid: string
    warnings?: number
    interactionUntil?: string | null
    publishUntil?: string | null
    frozenUntil?: string | null
  }
  action: PenaltyAction
}

const ACTION_LABEL: Record<PenaltyAction, string> = {
  warn: '警告',
  restrict: '限制互动',
  suspend: '暂停发布',
  freeze: '冻结账号',
}

const DURATIONS = [
  { value: 1, label: '1 天' },
  { value: 3, label: '3 天' },
  { value: 7, label: '7 天' },
  { value: 30, label: '30 天' },
  { value: 0, label: '永久' },
]

function untilText(value: string | null | undefined): string | null {
  if (!value) return null
  if (value.startsWith('9999')) return '长期'
  return value.slice(0, 10)
}

function targetHref(report: ReportItem): string | null {
  if (report.targetType === 'novel') return `/shelf/${report.targetId}`
  if (report.targetType === 'chapter' && report.chapterNovelId) {
    return `/shelf/${report.chapterNovelId}/read/${report.targetId}`
  }
  if (report.targetType === 'post') return `/forum/${report.targetId}`
  if (report.targetType === 'user') return `/u/${report.authorUid}`
  return null
}

function restrictionSummary(user: {
  warnings?: number
  interactionUntil?: string | null
  publishUntil?: string | null
  frozenUntil?: string | null
}): string[] {
  const parts: string[] = []
  if ((user.warnings ?? 0) > 0) parts.push(`警告 ${user.warnings} 次`)
  if (user.interactionUntil) parts.push(`互动限制至 ${untilText(user.interactionUntil)}`)
  if (user.publishUntil) parts.push(`暂停发布至 ${untilText(user.publishUntil)}`)
  if (user.frozenUntil) parts.push(`冻结至 ${untilText(user.frozenUntil)}`)
  return parts
}

export function ReportsAdmin() {
  const { toast } = useApp()
  const confirm = useConfirm()
  const [filter, setFilter] = useState<Filter>('pending')
  const [reports, setReports] = useState<ReportItem[]>([])
  const [loading, setLoading] = useState(true)
  const [action, setAction] = useState<ActionTarget | null>(null)
  const [days, setDays] = useState(7)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)

  const [usersOpen, setUsersOpen] = useState(false)
  const [users, setUsers] = useState<
    Array<{
      id: string
      name: string
      uid: string
      warnings?: number
      interactionUntil?: string | null
      publishUntil?: string | null
      frozenUntil?: string | null
    }>
  >([])
  const [userQuery, setUserQuery] = useState('')
  const [selectedUser, setSelectedUser] = useState<(typeof users)[number] | null>(null)
  const [history, setHistory] = useState<PenaltyItem[]>([])

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await api.admin.reports(filter)
      setReports(res.reports ?? [])
    } catch (err) {
      toast(err instanceof Error ? err.message : '加载失败', 'error')
    } finally {
      setLoading(false)
    }
  }, [filter, toast])

  useEffect(() => {
    void load()
  }, [load])

  const loadUsers = useCallback(async () => {
    if (users.length > 0) return
    try {
      const res = await api.admin.users()
      setUsers(res.users)
    } catch (err) {
      toast(err instanceof Error ? err.message : '成员列表加载失败', 'error')
    }
  }, [users.length, toast])

  const openAction = (target: ActionTarget) => {
    setAction(target)
    setDays(7)
    setNote(target.report?.reason ?? '')
  }

  const submitAction = async () => {
    if (!action) return
    const text = note.trim()
    if (!text) {
      toast('请填写处理说明', 'error')
      return
    }
    setBusy(true)
    try {
      if (action.report) {
        await api.admin.reviewReport(action.report.id, action.action, {
          days,
          note: text,
        })
      } else if (action.user) {
        const kind =
          action.action === 'warn'
            ? 'warning'
            : action.action === 'restrict'
              ? 'interaction'
              : action.action === 'suspend'
                ? 'publish'
                : 'freeze'
        await api.admin.penalizeUser(action.user.id, kind, { days, note: text })
      }
      toast('已处理')
      setAction(null)
      await load()
      if (action.user) {
        const res = await api.admin.users()
        setUsers(res.users)
        const fresh = res.users.find((u) => u.id === action.user?.id) ?? null
        setSelectedUser(fresh)
        if (fresh) void loadHistory(fresh.id)
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : '处理失败', 'error')
    } finally {
      setBusy(false)
    }
  }

  const dismiss = async (report: ReportItem) => {
    const ok = await confirm({
      title: '驳回这条举报？',
      message: '驳回后不会处罚对方，举报记录仍会保留。',
      confirmText: '驳回',
    })
    if (!ok) return
    try {
      await api.admin.reviewReport(report.id, 'dismiss', { note: '管理员驳回' })
      toast('已驳回')
      await load()
    } catch (err) {
      toast(err instanceof Error ? err.message : '操作失败', 'error')
    }
  }

  const loadHistory = async (userId: string) => {
    try {
      const res = await api.admin.penalties(userId)
      setHistory(res.penalties ?? [])
    } catch {
      setHistory([])
    }
  }

  const lift = async (kind: 'interaction' | 'publish' | 'freeze') => {
    if (!selectedUser) return
    try {
      await api.admin.liftPenalty(selectedUser.id, kind)
      toast('已解除')
      const res = await api.admin.users()
      setUsers(res.users)
      const fresh = res.users.find((u) => u.id === selectedUser.id) ?? null
      setSelectedUser(fresh)
      if (fresh) void loadHistory(fresh.id)
    } catch (err) {
      toast(err instanceof Error ? err.message : '操作失败', 'error')
    }
  }

  const filteredUsers = users
    .filter((u) => {
      const q = userQuery.trim().toLowerCase()
      if (!q) return true
      return u.name.toLowerCase().includes(q) || u.uid.includes(q) || u.id.includes(q)
    })
    .slice(0, 30)

  return (
    <div className="page">
      <NavBar title="举报与处罚" back />
      <div className="page__body">
        <Segmented<Filter>
          label="举报状态"
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'pending', label: '待处理' },
            { value: 'all', label: '全部' },
            { value: 'handled', label: '已处理' },
            { value: 'dismissed', label: '已驳回' },
          ]}
        />

        {loading ? (
          <p className="t-caption faint" style={{ marginTop: 20 }}>正在加载举报…</p>
        ) : reports.length === 0 ? (
          <EmptyState
            icon="check"
            title={filter === 'pending' ? '没有待处理举报' : '没有举报记录'}
            desc="用户举报的内容会出现在这里。"
          />
        ) : (
          <div className="report-admin-list">
            {reports.map((report) => {
              const href = targetHref(report)
              const restrictions = restrictionSummary({
                warnings: report.authorWarnings,
                interactionUntil: report.authorInteractionUntil,
                publishUntil: report.authorPublishUntil,
                frozenUntil: report.authorFrozenUntil,
              })
              return (
                <div key={report.id} className="report-admin-card">
                  <div className="between">
                    <span className="report-admin-card__target">
                      {href ? <Link to={href}>{report.targetLabel}</Link> : report.targetLabel}
                    </span>
                    <span className={`report-admin-card__status report-admin-card__status--${report.status}`}>
                      {report.status === 'pending'
                        ? '待处理'
                        : report.status === 'handled'
                          ? '已处理'
                          : '已驳回'}
                    </span>
                  </div>
                  <p className="t-caption" style={{ marginTop: 6 }}>
                    原因：{report.reason}
                    {report.detail ? ` · ${report.detail}` : ''}
                  </p>
                  <p className="t-tag faint" style={{ marginTop: 4 }}>
                    {report.reporter} 举报于 {formatDateTime(report.createdAt)}
                    {report.author ? ` · 作者 ${report.author}${report.authorUid ? `（${report.authorUid}）` : ''}` : ''}
                  </p>
                  {restrictions.length > 0 ? (
                    <p className="report-admin-card__restrictions">{restrictions.join(' · ')}</p>
                  ) : null}

                  {report.status === 'pending' ? (
                    <div className="report-admin-card__actions">
                      <button
                        type="button"
                        className="btn btn--ghost btn--sm"
                        onClick={() => void dismiss(report)}
                      >
                        驳回
                      </button>
                      {(['warn', 'restrict', 'suspend', 'freeze'] as PenaltyAction[]).map((kind) => (
                        <button
                          key={kind}
                          type="button"
                          className={`btn btn--sm ${kind === 'freeze' ? 'btn--danger' : 'btn--ghost'}`}
                          onClick={() => openAction({ report, action: kind })}
                        >
                          {ACTION_LABEL[kind]}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p className="t-tag faint" style={{ marginTop: 8 }}>
                      处理结果：{report.action ?? '—'} {report.note ? `· ${report.note}` : ''}
                    </p>
                  )}
                </div>
              )
            })}
          </div>
        )}

        <details
          className="manual-penalty"
          onToggle={(e) => {
            setUsersOpen(e.currentTarget.open)
            if (e.currentTarget.open) void loadUsers()
          }}
        >
          <summary>
            <span>手动处罚账号</span>
            <Icon name={usersOpen ? 'chevron-down' : 'chevron-right'} size={16} />
          </summary>
          <p className="field__hint" style={{ marginTop: 8 }}>
            不通过举报，直接对账号发出警告、限制互动、暂停发布或冻结。
          </p>
          <input
            className="input"
            style={{ marginTop: 10 }}
            placeholder="搜昵称、编号或用户 ID"
            value={userQuery}
            onChange={(e) => setUserQuery(e.target.value)}
          />
          <div className="manual-user-list">
            {filteredUsers.map((user) => (
              <button
                key={user.id}
                type="button"
                className="manual-user"
                onClick={() => {
                  setSelectedUser(user)
                  void loadHistory(user.id)
                }}
              >
                <span className="grow">
                  <span className="manual-user__name">
                    {user.name}
                    <span className="t-tag faint"> {user.uid}</span>
                  </span>
                  <span className="t-tag faint" style={{ display: 'block' }}>
                    {restrictionSummary(user).join(' · ') || '无处罚'}
                  </span>
                </span>
                <Icon name="chevron-right" size={16} />
              </button>
            ))}
          </div>

          {selectedUser ? (
            <div className="manual-penalty__panel">
              <div className="between">
                <span className="t-body" style={{ fontWeight: 600 }}>{selectedUser.name}</span>
                <span className="t-tag faint">{selectedUser.uid}</span>
              </div>
              <div className="report-admin-card__actions" style={{ marginTop: 10 }}>
                {(['warn', 'restrict', 'suspend', 'freeze'] as PenaltyAction[]).map((kind) => (
                  <button
                    key={kind}
                    type="button"
                    className={`btn btn--sm ${kind === 'freeze' ? 'btn--danger' : 'btn--ghost'}`}
                    onClick={() => openAction({ user: selectedUser, action: kind })}
                  >
                    {ACTION_LABEL[kind]}
                  </button>
                ))}
              </div>
              <div className="report-admin-card__actions" style={{ marginTop: 8 }}>
                {selectedUser.interactionUntil ? (
                  <button type="button" className="linklike" onClick={() => void lift('interaction')}>
                    解除互动限制
                  </button>
                ) : null}
                {selectedUser.publishUntil ? (
                  <button type="button" className="linklike" onClick={() => void lift('publish')}>
                    解除发布暂停
                  </button>
                ) : null}
                {selectedUser.frozenUntil ? (
                  <button type="button" className="linklike linklike--danger" onClick={() => void lift('freeze')}>
                    解冻账号
                  </button>
                ) : null}
              </div>
              {history.length > 0 ? (
                <div className="manual-penalty__history">
                  {history.slice(0, 8).map((item) => (
                    <p key={item.id} className="t-tag faint">
                      {item.createdAt.slice(0, 10)} · {item.kind} · {item.note}
                      {item.liftedAt ? '（已解除）' : ''}
                    </p>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
        </details>
      </div>

      <Sheet
        open={!!action}
        title={action ? ACTION_LABEL[action.action] : '处理'}
        onClose={() => setAction(null)}
        footer={
          <>
            <button type="button" className="btn btn--ghost" onClick={() => setAction(null)}>
              取消
            </button>
            <button
              type="button"
              className={`btn ${action?.action === 'freeze' ? 'btn--danger' : 'btn--primary'}`}
              disabled={busy || !note.trim()}
              onClick={() => void submitAction()}
            >
              {busy ? '处理中…' : '确认'}
            </button>
          </>
        }
      >
        <div className="field">
          <span className="field__label">处理对象</span>
          <p className="t-body">
            {action?.report?.targetLabel ?? action?.user?.name ?? ''}
          </p>
        </div>
        {action?.action !== 'warn' ? (
          <div className="field">
            <span className="field__label">处罚时长</span>
            <div className="chips">
              {DURATIONS.map((item) => (
                <button
                  key={item.value}
                  type="button"
                  className="chip"
                  aria-pressed={days === item.value}
                  onClick={() => setDays(item.value)}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        ) : null}
        <div className="field">
          <label className="field__label" htmlFor="penalty-note">
            处理说明（会发送给用户）
          </label>
          <textarea
            id="penalty-note"
            className="textarea"
            rows={4}
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </div>
      </Sheet>
    </div>
  )
}
