import { Link } from 'react-router-dom'
import { useApp } from '../state/AppContext'
import { NavBar, Avatar, ListRow } from '../components/ui'
import { Icon } from '../components/Icon'
import { api } from '../lib/api'
import { usePolling } from '../hooks/usePolling'
import { useCallback, useEffect, useState } from 'react'
import { formatUid } from '../lib/uid'
import { TitleBadges } from '../components/Badge'

export function Me() {
  const [unread, setUnread] = useState(0)
  const { mode, account: me } = useApp()

  const refreshUnread = useCallback(async () => {
    if (mode !== 'online' || !me) return
    try {
      const res = await api.notificationsUncached()
      setUnread(res.unread + (res.systemUnread ?? 0))
    } catch {
      /* 忽略 */
    }
  }, [mode, me])

  useEffect(() => {
    void refreshUnread()
  }, [refreshUnread])

  usePolling(() => refreshUnread(), 30_000, mode === 'online' && !!me)
  const { content, account } = useApp()
  const c = content!

  return (
    <>
      <NavBar title="我的" large />

      {!account ? (
        <div className="page__body">
          <div className="card" style={{ marginTop: 8, textAlign: 'center', padding: '32px 20px' }}>
            <p style={{ fontSize: 34, fontWeight: 700, letterSpacing: -1.5 }}>
              {c.site.name}
            </p>
            <p className="t-caption" style={{ marginTop: 8 }}>
              用认证密钥加入，收藏喜欢的作品。
            </p>
            <div style={{ display: 'flex', gap: 8, marginTop: 24 }}>
              <Link to="/login" className="btn btn--primary" style={{ flex: 1 }}>
                登录
              </Link>
              <Link to="/login?mode=register" className="btn btn--ghost" style={{ flex: 1 }}>
                注册
              </Link>
            </div>
          </div>
          <p className="t-tag faint" style={{ textAlign: 'center', marginTop: 24 }}>
            用密钥注册后即可评论
          </p>
        </div>
      ) : (
        <div className="page__body">
          <div className="row gap-3" style={{ marginTop: 8, marginBottom: 20 }}>
            <Link
              to={`/u/${account.uid}`}
              className="me-head"
              aria-label="编辑个人资料"
            >
              <Avatar name={account.name} src={account.avatar} size={56} frame={account.avatarFrame} />
              <span className="grow">
                <span className="t-title3" style={{ display: 'block' }}>
                  {account.name}
                </span>
                <span className="t-caption faint t-num" style={{ display: 'block', marginTop: 2 }}>
                  ID {formatUid(account.uid)}
                </span>
                <span className="title-row">
                  <TitleBadges
                    role={account.role}
                    uid={account.uid}
                    verified={account.verified}
                    badgeStyle={account.badgeStyle}
                    titleStyles={account.titleStyles}
                    titles={account.titles}
                    shownTitles={account.shownTitles}
                  />
                </span>
              </span>
            </Link>
          </div>

          {(() => {
            const until = (value?: string | null) =>
              value ? (value.startsWith('9999') ? '长期' : value.slice(0, 10)) : ''
            const notes: string[] = []
            if ((account.warnings ?? 0) > 0) notes.push(`已收到 ${account.warnings} 次警告`)
            if (account.interactionUntil) notes.push(`互动限制至 ${until(account.interactionUntil)}`)
            if (account.publishUntil) notes.push(`暂停发布至 ${until(account.publishUntil)}`)
            if (account.frozenUntil) notes.push(`账号冻结至 ${until(account.frozenUntil)}`)
            if (notes.length === 0) return null
            return (
              <div className="account-penalty">
                <Icon name="info" size={16} />
                <div>
                  <p className="account-penalty__title">账号状态提醒</p>
                  <p className="account-penalty__desc">{notes.join(' · ')}</p>
                </div>
              </div>
            )
          })()}

          <p className="me-section-title me-section-title--first">消息与创作</p>
          <div className="list">
            <ListRow
              icon="bell"
              title="消息"
              sub={unread > 0 ? `${unread} 条未读` : undefined}
              to="/me/notifications"
            />
            <ListRow icon="edit" title="我的创作" to="/shelf/mine" />
            <ListRow icon="coin" title="积分商城" to="/me/store" />
            <ListRow icon="heart" title="灵宠乐园" sub="抽灵宠 · 养灵宠 · 对战" to="/pets" />
            <ListRow icon="clock" title="观看历史" to="/me/history" />
          </div>

          <p className="me-section-title">收藏</p>
          <div className="list">
            <ListRow icon="bookmark" title="我的收藏" to="/me/favorites" />
            <ListRow icon="book" title="书架收藏" to="/shelf/favorites" />
          </div>

          <p className="me-section-title">设置与更多</p>
          <div className="list">
            <ListRow icon="gear" title="账号设置" to="/me/settings" />
            <ListRow icon="info" title="版本与更新日志" to="/me/version" />
            <ListRow icon="info" title="协议与隐私" to="/legal" />
          </div>

          {account.role === 'admin' || account.role === 'superadmin' ? (
            <Link
              to="/admin"
              className="card--ink"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 12,
                marginTop: 20,
                padding: 18,
                borderRadius: 16,
                background: 'var(--card-ink)',
                color: 'var(--bg)',
              }}
            >
              <Icon name="edit" size={20} />
              <span className="grow t-title3">管理中心</span>
              <Icon name="chevron-right" size={18} />
            </Link>
          ) : null}

          <p className="t-tag faint" style={{ marginTop: 32, textAlign: 'center' }}>
            {c.site.copyright} · {c.site.school}
          </p>
        </div>
      )}
    </>
  )
}
