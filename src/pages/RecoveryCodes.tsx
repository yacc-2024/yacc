import { useCallback, useEffect, useState } from 'react'
import { RequireAuth } from '../components/guards'
import { NavBar, Sheet, useConfirm } from '../components/ui'
import { useApp } from '../state/AppContext'
import { api } from '../lib/api'
import { Icon } from '../components/Icon'

export function RecoveryCodes() {
  return (
    <RequireAuth>
      <RecoveryCodesInner />
    </RequireAuth>
  )
}

function RecoveryCodesInner() {
  const { toast } = useApp()
  const confirm = useConfirm()
  const [remaining, setRemaining] = useState<number | null>(null)
  const [codes, setCodes] = useState<string[]>([])
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try {
      const res = await api.recoveryCodeStatus()
      setRemaining(res.remaining)
    } catch (err) {
      toast(err instanceof Error ? err.message : '加载失败', 'error')
    }
  }, [toast])

  useEffect(() => {
    void load()
  }, [load])

  const generate = async () => {
    if ((remaining ?? 0) > 0) {
      const ok = await confirm({
        title: '重新生成恢复码？',
        message: '旧恢复码会立即失效，已经保存的旧码将无法使用。',
        confirmText: '重新生成',
        danger: true,
      })
      if (!ok) return
    }
    setBusy(true)
    try {
      const res = await api.generateRecoveryCodes()
      setCodes(res.codes)
      setRemaining(res.codes.length)
      setOpen(true)
    } catch (err) {
      toast(err instanceof Error ? err.message : '生成失败', 'error')
    } finally {
      setBusy(false)
    }
  }

  const copy = async () => {
    const text = codes.join('\n')
    try {
      await navigator.clipboard.writeText(text)
      toast('恢复码已复制')
    } catch {
      toast('复制失败，请手动选择', 'error')
    }
  }

  const download = () => {
    const text = [
      'YACC 恢复码',
      '每组只能使用一次，请离线保存。',
      '',
      ...codes,
      '',
      `生成时间：${new Date().toLocaleString()}`,
    ].join('\n')
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'yacc-recovery-codes.txt'
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  return (
    <>
      <NavBar title="恢复码" back />
      <div className="page__body">
        <div className="card" style={{ marginTop: 12, padding: 18 }}>
          <div className="row gap-2" style={{ alignItems: 'center' }}>
            <span className="account-penalty__icon">
              <Icon name="lock" size={18} />
            </span>
            <div className="grow">
              <p className="t-title3">忘记密码时的备用钥匙</p>
              <p className="t-caption faint" style={{ marginTop: 4, lineHeight: 1.65 }}>
                生成 8 组一次性恢复码。忘记密码、又无法用已登录设备重置时，用其中一组即可找回账号。
              </p>
            </div>
          </div>
        </div>

        <div className="list" style={{ marginTop: 18 }}>
          <div className="list__row">
            <span className="grow">
              <span className="list__title">当前可用</span>
              <span className="list__sub">
                {remaining === null ? '读取中…' : remaining > 0 ? `${remaining} 组未使用` : '还没有恢复码'}
              </span>
            </span>
            <span className={`msg-status${remaining ? ' msg-status--sent' : ''}`}>
              {remaining ? '已启用' : '未设置'}
            </span>
          </div>
        </div>

        <button
          type="button"
          className="btn btn--primary btn--block"
          style={{ marginTop: 20 }}
          disabled={busy}
          onClick={() => void generate()}
        >
          {busy ? '生成中…' : remaining ? '重新生成恢复码' : '生成恢复码'}
        </button>

        <p className="t-tag faint" style={{ marginTop: 14, lineHeight: 1.7 }}>
          恢复码只会显示一次。请保存在离线位置，不要发给别人。
          重新生成后，之前保存的恢复码会全部失效。
        </p>
      </div>

      <Sheet
        open={open}
        title="请保存你的恢复码"
        onClose={() => setOpen(false)}
        footer={
          <>
            <button type="button" className="btn btn--ghost" onClick={() => void copy()}>
              复制全部
            </button>
            <button type="button" className="btn btn--primary" onClick={download}>
              下载 TXT
            </button>
          </>
        }
      >
        <p className="t-caption faint" style={{ lineHeight: 1.7 }}>
          关闭后不会再显示。每组只能用一次；如果泄露，请立即重新生成。
        </p>
        <div className="recovery-code-list">
          {codes.map((code, index) => (
            <div key={code} className="recovery-code">
              <span className="t-tag faint">{String(index + 1).padStart(2, '0')}</span>
              <span className="t-num">{code}</span>
            </div>
          ))}
        </div>
      </Sheet>
    </>
  )
}
