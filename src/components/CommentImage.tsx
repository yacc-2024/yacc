import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { fileToDataUrl } from '../lib/imageFile'
import { useApp } from '../state/AppContext'

/** 评论图片：小图预览，点击后全屏查看。 */
export function CommentImage({ src }: { src?: string | null }) {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])
  if (!src) return null
  return (
    <>
      <button
        type="button"
        className="comment-image"
        aria-label="查看评论图片"
        onClick={() => setOpen(true)}
      >
        <img src={src} alt="评论图片" loading="lazy" />
      </button>
      {open
        ? createPortal(
            <div
              className="image-lightbox"
              role="dialog"
              aria-modal="true"
              aria-label="评论图片"
              onClick={() => setOpen(false)}
            >
              <button
                type="button"
                className="image-lightbox__close"
                aria-label="关闭图片"
                onClick={() => setOpen(false)}
              >
                ✕
              </button>
              <img src={src} alt="评论图片" onClick={(event) => event.stopPropagation()} />
            </div>,
            document.body,
          )
        : null}
    </>
  )
}

/** 评论输入区的单图选择器，图片会先压缩成 data URL。 */
export function CommentImagePicker({
  value,
  onChange,
}: {
  value: string | null
  onChange: (value: string | null) => void
}) {
  const { toast } = useApp()
  const ref = useRef<HTMLInputElement | null>(null)
  const [busy, setBusy] = useState(false)

  const pick = async (files: FileList | null) => {
    const file = files?.[0]
    if (!file) return
    setBusy(true)
    try {
      const data = await fileToDataUrl(file)
      onChange(data)
    } catch (err) {
      toast(err instanceof Error ? err.message : '图片处理失败', 'error')
    } finally {
      setBusy(false)
      if (ref.current) ref.current.value = ''
    }
  }

  return (
    <div className="comment-image-picker">
      {value ? (
        <span className="comment-image-draft">
          <img src={value} alt="待发送图片" />
          <button
            type="button"
            aria-label="移除图片"
            onClick={() => onChange(null)}
          >
            ✕
          </button>
        </span>
      ) : null}
      <button
        type="button"
        className="chip"
        disabled={busy}
        onClick={() => ref.current?.click()}
      >
        {busy ? '处理中…' : value ? '换一张' : '加图片'}
      </button>
      <input
        ref={ref}
        type="file"
        accept="image/*"
        hidden
        onChange={(event) => void pick(event.target.files)}
      />
    </div>
  )
}
