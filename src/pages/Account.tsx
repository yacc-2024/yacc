import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useApp } from '../state/AppContext'
import { NavBar, Avatar, ListRow, Segmented, useConfirm, Sheet } from '../components/ui'
import { RequireAuth } from '../components/guards'
import { formatDate } from '../lib/format'
import { api } from '../lib/api'
import { ACCENTS, getAccent, setAccent } from '../lib/accent'
import { Slider } from '../components/Slider'
import { getDock, setDock, getRefraction, setRefraction } from '../lib/dock'
import { getLensStatus, prefetchStrip, type LensStatus } from '../lib/lens'
import {
  getGlassAlpha,
  setGlassAlpha,
  DEFAULT_ALPHA,
  MIN_ALPHA,
  MAX_ALPHA,
} from '../lib/glass'
import { ColorPicker } from '../components/ColorPicker'
import { formatUid } from '../lib/uid'
import { latestChangelog, sortedChangelog } from '../lib/selectors'
import { useInstall } from '../lib/pwa'
import { TitleBadges } from '../components/Badge'
import { useRef } from 'react'
import { AvatarCropper } from '../components/AvatarCropper'
import {
  DEFAULT_BLUR,
  MAX_BLUR,
  getGlassBlur,
  setGlassBlur,
} from '../lib/glass'
import {
  getFontScale,
  getMotionMode,
  getThemeMode,
  setFontScale,
  setMotionMode,
  setThemeMode,
  type FontScale,
  type MotionMode,
  type ThemeMode,
} from '../lib/appearance'

/* ============================================================
   账号设置（入口页）
   ============================================================ */

export function Settings() {
  return (
    <RequireAuth>
      <SettingsHome />
    </RequireAuth>
  )
}

function SettingsHome() {
  const { account, signOut, toast, mode } = useApp()
  const confirm = useConfirm()
  const navigate = useNavigate()
  const { installed, canInstall, ios, install } = useInstall()
  const [installHelp, setInstallHelp] = useState(false)

  if (!account) return null

  const onSignOut = async () => {
    const ok = await confirm({
      title: '退出登录？',
      message: '收藏和观看历史会留在这台设备上。',
      confirmText: '退出',
    })
    if (!ok) return
    await signOut()
    navigate('/me', { replace: true })
    toast('已退出')
  }

  return (
    <>
      <NavBar title="账号设置" back />

      <Sheet
        open={installHelp}
        title="添加到主屏幕"
        onClose={() => setInstallHelp(false)}
        footer={
          <button type="button" className="btn btn--primary" onClick={() => setInstallHelp(false)}>
            知道了
          </button>
        }
      >
        <ol className="t-body" style={{ paddingLeft: 18, lineHeight: 1.9 }}>
          <li>点浏览器底部中间的「分享」按钮</li>
          <li>往下滑，找到「添加到主屏幕」</li>
          <li>点右上角「添加」</li>
        </ol>
        <p className="field__hint" style={{ marginTop: 12 }}>
          添加之后从桌面图标打开，就没有浏览器地址栏了。
        </p>
      </Sheet>

      <div className="page__body">
        <div className="profile-head">
          <Avatar name={account.name} src={account.avatar} size={56} frame={account.avatarFrame} />
          <div className="grow">
            <p className="t-title3">{account.name}</p>
            <p className="t-caption faint t-num" style={{ marginTop: 2 }}>
              ID {formatUid(account.uid)}
            </p>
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
          </div>
        </div>

        <div className="list">
          <ListRow
            icon="person"
            title="个人资料"
            sub="头像、昵称、签名"
            to={`/u/${account.uid}`}
          />
          <ListRow icon="edit" title="编辑资料" sub="改头像、昵称与签名" to="/me/settings/profile" />
          <ListRow icon="lock" title="修改密码" sub="旧密码 + 新密码" to="/me/settings/password" />
          <ListRow
            icon="users"
            title="隐私设置"
            sub="关注/粉丝列表、人气与帖子可见性"
            to="/me/settings/privacy"
          />
          <ListRow
            icon="gear"
            title="外观"
            sub="深浅色、毛玻璃、动效、字号"
            to="/me/settings/appearance"
          />
          <ListRow
            icon="lock"
            title="设备管理"
            sub="查看登录设备、批准新设备"
            to="/me/settings/devices"
          />

          {!installed && (canInstall || ios) ? (
            <ListRow
              icon="download"
              title="安装到桌面"
              sub="像 App 一样全屏打开"
              onClick={() => {
                if (canInstall) void install()
                else setInstallHelp(true)
              }}
            />
          ) : null}
        </div>

        {mode === 'local' ? (
          <p className="t-caption faint" style={{ marginTop: 14, lineHeight: 1.6 }}>
            当前是离线模式：资料只存在这台设备上，头像等在线功能不可用。
          </p>
        ) : null}

        <a
          href="/apk/yacc-android.apk"
          className="btn btn--ghost btn--block"
          style={{ marginTop: 20 }}
          download
        >
          下载安卓版 App
        </a>

        <div className="list" style={{ marginTop: 20 }}>
          <button type="button" className="list__row list__danger" onClick={() => void onSignOut()}>
            退出登录
          </button>
        </div>
      </div>
    </>
  )
}

