import { useMemo, useState } from 'react'
import { NavBar } from '../components/ui'
import { useApp } from '../state/AppContext'
import {
  applyScreenScale,
  autoScreenScale,
  detectLegacyMode,
  getLegacyMode,
  getScreenScaleMode,
  isSeewoLike,
  resolveScreenScale,
  SCALE_OPTIONS,
  setLegacyMode,
  setScreenScaleMode,
  type ScreenScaleMode,
} from '../lib/display'

function support(feature: string): string {
  try {
    return CSS.supports(feature) ? '支持' : '不支持'
  } catch {
    return '未知'
  }
}

export function DeviceCheck() {
  const { toast } = useApp()
  const [scale, setScale] = useState<ScreenScaleMode>(getScreenScaleMode())
  const [legacy, setLegacy] = useState(getLegacyMode())

  const info = useMemo(() => {
    if (typeof window === 'undefined') return ''
    const vv = window.visualViewport
    return [
      `UA: ${navigator.userAgent}`,
      `平台: ${navigator.platform}`,
      `屏幕: ${screen.width} × ${screen.height}`,
      `视口: ${window.innerWidth} × ${window.innerHeight}`,
      `外框: ${window.outerWidth} × ${window.outerHeight}`,
      `DPR: ${window.devicePixelRatio}`,
      `visualViewport: ${vv ? `${Math.round(vv.width)} × ${Math.round(vv.height)} @${vv.scale}` : '无'}`,
      `触摸点: ${navigator.maxTouchPoints}`,
      `希沃特征: ${isSeewoLike() ? '是' : '否'}`,
      `自动缩放: ${autoScreenScale()}`,
      `当前缩放: ${resolveScreenScale()}`,
      `颜色混合: ${support('color: color-mix(in srgb, red 50%, blue)')}`,
      `毛玻璃: ${support('backdrop-filter: blur(1px)')}`,
    ].join('\n')
  }, [])

  const apply = () => {
    setScreenScaleMode(scale)
    setLegacyMode(legacy)
    applyScreenScale(scale)
    toast('显示设置已保存，正在刷新')
    window.setTimeout(() => window.location.reload(), 300)
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(info)
      toast('设备信息已复制')
    } catch {
      toast('复制失败，可以截图发给维护人员', 'error')
    }
  }

  return (
    <>
      <NavBar title="显示适配" back />
      <div className="page__body">
        <p className="t-caption faint" style={{ lineHeight: 1.7 }}>
          如果页面在希沃白板等大屏设备上缩在角落或字太小，可以在这里调整。先选「自动」，
          不合适再逐档试 125%–300%，每次应用都会刷新页面。
        </p>

        <section className="section">
          <h2 className="field__label">界面缩放</h2>
          <div className="chips" style={{ marginTop: 8 }}>
            {SCALE_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                className="chip"
                aria-pressed={scale === option.value}
                onClick={() => setScale(option.value)}
              >
                {option.label}
              </button>
            ))}
          </div>
          <p className="field__hint" style={{ marginTop: 8 }}>
            自动模式只在 Android / 希沃大屏且视口比例明显异常时放大，普通手机和电脑不会变。
            如果手动放大后出现右边被裁掉，说明这台设备不需要缩放，选回 100% 即可。
            如果放得太大没法操作，可以在地址栏打开 <code>?scale=100</code> 恢复。
          </p>
        </section>

        <section className="section">
          <h2 className="field__label">性能模式</h2>
          <div className="chips" style={{ marginTop: 8 }}>
            {(
              [
                ['auto', '自动'],
                ['on', '开启'],
                ['off', '关闭'],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                className="chip"
                aria-pressed={legacy === value}
                onClick={() => setLegacy(value)}
              >
                {label}
              </button>
            ))}
          </div>
          <p className="field__hint" style={{ marginTop: 8 }}>
            性能模式会关闭毛玻璃、阴影和大部分动画，适合老设备或卡顿的白板。
            当前自动判断：{detectLegacyMode() ? '会开启' : '不会开启'}。
          </p>
        </section>

        <button type="button" className="btn btn--primary btn--block" onClick={apply}>
          应用并刷新
        </button>

        <section className="section">
          <div className="between">
            <h2 className="field__label">设备信息</h2>
            <button type="button" className="linklike" onClick={() => void copy()}>
              复制
            </button>
          </div>
          <pre className="device-info">{info}</pre>
        </section>
      </div>
    </>
  )
}
