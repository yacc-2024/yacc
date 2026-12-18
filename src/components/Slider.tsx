import { useRef } from 'react'

/**
 * 自定义滑块：
 * - 按住轨道拖动
 * - 先用水平位移判断，再接管手势；上下滑动交给设置面板滚动
 */
export function Slider({
  value,
  min,
  max,
  step = 1,
  onChange,
  label,
}: {
  value: number
  min: number
  max: number
  step?: number
  onChange: (value: number) => void
  label: string
}) {
  const trackRef = useRef<HTMLDivElement>(null)
  const drag = useRef<{
    pointerId: number
    startX: number
    startY: number
    active: boolean
  } | null>(null)

  const setFromX = (clientX: number) => {
    const el = trackRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width))
    const raw = min + ratio * (max - min)
    const snapped = Math.round(raw / step) * step
    onChange(Math.min(max, Math.max(min, snapped)))
  }

  const percent = ((value - min) / (max - min)) * 100

  return (
    <div
      className="slider"
      ref={trackRef}
      onPointerDown={(e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return
        drag.current = {
          pointerId: e.pointerId,
          startX: e.clientX,
          startY: e.clientY,
          active: false,
        }
      }}
      onPointerMove={(e) => {
        const current = drag.current
        if (!current || current.pointerId !== e.pointerId) return
        const dx = e.clientX - current.startX
        const dy = e.clientY - current.startY
        if (!current.active) {
          // 上下滑动是滚动设置面板，不把手指按在字号上当成拖动
          if (Math.abs(dy) > 6 && Math.abs(dy) > Math.abs(dx)) {
            drag.current = null
            return
          }
          if (Math.abs(dx) <= 6) return
          current.active = true
          e.currentTarget.setPointerCapture(e.pointerId)
        }
        setFromX(e.clientX)
      }}
      onPointerUp={(e) => {
        const current = drag.current
        drag.current = null
        if (!current || current.pointerId !== e.pointerId) return
        // 没移动的点击仍可点到轨道定位；有移动时已经实时更新过
        if (!current.active) setFromX(e.clientX)
      }}
      onPointerCancel={() => {
        drag.current = null
      }}
    >
      <input
        className="slider__input"
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-label={label}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <span className="slider__rail" />
      <span className="slider__fill" style={{ width: `${percent}%` }} />
      <span className="slider__knob" style={{ left: `${percent}%` }} />
    </div>
  )
}