/* ============================================================
   个人资料
   ============================================================ */

const IDENTITY_TITLES = ['管理员', '剧组成员', '认证成员']

export function ProfileSettings() {
  return (
    <RequireAuth>
      <ProfileSettingsInner />
    </RequireAuth>
  )
}

function ProfileSettingsInner() {
  const { account, updateProfile, toast, mode } = useApp()
  const [name, setName] = useState(account?.name ?? '')
  const [avatar, setAvatar] = useState(account?.avatar ?? '')
  const [signature, setSignature] = useState(account?.signature ?? '')
  const [style, setStyle] = useState(account?.profileStyle ?? 'normal')
  const [frame, setFrame] = useState(account?.avatarFrame ?? '')
  const [titleStyles, setTitleStyles] = useState<Record<string, string>>(
    account?.titleStyles ?? {},
  )
  const [ownedFrames, setOwnedFrames] = useState<string[]>(
    account?.avatarFrame ? [account.avatarFrame] : [],
  )
  const [busy, setBusy] = useState(false)
  const [cropFile, setCropFile] = useState<File | null>(null)
  const [shown, setShown] = useState<string[]>(account?.shownTitles ?? [])
  const fileRef = useRef<HTMLInputElement | null>(null)

  if (!account) return null

  const shownDiffers =
    shown.length !== (account.shownTitles ?? []).length ||
    shown.some((t) => !(account.shownTitles ?? []).includes(t))

  useEffect(() => {
    let alive = true
    void api
      .store()
      .then((res) => {
        if (!alive) return
        const values = res.mine
          .filter((m) => m.kind === 'avatar_frame' && m.value)
          .map((m) => m.value as string)
        setOwnedFrames((prev) => Array.from(new Set([...prev, ...values])))
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [])

  const dirty =
    name.trim() !== account.name ||
    avatar.trim() !== (account.avatar ?? '') ||
    signature.trim() !== (account.signature ?? '') ||
    style !== (account.profileStyle ?? 'normal') ||
    frame !== (account.avatarFrame ?? '') ||
    shownDiffers

  const save = async () => {
    setBusy(true)
    try {
      await updateProfile({
        name: name.trim(),
        avatar: avatar.trim() ? avatar.trim() : null,
        ...(shownDiffers ? { shownTitles: shown } : {}),
        ...(signature.trim() !== (account.signature ?? '') ? { signature } : {}),
        ...(style !== (account.profileStyle ?? 'normal') ? { profileStyle: style } : {}),
        ...(frame !== (account.avatarFrame ?? '') ? { avatarFrame: frame || null } : {}),
        ...(Object.keys(titleStyles).length > 0 ? { titleStyles } : {}),
      })
      toast('已保存')
    } catch (err) {
      toast(err instanceof Error ? err.message : '保存失败', 'error')
    } finally {
      setBusy(false)
    }
  }

  const copyUid = async () => {
    if (!account.uid) return
    try {
      await navigator.clipboard.writeText(String(account.uid))
      toast('账号 ID 已复制')
    } catch {
      toast('复制失败', 'error')
    }
  }

  return (
    <>
      <NavBar title="个人资料" back />
      <div className="page__body">
        <div className="avatar-card">
          <Avatar name={name || account.name} src={avatar || null} size={88} />
          <div className="avatar-card__actions">
            <button
              type="button"
              className="btn btn--ghost"
              style={{ minHeight: 40, padding: '0 18px' }}
              disabled={mode === 'local'}
              onClick={() => fileRef.current?.click()}
            >
              {avatar ? '换一张' : '上传头像'}
            </button>
            {avatar ? (
              <button
                type="button"
                className="btn btn--ghost"
                style={{ minHeight: 40, padding: '0 18px' }}
                onClick={() => setAvatar('')}
              >
                移除
              </button>
            ) : null}
          </div>
          <p className="t-caption faint" style={{ marginTop: 10 }}>
            {mode === 'local' ? '离线模式暂时不能上传头像。' : '上传后可以拖动调整位置'}
          </p>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            hidden
            aria-label="选择头像图片"
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) setCropFile(file)
              e.target.value = ''
            }}
          />
        </div>

        <div className="field" style={{ marginTop: 16 }}>
        <label className="field__label" htmlFor="pf-sign">
          个性签名
        </label>
        <input
          id="pf-sign"
          className="input"
          maxLength={60}
          placeholder="这家伙很懒，什么也没留下..."
          value={signature}
          onChange={(e) => setSignature(e.target.value)}
        />
      </div>

      <div className="card" style={{ padding: 16, marginTop: 16 }}>
        <p className="t-caption faint">头像框</p>
        <div className="chips" style={{ marginTop: 10 }}>
          {[
            ['', '无'],
            ...ownedFrames.map((v) => [
              v,
              v === 'ring-gold' ? '金色' : v === 'ring-neon' ? '霓虹' : '银灰',
            ] as const),
          ].map(([value, label]) => (
            <button
              key={value || 'none'}
              type="button"
              className="chip"
              aria-pressed={frame === value}
              onClick={() => setFrame(value)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="card" style={{ padding: 16, marginTop: 16 }}>
        <p className="t-caption faint">主页外观</p>
        <div className="chips" style={{ marginTop: 10 }}>
          {[
            ['normal', '普通'],
            ...(account?.sponsorUntil && account.sponsorUntil > new Date().toISOString()
              ? [['sponsor', '赞助'] as const]
              : []),
            ...(account?.skinVip ? [['vip', '高级'] as const] : []),
            ...(account?.skinSvip ? [['svip', '顶级'] as const] : []),
          ].map(([value, label]) => (
            <button
              key={value}
              type="button"
              className="chip"
              aria-pressed={style === value}
              onClick={() => setStyle(value)}
            >
              {label}
            </button>
          ))}
        </div>
        <p className="field__hint">外观由管理员发放后才能选择。</p>
      </div>


      <div className="card" style={{ marginTop: 16 }}>
          <div className="between">
            <div>
              <p className="t-caption faint">数字账号 ID</p>
              <p className="t-title3 t-num" style={{ marginTop: 2 }}>
                {formatUid(account.uid)}
              </p>
            </div>
            {account.uid ? (
              <button type="button" className="chip" onClick={() => void copyUid()}>
                复制
              </button>
            ) : null}
          </div>

        </div>

        {account.titles && account.titles.length > 0 ? (
          <div className="card" style={{ marginTop: 16 }}>
            <p className="t-caption faint">展示哪个称号（最多 3 个）</p>
            <div className="chips" style={{ marginTop: 10 }}>
              {account.titles.map((t) => (
                <button
                  key={t}
                  type="button"
                  className="chip"
                  aria-pressed={shown.includes(t)}
                  onClick={() =>
                    setShown((prev) =>
                      prev.includes(t)
                        ? prev.filter((x) => x !== t)
                        : prev.length >= 3
                          ? prev
                          : [...prev, t],
                    )
                  }
                >
                  {t}
                </button>
              ))}
            </div>
            <p className="field__hint" style={{ marginTop: 8 }}>
              这些是管理员发给你的称号，可以自己决定主页上显示哪几个。
            </p>

            {shown.length > 0 ? (
              <>
                <p className="t-caption faint" style={{ marginTop: 16 }}>
                  每个称号配哪个铭牌
                </p>
                <div className="stack" style={{ marginTop: 8 }}>
                  {shown.map((t) => {
                    const locked = IDENTITY_TITLES.includes(t)
                    const owned = account.plates ?? []
                    return (
                      <div key={t} className="between" style={{ gap: 10 }}>
                        <span className="t-body">{t}</span>
                        {locked ? (
                          <span className="t-caption faint">身份铭牌（固定）</span>
                        ) : (
                          <select
                            className="input"
                            style={{ width: 130, minHeight: 34 }}
                            aria-label={`${t} 的铭牌`}
                            value={titleStyles[t] ?? ''}
                            onChange={(e) =>
                              setTitleStyles((prev) => ({ ...prev, [t]: e.target.value }))
                            }
                          >
                            <option value="">默认</option>
                            {owned.map((v) => (
                              <option key={v} value={v}>
                                {v}
                              </option>
                            ))}
                          </select>
                        )}
                      </div>
                    )
                  })}
                </div>
              </>
            ) : null}
          </div>
        ) : null}

        <div className="field">
          <label className="field__label" htmlFor="nickname">
            昵称
          </label>
          <input
            id="nickname"
            className="input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="2–12 个字符"
          />
        </div>

        <div className="field">
          <label className="field__label" htmlFor="avatar">
            或者填图片地址
          </label>
          <input
            id="avatar"
            className="input"
            value={avatar.startsWith('data:') ? '' : avatar}
            onChange={(e) => setAvatar(e.target.value)}
            placeholder="https://…（不想上传时用）"
            disabled={mode === 'local'}
          />
          <p className="field__hint">
            {avatar.startsWith('data:')
              ? '当前用的是上传的图片，在上面点「移除」可以恢复首字母。'
              : '留空就显示姓氏首字母。'}
          </p>
        </div>

        <button
          type="button"
          className="btn btn--primary btn--block"
          style={{ marginTop: 20 }}
          disabled={busy || !dirty || ((account.titles?.length ?? 0) > 0 && shown.length === 0)}
          onClick={() => void save()}
        >
          {busy ? '保存中…' : dirty ? '保存' : '已保存'}
        </button>

        {cropFile ? (
          <AvatarCropper
            file={cropFile}
            onCancel={() => setCropFile(null)}
            onConfirm={(data) => {
              setAvatar(data)
              setCropFile(null)
            }}
          />
        ) : null}
      </div>
    </>
  )
}

/* ============================================================
   修改密码
   ============================================================ */

export function PasswordSettings() {
  return (
    <RequireAuth>
      <PasswordSettingsInner />
    </RequireAuth>
  )
}

function PasswordSettingsInner() {
  const { changeMyPassword, toast } = useApp()
  const [oldPwd, setOldPwd] = useState('')
  const [newPwd, setNewPwd] = useState('')
  const [confirmPwd, setConfirmPwd] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const save = async () => {
    setError(null)
    if (newPwd.length < 6) {
      setError('新密码至少 6 位')
      return
    }
    if (newPwd !== confirmPwd) {
      setError('两次新密码不一样')
      return
    }
    setBusy(true)
    try {
      await changeMyPassword(oldPwd, newPwd)
      setOldPwd('')
      setNewPwd('')
      setConfirmPwd('')
      toast('密码已更新')
    } catch (err) {
      setError(err instanceof Error ? err.message : '修改失败')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <NavBar title="修改密码" back />
      <div className="page__body">
        <div className="field" style={{ marginTop: 8 }}>
          <label className="field__label" htmlFor="old">
            旧密码
          </label>
          <input
            id="old"
            className="input"
            type="password"
            value={oldPwd}
            onChange={(e) => setOldPwd(e.target.value)}
            autoComplete="current-password"
          />
        </div>
        <div className="field">
          <label className="field__label" htmlFor="new">
            新密码
          </label>
          <input
            id="new"
            className="input"
            type="password"
            value={newPwd}
            onChange={(e) => setNewPwd(e.target.value)}
            autoComplete="new-password"
            placeholder="至少 6 位"
          />
        </div>
        <div className="field">
          <label className="field__label" htmlFor="new2">
            再输一次新密码
          </label>
          <input
            id="new2"
            className="input"
            type="password"
            value={confirmPwd}
            onChange={(e) => setConfirmPwd(e.target.value)}
            autoComplete="new-password"
          />
        </div>

        {error ? <p className="error-line">{error}</p> : null}

        <button
          type="button"
          className="btn btn--primary btn--block"
          style={{ marginTop: 24 }}
          disabled={busy}
          onClick={() => void save()}
        >
          {busy ? '更新中…' : '更新密码'}
        </button>
        <p className="field__hint" style={{ marginTop: 12, textAlign: 'center' }}>
          更新后旧密码立即失效，当前设备保持登录。
        </p>
      </div>
    </>
  )
}

/* ============================================================
   外观
   ============================================================ */

export function AppearanceSettings() {
  const { toast } = useApp()
  const [theme, setTheme] = useState<ThemeMode>(getThemeMode())
  const [motion, setMotion] = useState<MotionMode>(getMotionMode())
  const [font, setFont] = useState<FontScale>(getFontScale())
  const [blur, setBlur] = useState(getGlassBlur())
  const [accent, setAccentValue] = useState(getAccent())
  const [alpha, setAlpha] = useState(getGlassAlpha())
  const [dockMode, setDockMode] = useState(getDock())
  const [refraction, setRefractionState] = useState(getRefraction())
  const [lensStatus, setLensStatusState] = useState<LensStatus>(getLensStatus())

  useEffect(() => {
    const read = () => setLensStatusState(getLensStatus())
    window.addEventListener('yacc:lens', read)
    return () => window.removeEventListener('yacc:lens', read)
  }, [])
  const [pickerOpen, setPickerOpen] = useState(false)

  const onTheme = (value: ThemeMode) => {
    setTheme(value)
    setThemeMode(value)
  }
  const onMotion = (value: MotionMode) => {
    setMotion(value)
    setMotionMode(value)
    const label =
      value === 'smooth' ? '丝滑' : value === 'performance' ? '性能优先' : '均衡'
    toast(`动效已切换为${label}`)
  }
  const onFont = (value: FontScale) => {
    setFont(value)
    setFontScale(value)
  }

  return (
    <>
      <NavBar title="外观" back />
      <Sheet open={pickerOpen} title="自定义主题色" onClose={() => setPickerOpen(false)}>
        <ColorPicker
          value={accent.startsWith('custom:') ? accent.slice(7) : '#4DBDF5'}
          onChange={(hex) => {
            const value = `custom:${hex}`
            setAccentValue(value)
            setAccent(value)
          }}
        />
      </Sheet>
      <div className="page__body">
        <section style={{ marginTop: 8 }}>
          <h2 className="field__label">深浅色</h2>
          <Segmented<ThemeMode>
            label="深浅色模式"
            value={theme}
            onChange={onTheme}
            options={[
              { value: 'system', label: '跟随系统' },
              { value: 'light', label: '浅色' },
              { value: 'dark', label: '深色' },
            ]}
          />
        </section>

        <section className="section">
          <h2 className="field__label">主题色</h2>
          <div className="accent-row">
            {ACCENTS.map((a) => (
              <button
                key={a.value}
                type="button"
                className="accent-dot"
                aria-label={a.label}
                aria-pressed={accent === a.value}
                style={{ background: a.color }}
                onClick={() => {
                  setAccentValue(a.value)
                  setAccent(a.value)
                }}
              />
            ))}
            <button
              type="button"
              className="accent-dot accent-dot--custom"
              aria-label="自定义颜色"
              onClick={() => setPickerOpen(true)}
            />
          </div>
          <p className="field__hint" style={{ marginTop: 8 }}>
            按钮、链接、选中态的强调色，会立即生效。
          </p>
        </section>

        <section className="section">
          <h2 className="field__label">界面UI样式</h2>

          <div className="row gap-2" style={{ marginBottom: 12 }}>
            {[
              ['classic', '经典'],
              ['glass', 'Liquid Glass'],
            ].map(([value, label]) => (
              <button
                key={value}
                type="button"
                className="chip"
                aria-pressed={dockMode === value}
                onClick={() => {
                  const next = value as 'classic' | 'glass'
                  setDock(next)
                  setDockMode(next)
                  if (next === 'glass' && !refraction) {
                    setRefraction(true)
                    setRefractionState(true)
                  }
                  if (next === 'glass') {
                    // 在设置页就立即开始截屏，状态马上能显示
                    void prefetchStrip(300)
                  }
                  window.dispatchEvent(new Event('yacc:dock'))
                }}
              >
                {label}
              </button>
            ))}
          </div>

          {dockMode === 'glass' ? (
            <label className="between" style={{ marginBottom: 12 }}>
              <span className="t-body">
                折射效果（实验）
                <span className="t-caption faint" style={{ marginLeft: 8 }}>
                  {lensStatus === 'ok'
                    ? '已就绪'
                    : lensStatus === 'loading'
                      ? '准备中…'
                      : lensStatus === 'fail'
                        ? '不可用（已退回普通透镜）'
                        : '等待截图（拖动底栏后生效）'}
                </span>
              </span>
              <input
                type="checkbox"
                checked={refraction}
                onChange={(e) => {
                  setRefraction(e.target.checked)
                  setRefractionState(e.target.checked)
                  if (e.target.checked) void prefetchStrip(300)
                }}
              />
            </label>
          ) : null}

          {dockMode === 'classic' ? (
          <>
          <div
            className="glass-demo"
            aria-hidden="true"
            style={{
              backdropFilter: `blur(${blur}px)`,
              WebkitBackdropFilter: `blur(${blur}px)`,
              background: `rgba(255, 255, 255, ${alpha / 100})`,
            }}
          >
            <span className="glass-demo__dot" />
            <span className="glass-demo__text">预览：模糊 {blur}px · 透明度 {alpha}%</span>
          </div>

          <div className="between" style={{ marginTop: 12 }}>
            <label className="field__label" style={{ margin: 0 }} htmlFor="glass-blur">
              模糊度
            </label>
            <span className="count">{blur}px</span>
          </div>
          <Slider
            label="毛玻璃模糊度"
            value={blur}
            min={0}
            max={MAX_BLUR}
            step={2}
            onChange={(v) => setBlur(setGlassBlur(v))}
          />

          <div className="between" style={{ marginTop: 4 }}>
            <label className="field__label" style={{ margin: 0 }} htmlFor="glass-alpha">
              透明度
            </label>
            <span className="count">{alpha}%</span>
          </div>
          <Slider
            label="毛玻璃透明度"
            value={alpha}
            min={MIN_ALPHA}
            max={MAX_ALPHA}
            step={5}
            onChange={(v) => setAlpha(setGlassAlpha(v))}
          />

          <p className="field__hint" style={{ marginTop: 8 }}>
            模糊度越高越柔和，透明度越低越能看清背后的内容。默认 {DEFAULT_BLUR}px / {DEFAULT_ALPHA}%。
          </p>
          </>
          ) : (
            <p className="field__hint">
              Liquid Glass 使用固定光学参数（模糊与折射由着色器计算），毛玻璃选项仅在经典样式下可用。
            </p>
          )}
        </section>

        <section className="section">
          <h2 className="field__label">动效</h2>
          <Segmented<MotionMode>
            label="动效强度"
            value={motion}
            onChange={onMotion}
            options={[
              { value: 'smooth', label: '丝滑' },
              { value: 'balanced', label: '均衡' },
              { value: 'performance', label: '性能' },
            ]}
          />
          <p className="field__hint" style={{ marginTop: 8 }}>
            丝滑：过渡更慢更柔和；均衡：默认手感；性能：几乎不动画，老手机更顺。
          </p>
        </section>

        <section className="section">
          <h2 className="field__label">字号</h2>
          <Segmented<string>
            label="字号大小"
            value={String(font)}
            onChange={(v) => onFont(Number(v) as FontScale)}
            options={[
              { value: '100', label: '标准' },
              { value: '112', label: '大' },
              { value: '125', label: '更大' },
            ]}
          />
          <div className="card" style={{ marginTop: 12, padding: 16 }}>
            <p className="t-body">这一行是正文，用来预览字号。</p>
            <p className="t-caption" style={{ marginTop: 4 }}>
              这是辅助说明文字。
            </p>
          </div>
        </section>
      </div>
    </>
  )
}

/* ============================================================
   版本与更新日志
   ============================================================ */

export function Version() {
  const { content } = useApp()
  const c = content!
  const latest = latestChangelog(c.changelog)
  const list = sortedChangelog(c.changelog)

  return (
    <>
      <NavBar title="版本与更新日志" back />
      <div className="page__body">
        <div style={{ marginTop: 8, textAlign: 'center' }}>
          <p style={{ fontSize: 30, fontWeight: 700, letterSpacing: -1.2 }}>yacc</p>
          <p className="t-caption" style={{ marginTop: 4 }}>
            当前版本 {latest?.version ? `v${latest.version}` : '—'}
          </p>
        </div>

        <a
          href="/apk/yacc-android.apk"
          className="btn btn--ghost btn--block"
          style={{ marginTop: 20 }}
          download
        >
          下载安卓版 App
        </a>

        <div className="list" style={{ marginTop: 20 }}>
          {list.map((cl) => (
            <div key={cl.version} className="list__row list__row--plain" style={{ display: 'block', paddingBlock: 14 }}>
              <p className="t-title3">
                {cl.version}
                <span className="t-caption faint" style={{ marginLeft: 8 }}>
                  {formatDate(cl.date)}
                </span>
              </p>
              <ul style={{ marginTop: 6 }}>
                {cl.items.map((it, i) => (
                  <li key={i} className="t-caption" style={{ lineHeight: 1.7 }}>
                    · {it}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <p className="t-tag faint" style={{ marginTop: 24, textAlign: 'center' }}>
          数据保存在这台设备上。
        </p>
      </div>
    </>
  )
}
