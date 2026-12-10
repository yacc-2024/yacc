import { useState } from 'react'
import { useApp } from '../state/AppContext'
import { api, type ReportTargetType } from '../lib/api'
import { Icon } from './Icon'
import { Sheet } from './ui'

const REASONS = [
  '抄袭 / 洗稿',
  '未经授权搬运',
  '色情低俗',
  '暴力或霸凌',
  '广告诈骗',
  '泄露隐私',
  '人身攻击',
  '其他',
]

export function ReportButton({
  targetType,
  targetId,
  authorId,
  className = 'linklike',
  label = '举报',
}: {
  targetType: ReportTargetType
  targetId: string
  authorId?: string | null
  className?: string
  label?: string
}) {
  const { account, toast } = useApp()
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [detail, setDetail] = useState('')
  const [busy, setBusy] = useState(false)

  if (authorId && account?.id === authorId) return null

  const submit = async () => {
    if (!account) {
      toast('登录后才能举报', 'error')
      return
    }
    if (!reason) {
      toast('请选择举报原因', 'error')
      return
    }
    setBusy(true)
    try {
      await api.report({ targetType, targetId, reason, detail })
      toast('已提交举报，管理员会尽快处理')
      setOpen(false)
      setReason('')
      setDetail('')
    } catch (err) {
      toast(err instanceof Error ? err.message : '举报失败', 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <button
        type="button"
        className={className}
        onClick={() => {
          if (!account) {
            toast('登录后才能举报', 'error')
            return
          }
          setOpen(true)
        }}
      >
        {className === 'reader__tool' ? <Icon name="info" size={17} /> : null}
        {label}
      </button>

      <Sheet
        open={open}
        title="举报内容"
        onClose={() => setOpen(false)}
        footer={
          <>
            <button type="button" className="btn btn--ghost" onClick={() => setOpen(false)}>
              取消
            </button>
            <button
              type="button"
              className="btn btn--primary"
              disabled={busy || !reason}
              onClick={() => void submit()}
            >
              {busy ? '提交中…' : '提交举报'}
            </button>
          </>
        }
      >
        <div className="report-form">
          <p className="t-caption faint" style={{ lineHeight: 1.7 }}>
            请选择最符合的原因。恶意举报、重复举报可能会被限制使用举报功能。
          </p>
          <div className="chips" style={{ marginTop: 12 }}>
            {REASONS.map((item) => (
              <button
                key={item}
                type="button"
                className="chip"
                aria-pressed={reason === item}
                onClick={() => setReason(item)}
              >
                {item}
              </button>
            ))}
          </div>
          <div className="field" style={{ marginTop: 16 }}>
            <label className="field__label" htmlFor="report-detail">
              补充说明（可选）
            </label>
            <textarea
              id="report-detail"
              className="textarea"
              rows={4}
              maxLength={800}
              value={detail}
              placeholder="可以写清楚是哪一章、哪一段，或对应的原创作品链接。"
              onChange={(e) => setDetail(e.target.value)}
            />
          </div>
        </div>
      </Sheet>
    </>
  )
}
