import { useEffect, useRef, useState } from 'react'
import { captureStrip, getPrefetchedStrip, setLensStatus, type Strip } from '../lib/lens'

const VS = 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}'
const FS = `precision highp float;
uniform sampler2D uTex;
uniform vec2 uSize;   // 画布 CSS 尺寸
uniform vec2 uCentre; // 透镜中心（画布坐标）
uniform vec2 uRadius; // 透镜半宽半高
uniform vec2 uOrigin; // 画布左上角在视口中的位置
uniform vec2 uStrip;  // 纹理覆盖的视口范围：top, height
uniform vec2 uView;   // 视口尺寸
uniform float uDpr, uGrow;
float sdPill(vec2 p, vec2 hs, float r){ vec2 q=abs(p)-hs+r; return length(max(q,0.))+min(max(q.x,q.y),0.)-r; }
vec3 sampleAt(vec2 p){
  vec2 v = p + uOrigin;                 // 视口坐标
  vec2 uv = vec2(v.x/uView.x, (v.y - uStrip.x)/uStrip.y);
  return texture2D(uTex, clamp(uv, 0., 1.)).rgb;
}
void main(){
  vec2 p = vec2(gl_FragCoord.x, uSize.y*uDpr - gl_FragCoord.y)/uDpr;
  float rad = min(uRadius.x, uRadius.y);
  float d = sdPill(p-uCentre, uRadius, rad);
  if (d > 0.7) { gl_FragColor = vec4(0.); return; }
  vec2 e = vec2(.5, 0.);
  vec2 n = normalize(vec2(
    sdPill(p+e.xy-uCentre, uRadius, rad)-sdPill(p-e.xy-uCentre, uRadius, rad),
    sdPill(p+e.yx-uCentre, uRadius, rad)-sdPill(p-e.yx-uCentre, uRadius, rad)
  )+1e-6);
  float t = clamp(-d/(rad*0.6), 0., 1.);
  float k = pow(1.-t, 2.0);
  vec2 q = uCentre + (p-uCentre)/mix(1.0, 1.28, uGrow);
  vec2 off = -n*k*9.0*uGrow;
  vec2 ca  = -n*k*1.6*uGrow;
  vec3 col = vec3(sampleAt(q+off+ca).r, sampleAt(q+off).g, sampleAt(q+off-ca).b);
  col = col*1.08 + 0.02;
  float rim = 1.-smoothstep(0., 1.8, -d);
  float lt = clamp(dot(n, normalize(vec2(-0.5,-1.))), 0., 1.);
  col = mix(col, vec3(1.), rim*(0.35+0.5*lt));
  gl_FragColor = vec4(col, 1.);
}`

export interface LensGeometry {
  /** 画布坐标（CSS px）下的透镜中心与半宽半高 */
  cx: number
  cy: number
  hw: number
  hh: number
  grow: number
}

/** 液态玻璃透镜：用底栏附近的截屏做真实折射，失败时什么都不画 */
export function LensCanvas({
  geoRef,
  active,
  originRef,
}: {
  geoRef: React.MutableRefObject<LensGeometry | null>
  active: boolean
  originRef: React.MutableRefObject<{ x: number; y: number }>
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [failed, setFailed] = useState(false)
  const glRef = useRef<WebGLRenderingContext | null>(null)
  const texRef = useRef<WebGLTexture | null>(null)
  const stripRef = useRef<Strip | null>(null)
  const U = useRef<Record<string, WebGLUniformLocation | null>>({})
  const [ready, setReady] = useState(false)

  // 空闲时截一条底栏附近的画面，按下时直接用
  useEffect(() => {
    let cancelled = false
    const grab = async () => {
      if (stripRef.current) return
      const cached = getPrefetchedStrip()
      if (cached) {
        stripRef.current = cached
        setLensStatus('ok')
        return
      }
      const strip = await captureStrip(300)
      if (!cancelled && strip) stripRef.current = strip
    }
    const t = window.setTimeout(() => void grab(), 1200)
    return () => {
      cancelled = true
      window.clearTimeout(t)
    }
  }, [])

  useEffect(() => {
    const cv = canvasRef.current
    if (!cv) return
    const gl = cv.getContext('webgl', { alpha: true, premultipliedAlpha: false, antialias: false })
    if (!gl) {
      setLensStatus('fail')
      setFailed(true)
      return
    }
    const mk = (type: number, src: string) => {
      const o = gl.createShader(type)!
      gl.shaderSource(o, src)
      gl.compileShader(o)
      return o
    }
    const p = gl.createProgram()!
    gl.attachShader(p, mk(gl.VERTEX_SHADER, VS))
    gl.attachShader(p, mk(gl.FRAGMENT_SHADER, FS))
    gl.linkProgram(p)
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      setLensStatus('fail')
      setFailed(true)
      return
    }
    gl.useProgram(p)
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
    const a = gl.getAttribLocation(p, 'a')
    gl.enableVertexAttribArray(a)
    gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0)
    for (const n of ['uTex', 'uSize', 'uCentre', 'uRadius', 'uOrigin', 'uStrip', 'uView', 'uDpr', 'uGrow']) {
      U.current[n] = gl.getUniformLocation(p, n)
    }
    glRef.current = gl
    setReady(true)
  }, [])

  useEffect(() => {
    if (!ready || failed) return
    let raf = 0
    const loop = () => {
      const cv = canvasRef.current
      const gl = glRef.current
      const geo = geoRef.current
      const strip = stripRef.current
      if (cv && gl && geo && strip && geo.grow > 0.02) {
        const w = cv.clientWidth
        const h = cv.clientHeight
        const dpr = Math.min(2, window.devicePixelRatio || 1)
        if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
          cv.width = Math.round(w * dpr)
          cv.height = Math.round(h * dpr)
        }
        if (!texRef.current) {
          const t = gl.createTexture()
          gl.bindTexture(gl.TEXTURE_2D, t)
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, strip.canvas)
          texRef.current = t
        }
        gl.viewport(0, 0, cv.width, cv.height)
        gl.clearColor(0, 0, 0, 0)
        gl.clear(gl.COLOR_BUFFER_BIT)
        gl.activeTexture(gl.TEXTURE0)
        gl.bindTexture(gl.TEXTURE_2D, texRef.current)
        gl.uniform1i(U.current.uTex!, 0)
        gl.uniform1f(U.current.uDpr!, dpr)
        gl.uniform2f(U.current.uSize!, w, h)
        gl.uniform2f(U.current.uCentre!, geo.cx, geo.cy)
        gl.uniform2f(U.current.uRadius!, geo.hw, geo.hh)
        gl.uniform2f(U.current.uOrigin!, originRef.current.x, originRef.current.y)
        gl.uniform2f(U.current.uStrip!, strip.top, strip.height)
        gl.uniform2f(U.current.uView!, window.innerWidth, window.innerHeight)
        gl.uniform1f(U.current.uGrow!, Math.max(0, Math.min(1, geo.grow)))
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
      } else if (cv && gl) {
        gl.clearColor(0, 0, 0, 0)
        gl.clear(gl.COLOR_BUFFER_BIT)
      }
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [ready, failed, geoRef, originRef, active])

  if (failed) return null
  return <canvas ref={canvasRef} className="dock-lens-gl" aria-hidden="true" />
}
