import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { Icon } from '../components/Icon'
import { useApp } from '../state/AppContext'
import { api, ApiError } from '../lib/api'

type Mode = 'login' | 'register' | 'admin'

export function Login() {
  const { signIn, signUp, createAdmin, toast, toggleFavorite, secureCrypto, adoptToken } = useApp()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const location = useLocation()
  const initial = params.get('mode')
  const [mode, setMode] = useState<Mode>(
    initial === 'register' ? 'register' : initial === 'admin' ? 'admin' : 'login',
  )
  const [name, setName] = useState(params.get('name') ?? '')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [invite, setInvite] = useState('')
  const [adminCode, setAdminCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [ended, setEnded] = useState(false)
  const [pending, setPending] = useState('')
  const [pendingState, setPendingState] = useState<'pending' | 'denied' | 'expired'>('pending')
  const secure = secureCrypto

  useEffect(() => {
    if (!pending) return
    let alive = true
    const timer = window.setInterval(async () => {
      try {
        const res = await api.requestStatus(pending)
        if (!alive) return
        if (res.status === 'approved' && res.token) {
          window.clearInterval(timer)
          await adoptToken(res.token)
          await finish()
        } else if (res.status === 'denied' || res.status === 'expired') {
          window.clearInterval(timer)
          setPendingState(res.status)
        }
      } catch {
        /* 网络抖动继续等 */
      }
    }, 1500)
    return () => {
      alive = false
      window.clearInterval(timer)
    }
  }, [pending, adoptToken, finish])

  useEffect(() => {
    try {
      if (localStorage.getItem('yacc:session-ended') === '1') {
        localStorage.removeItem('yacc:session-ended')
        setEnded(true)
      }
    } catch {
      /* 忽略 */
    }
  }, [])

  const state = (location.state ?? {}) as {
    from?: string
    favorite?: { type: 'episode' | 'extra'; id: string }
  }

  const subtitle = useMemo(() => {
    if (mode === 'admin') return '输入激活口令，把当前设备设为管理端。'
    if (mode === 'register') return '输入认证密钥，成为认证访客。'
    return '用你的账号登录。'
  }, [mode])

  async function finish() {
    if (state.favorite) {
      await toggleFavorite(state.favorite.type, state.favorite.id)
      toast('已收藏')
    }
    navigate(state.from ?? '/', { replace: true })
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setBusy(true)
    try {
      if (mode === 'admin') {
        if (password !== confirm) throw new Error('两次密码不一样')
        const keys = await createAdmin(name, password, adminCode.trim())
        toast(keys.length ? `管理员已就绪，生成 ${keys.length} 个初始密钥` : '管理员已就绪')
      } else if (mode === 'register') {
        if (password !== confirm) throw new Error('两次密码不一样')
        await signUp(invite, name, password)
        toast('欢迎加入')
      } else {
        await signIn(name, password)
      }
      await finish()
    } catch (err) {
      // 另一台设备正在使用：转成「申请同时登录」
      const data = err instanceof ApiError ? (err.data as { code?: string; requestId?: string } | null) : null
      if (err instanceof ApiError && err.status === 409 && data?.code === 'need_authorize') {
        setPending(data.requestId ?? '')
        setError(null)
        return
      }
      const message = err instanceof Error ? err.message : '出错了，再试一次'
      if (mode === 'admin' && message.includes('已经存在管理员')) {
        setMode('login')
        setName(name)
        setPassword('')
        setError('管理员已经建好了，请用账号密码登录')
        return
      }
      setError(message)
    } finally {
      setBusy(false)
    }
  }

  const switchMode = (next: Mode) => {
    setMode(next)
    setError(null)
  }

  const submitLabel =
    mode === 'admin' ? '激活管理端' : mode === 'register' ? '加入剧组' : '登录'

  return (
    <div className="auth">
      <Link to="/" className="auth__brand">
        yacc
      </Link>
      <p className="auth__sub">{subtitle}</p>

      {ended ? (
        <div className="banner" style={{ marginTop: 14 }} role="status">
          <Icon name="info" size={16} />
          <span className="grow">
            上次的登录已失效：可能是太久没登录，或者账号在别的设备上登录了。
          </span>
        </div>
      ) : null}

      {mode !== 'admin' ? (
        <div className="seg" style={{ marginTop: 22 }} role="tablist" aria-label="切换模式">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'login'}
            className="seg__item"
            onClick={() => switchMode('login')}
          >
            登录
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'register'}
            className="seg__item"
            onClick={() => switchMode('register')}
          >
            注册
          </button>
        </div>
      ) : (
        <>
          <p
            className="t-caption"
            style={{ marginTop: 22, color: 'var(--accent)', fontWeight: 600 }}
          >
            管理员激活
          </p>
          <p className="t-caption faint" style={{ marginTop: 6, lineHeight: 1.6 }}>
            这一页用于首次激活管理端。
          </p>
        </>
      )}

      {pending ? (
        <div className="auth__form">
          <div className="card" style={{ padding: 18 }}>
            <p className="t-body" style={{ fontWeight: 600 }}>
              这台设备还没有获得登录授权
            </p>
            <p className="t-caption faint" style={{ marginTop: 6, lineHeight: 1.7 }}>
              {pendingState === 'pending'
                ? '已经向正在使用这个账号的设备发送申请。打开那台设备，在「我的 → 账号设置 → 设备管理」里选择「同时登录」或「单机登录」，这里就会自动登录。'
                : pendingState === 'denied'
                  ? '另一台设备拒绝了这次登录。'
                  : '申请超时了，重新试一次吧。'}
            </p>
            <p className="t-caption faint" style={{ marginTop: 8, lineHeight: 1.7 }}>
              批准一次之后，这台设备会被记住，下次登录不再需要申请。
            </p>
            {pendingState === 'pending' ? (
              <p className="t-caption" style={{ marginTop: 12, color: 'var(--accent)' }}>
                等待授权中…
              </p>
            ) : null}
          </div>

          <button
            type="button"
            className="btn btn--ghost btn--block"
            style={{ marginTop: 8 }}
            onClick={() => {
              setPending('')
              setPendingState('pending')
            }}
          >
            {pendingState === 'pending' ? '取消申请' : '重新登录'}
          </button>
        </div>
      ) : (
      <form className="auth__form" onSubmit={(e) => void submit(e)}>
        {mode === 'admin' ? (
          <div className="field" style={{ marginTop: 0 }}>
            <label className="field__label" htmlFor="admin-code">
              激活码
            </label>
            <input
              id="admin-code"
              className="input"
              value={adminCode}
              onChange={(e) => setAdminCode(e.target.value)}
              autoComplete="off"
              placeholder="激活口令"
            />
          </div>
        ) : null}

        {mode === 'register' ? (
          <div className="field" style={{ marginTop: 0 }}>
            <label className="field__label" htmlFor="invite">
              认证密钥
            </label>
            <input
              id="invite"
              className="input"
              value={invite}
              onChange={(e) => setInvite(e.target.value)}
              autoComplete="off"
              placeholder="激活账号的密钥"
            />
            <p className="field__hint">
              没有密钥也能注册，但只能浏览，不能评论。
            </p>
          </div>
        ) : null}

        <div className="field">
          <label className="field__label" htmlFor="name">
            昵称
          </label>
          <input
            id="name"
            className="input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoComplete="username"
            placeholder="2–12 个字符"
          />
        </div>

        <div className="field">
          <label className="field__label" htmlFor="password">
            密码
          </label>
          <input
            id="password"
            className="input"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            placeholder="至少 6 位"
          />
          {mode === 'login' ? (
            <p className="field__hint" style={{ textAlign: 'right' }}>
              <Link to="/forgot-password">忘记密码？</Link>
            </p>
          ) : null}
        </div>

        {mode !== 'login' ? (
          <div className="field">
            <label className="field__label" htmlFor="confirm">
              确认密码
            </label>
            <input
              id="confirm"
              className="input"
              type="password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              autoComplete="new-password"
            />
          </div>
        ) : null}

        {error ? <p className="error-line">{error}</p> : null}

        <button
          type="submit"
          className="btn btn--primary btn--block"
          style={{ marginTop: 20 }}
          disabled={busy}
        >
          {busy ? '处理中…' : submitLabel}
        </button>
      </form>
      )}

      <p className="auth__legal">
        注册即表示同意
        <Link to="/legal/terms">《用户服务协议》</Link>
        ，并已阅读
        <Link to="/legal/privacy">《隐私政策》</Link>
        。书架发布前还会单独确认原创协议和隐私政策。
      </p>

      {mode === 'admin' ? (
        <p className="auth__switch">
          <button type="button" onClick={() => switchMode('login')}>
            返回登录
          </button>
        </p>
      ) : null}

      {!secure ? (
        <p className="t-tag faint" style={{ marginTop: 14, lineHeight: 1.7 }}>
          当前是用 http 打开的：浏览器在这种地址下禁用了安全哈希，
          已自动切换为兼容计算（登录会慢半秒）。换到 https 打开会自动恢复。
        </p>
      ) : null}

      <p className="auth__foot">
        无法自行找回？可以联系管理员重置。
      </p>
    </div>
  )
}
