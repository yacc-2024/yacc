import { useEffect, useRef, useState } from 'react'
import { Sheet } from './ui'

/**
 * 通用图片裁剪：
 * - 双指开合缩放
 * - 单指拖动位置
 * - 桌面端可以用下面的滑杆缩放
 *
 * 头像用 1:1，书架封面用 3:4。
 */
export function ImageCropper({
  file,
  title,
  aspect = 1,
  viewWidth = 260,
  outputWidth = 256,
  focusY = 0.5,
  round = false,
  maxBytes = 300_000,
  onCancel,
  onConfirm,
}: {
  file: File | null
  title: string
  aspect?: number
  viewWidth?: number
  outputWidth?: number
  /** 初始画面重点偏上/偏下，0.5 居中 */
  focusY?: number
  round?: boolean
  maxBytes?: number
  onCancel: () => void
  onConfirm: (dataUrl: string) => void
}) {
  const viewHeight = Math.round(viewWidth / aspect)
  const [src, setSrc] = useState<string | null>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [zoom, setZoom] = useState(1)
  const [offset, setOffset] = useState({ x: 0, y: 0 })
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(false)

  const imgRef = useRef<HTMLImageElement | null>(null)
  const dragRef = useRef<{ x: number; y: number } | null>(null)
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const pinch = useRef<{
    distance: number
    zoom: number
    midX: number
    midY: number
    offsetX: number
    offsetY: number
  } | null>(null)

  useEffect(() => {
    if (!file) {
      setSrc(null)
      setSize({ w: 0, h: 0 })
      setFailed(false)
      return
    }
    if (file.size > 12 * 1024 * 1024) {
      setFailed(true)
      return
    }
    const url = URL.createObjectURL(file)
    const probe = new Image()
    let alive = true
    probe.onload = () => {
      if (!alive) return
      setSize({ w: probe.naturalWidth, h: probe.naturalHeight })
      setSrc(url)
      setFailed(false)
      setZoom(1)
      // 默认把画面重点放在偏上位置，人物头像不会总被裁到下巴
      const base = Math.max(viewWidth / probe.naturalWidth, viewHeight / probe.naturalHeight)
      const imgH = probe.naturalHeight * base
      setOffset({ x: 0, y: (viewHeight - imgH) * (0.5 - focusY) })
    }
    probe.onerror = () => {
      if (!alive) return
      setFailed(true)
      setSrc(null)
    }
    probe.src = url
    return () => {
      alive = false
      URL.revokeObjectURL(url)
    }
  }, [file, viewWidth, viewHeight, focusY])

  const scaleFor = (nextZoom: number) => {
    if (!size.w || !size.h) return 1
    return Math.max(viewWidth / size.w, viewHeight / size.h) * nextZoom
  }

  const clampOffset = (x: number, y: number, nextZoom = zoom) => {
    const scale = scaleFor(nextZoom)
    const imageW = size.w * scale
    const imageH = size.h * scale
    const maxX = Math.max(0, (imageW - viewWidth) / 2)
    const maxY = Math.max(0, (imageH - viewHeight) / 2)
    return {
      x: Math.min(maxX, Math.max(-maxX, x)),
      y: Math.min(maxY, Math.max(-maxY, y)),
    }
  }

  const changeZoom = (next: number, anchor?: { x: number; y: number }) => {
    const clamped = Math.min(4, Math.max(1, next))
    setZoom(clamped)
    setOffset((prev) => {
      let x = prev.x
      let y = prev.y
      if (anchor) {
        // 以双指中心为锚点缩放，手感更接近系统相册
        const ratio = clamped / zoom
        x = anchor.x - (anchor.x - prev.x) * ratio
        y = anchor.y - (anchor.y - prev.y) * ratio
      }
      return clampOffset(x, y, clamped)
    })
  }

  const pointerDistance = () => {
    const list = [...pointers.current.values()]
    if (list.length < 2) return 0
    return Math.hypot(list[0].x - list[1].x, list[0].y - list[1].y)
  }

  const pointerMid = () => {
    const list = [...pointers.current.values()]
    if (list.length < 2) return { x: 0, y: 0 }
    return {
      x: (list[0].x + list[1].x) / 2,
      y: (list[0].y + list[1].y) / 2,
    }
  }

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (busy) return
    const target = event.currentTarget
    target.setPointerCapture?.(event.pointerId)
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY })

    if (pointers.current.size === 1) {
      dragRef.current = {
        x: event.clientX - offset.x,
        y: event.clientY - offset.y,
      }
    } else if (pointers.current.size === 2) {
      dragRef.current = null
      const distance = pointerDistance()
      const mid = pointerMid()
      pinch.current = {
        distance,
        zoom,
        midX: mid.x,
        midY: mid.y,
        offsetX: offset.x,
        offsetY: offset.y,
      }
    }
  }

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(event.pointerId)) return
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY })

    if (pointers.current.size >= 2) {
      if (!pinch.current) {
        const distance = pointerDistance()
        const mid = pointerMid()
        pinch.current = {
          distance,
          zoom,
          midX: mid.x,
          midY: mid.y,
          offsetX: offset.x,
          offsetY: offset.y,
        }
        return
      }
      const distance = pointerDistance()
      const mid = pointerMid()
      const start = pinch.current
      if (start.distance < 4) return
      const nextZoom = Math.min(4, Math.max(1, (start.zoom * distance) / start.distance))
      setZoom(nextZoom)
      const next = clampOffset(
        start.offsetX + (mid.x - start.midX),
        start.offsetY + (mid.y - start.midY),
        nextZoom,
      )
      setOffset(next)
      return
    }

    if (!dragRef.current || busy) return
    setOffset(
      clampOffset(
        event.clientX - dragRef.current.x,
        event.clientY - dragRef.current.y,
      ),
    )
  }

  const releasePointer = (event: React.PointerEvent<HTMLDivElement>) => {
    pointers.current.delete(event.pointerId)
    if (pointers.current.size < 2) pinch.current = null
    if (pointers.current.size === 1) {
      const [remaining] = [...pointers.current.values()]
      dragRef.current = {
        x: remaining.x - offset.x,
        y: remaining.y - offset.y,
      }
    } else {
      dragRef.current = null
    }
  }

  const reset = () => {
    setZoom(1)
    setOffset({ x: 0, y: 0 })
  }

  const confirm = () => {
    const img = imgRef.current
    if (!img || !size.w || !size.h) return
    setBusy(true)
    try {
      const outputHeight = Math.round(outputWidth / aspect)
      const canvas = document.createElement('canvas')
      canvas.width = outputWidth
      canvas.height = outputHeight
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error('浏览器不支持图片处理')
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, outputWidth, outputHeight)

      const k = outputWidth / viewWidth
      const scale = scaleFor(zoom)
      ctx.save()
      ctx.translate(outputWidth / 2 + offset.x * k, outputHeight / 2 + offset.y * k)
      ctx.scale(scale * k, scale * k)
      ctx.drawImage(img, -size.w / 2, -size.h / 2, size.w, size.h)
      ctx.restore()

      let quality = 0.86
      let data = canvas.toDataURL('image/jpeg', quality)
      while (data.length > maxBytes && quality > 0.4) {
        quality -= 0.08
        data = canvas.toDataURL('image/jpeg', quality)
      }
      onConfirm(data)
    } catch {
      setBusy(false)
    }
  }

  return (
    <Sheet
      open={!!file}
      title={title}
      onClose={onCancel}
      footer={
        <>
          <button type="button" className="btn btn--ghost" onClick={onCancel} disabled={busy}>
            取消
          </button>
          <button
            type="button"
            className="btn btn--primary"
            onClick={confirm}
            disabled={busy || !src || failed}
          >
            {busy ? '处理中…' : '用这张'}
          </button>
        </>
      }
    >
      <p className="t-caption faint" style={{ marginBottom: 12, lineHeight: 1.7 }}>
        双指开合放大缩小，单指拖动调整位置；电脑上也可以用下面的滑杆缩放。
      </p>

      <div
        className={`cropper${round ? '' : ' cropper--cover'}`}
        style={{ width: viewWidth, height: viewHeight }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={releasePointer}
        onPointerCancel={releasePointer}
      >
        {src ? (
          <img
            ref={imgRef}
            src={src}
            alt="待裁剪的图片"
            draggable={false}
            style={{
              position: 'absolute',
              left: '50%',
              top: '50%',
              width: size.w || 'auto',
              height: size.h || 'auto',
              maxWidth: 'none',
              maxHeight: 'none',
              transform: `translate(calc(-50% + ${offset.x}px), calc(-50% + ${offset.y}px)) scale(${scaleFor(zoom)})`,
              transformOrigin: 'center',
              touchAction: 'none',
              userSelect: 'none',
              pointerEvents: 'none',
            }}
          />
        ) : null}
        {failed ? <p className="cropper__error">这张图片读不出来，换一张试试</p> : null}
        <span
          className={`cropper__ring${round ? '' : ' cropper__ring--square'}`}
          aria-hidden="true"
        />
      </div>

      <div className="cropper__controls">
        <input
          className="range"
          type="range"
          min={1}
          max={4}
          step={0.02}
          value={zoom}
          aria-label="缩放"
          onChange={(e) => changeZoom(Number(e.target.value))}
        />
        <button type="button" className="linklike" onClick={reset}>
          重置
        </button>
      </div>
    </Sheet>
  )
}
