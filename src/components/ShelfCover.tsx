import { useEffect, useId, useState } from 'react'

const PALETTES: Array<[string, string, string]> = [
  ['#9db8ae', '#4d6b63', '#2f4740'],
  ['#c7a67f', '#8a6644', '#5b3f28'],
  ['#a9a9c4', '#5f6087', '#3a3b58'],
  ['#d0b3a8', '#9a6d60', '#67443b'],
  ['#a7b9c9', '#5b7487', '#36505f'],
  ['#c9c29a', '#858044', '#54502a'],
  ['#b6a9c4', '#74618b', '#493a5c'],
  ['#a9c3b0', '#557a61', '#34513f'],
]

function hashOf(text: string): number {
  let h = 0
  for (let i = 0; i < text.length; i += 1) h = (h * 31 + text.charCodeAt(i)) >>> 0
  return h
}

/** 把书名切成两行，最多每行 8 个字 */
function titleLines(title: string): string[] {
  const clean = (title || '无题').trim()
  if (clean.length <= 8) return [clean]
  return [clean.slice(0, 8), clean.slice(8, 16)]
}

/**
 * 零存储封面：根据书名生成确定性的渐变 SVG。
 * 同一个书名每次都是一个样子，不需要上传图片。
 */
export function ShelfCover({
  title,
  seed,
  src,
  className = '',
}: {
  title: string
  seed?: string | null
  src?: string | null
  className?: string
}) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '')
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    setFailed(false)
  }, [src])

  if (src && !failed) {
    return (
      <img
        className={`shelf-cover ${className}`.trim()}
        src={src}
        alt={`《${title}》封面`}
        loading="lazy"
        onError={() => setFailed(true)}
      />
    )
  }

  const h = hashOf(`${seed ?? ''}|${title}`)
  const [light, mid, dark] = PALETTES[h % PALETTES.length]
  const lines = titleLines(title)
  const fontSize = lines.length > 1 ? 30 : 36

  return (
    <svg
      className={`shelf-cover ${className}`.trim()}
      viewBox="0 0 300 400"
      role="img"
      aria-label={`《${title}》封面`}
      preserveAspectRatio="xMidYMid slice"
    >
      <defs>
        <linearGradient id={`shelf-g-${uid}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={light} />
          <stop offset="58%" stopColor={mid} />
          <stop offset="100%" stopColor={dark} />
        </linearGradient>
        <radialGradient id={`shelf-r-${uid}`} cx="0.22" cy="0.12" r="0.9">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.38" />
          <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="300" height="400" fill={`url(#shelf-g-${uid})`} />
      <rect width="300" height="400" fill={`url(#shelf-r-${uid})`} />
      <circle cx={248 - (h % 60)} cy={64 + (h % 40)} r="92" fill="#ffffff" opacity="0.06" />
      <circle cx={68 + (h % 40)} cy={330 - (h % 30)} r="64" fill="#000000" opacity="0.06" />
      <path
        d={`M0 ${300 + (h % 24)} C 90 ${276 + (h % 30)}, 210 ${318 - (h % 26)}, 300 ${
          288 + (h % 18)
        } L300 400 L0 400 Z`}
        fill="#ffffff"
        opacity="0.05"
      />
      <line x1="26" y1="52" x2="70" y2="52" stroke="#ffffff" strokeOpacity="0.55" strokeWidth="2" />
      <text x="26" y="44" fill="#ffffff" fillOpacity="0.75" fontSize="13" letterSpacing="3">
        YACC · 书架
      </text>
      {lines.map((line, i) => (
        <text
          key={i}
          x="26"
          y={220 + i * 44}
          fill="#ffffff"
          fontSize={fontSize}
          fontWeight="700"
          letterSpacing="1"
          style={{ fontFamily: 'var(--font)' }}
        >
          {line}
        </text>
      ))}
      {lines.length === 1 && title.length > 8 ? (
        <text x="26" y="264" fill="#ffffff" fillOpacity="0.8" fontSize="18">
          {title.slice(8, 20)}
        </text>
      ) : null}
    </svg>
  )
}
