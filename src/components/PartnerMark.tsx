/** 合作伙伴徽章：六边金属金环 + 留白 Y 字 + 底部生出的麦穗 */
export function PartnerMark({ size = 28 }: { size?: number }) {
  return (
    <svg viewBox="0 0 48 48" width={size} height={size} aria-hidden="true" className="partner-mark">
      <defs>
        <linearGradient id="pm-ring" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fff6d8" />
          <stop offset="0.18" stopColor="#e8c46a" />
          <stop offset="0.34" stopColor="#b98f2e" />
          <stop offset="0.52" stopColor="#ffe9a8" />
          <stop offset="0.72" stopColor="#c79a34" />
          <stop offset="1" stopColor="#8f6a1e" />
        </linearGradient>
        <linearGradient id="pm-core" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#3d2c0d" />
          <stop offset="1" stopColor="#1d1504" />
        </linearGradient>
        <linearGradient id="pm-wheat" x1="0" y1="1" x2="0" y2="0">
          <stop offset="0" stopColor="#c9982f" />
          <stop offset="1" stopColor="#ffe6a2" />
        </linearGradient>
        <linearGradient id="pm-y" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fff8e2" />
          <stop offset="0.5" stopColor="#f0cd77" />
          <stop offset="1" stopColor="#c3962f" />
        </linearGradient>
      </defs>

      {/* 六边金属环（三道刻线） */}
      <path d="M24 2.4 42.8 13.2v21.6L24 45.6 5.2 34.8V13.2Z" fill="url(#pm-ring)" />
      <path
        d="M24 2.4 42.8 13.2v21.6L24 45.6 5.2 34.8V13.2Z"
        fill="none"
        stroke="#7a5a16"
        strokeOpacity="0.55"
        strokeWidth="0.7"
      />
      <path
        d="M24 4.6 40.9 14.4v19.2L24 43.4 7.1 33.6V14.4Z"
        fill="none"
        stroke="#fff3cf"
        strokeOpacity="0.5"
        strokeWidth="0.55"
      />
      <path
        d="M24 7.4 38.5 15.7v16.6L24 40.6 9.5 32.3V15.7Z"
        fill="none"
        stroke="#6d4f12"
        strokeOpacity="0.5"
        strokeWidth="0.7"
      />

      {/* 深色内芯（留白区） */}
      <path d="M24 9 37.2 16.6v14.8L24 39 10.8 31.4V16.6Z" fill="url(#pm-core)" />

      {/* 麦穗：自下方中央向两侧上方生长，完全位于环内 */}
      <path
        d="M24 34.6c-3.4-2.2-6.6-6-8-11.4"
        stroke="url(#pm-wheat)"
        strokeWidth="1.3"
        fill="none"
        strokeLinecap="round"
      />
      <path
        d="M24 34.6c3.4-2.2 6.6-6 8-11.4"
        stroke="url(#pm-wheat)"
        strokeWidth="1.3"
        fill="none"
        strokeLinecap="round"
      />

      {/* 左麦粒：每节内外各一粒 */}
      <ellipse cx="20.4" cy="31.6" rx="1.15" ry="2.2" fill="url(#pm-wheat)" transform="rotate(-52 20.4 31.6)" />
      <ellipse cx="22.2" cy="32.6" rx="1.1" ry="2.1" fill="url(#pm-wheat)" transform="rotate(-10 22.2 32.6)" />
      <ellipse cx="18.5" cy="28.9" rx="1.15" ry="2.2" fill="url(#pm-wheat)" transform="rotate(-42 18.5 28.9)" />
      <ellipse cx="20.2" cy="29.8" rx="1.1" ry="2.1" fill="url(#pm-wheat)" transform="rotate(-4 20.2 29.8)" />
      <ellipse cx="17.2" cy="26.1" rx="1.15" ry="2.2" fill="url(#pm-wheat)" transform="rotate(-34 17.2 26.1)" />
      <ellipse cx="18.8" cy="26.8" rx="1.05" ry="2" fill="url(#pm-wheat)" transform="rotate(2 18.8 26.8)" />
      <ellipse cx="16.4" cy="23.3" rx="1.1" ry="2.1" fill="url(#pm-wheat)" transform="rotate(-26 16.4 23.3)" />
      <ellipse cx="17.9" cy="23.9" rx="1" ry="1.9" fill="url(#pm-wheat)" transform="rotate(6 17.9 23.9)" />

      {/* 右麦粒：镜像 */}
      <ellipse cx="27.6" cy="31.6" rx="1.15" ry="2.2" fill="url(#pm-wheat)" transform="rotate(52 27.6 31.6)" />
      <ellipse cx="25.8" cy="32.6" rx="1.1" ry="2.1" fill="url(#pm-wheat)" transform="rotate(10 25.8 32.6)" />
      <ellipse cx="29.5" cy="28.9" rx="1.15" ry="2.2" fill="url(#pm-wheat)" transform="rotate(42 29.5 28.9)" />
      <ellipse cx="27.8" cy="29.8" rx="1.1" ry="2.1" fill="url(#pm-wheat)" transform="rotate(4 27.8 29.8)" />
      <ellipse cx="30.8" cy="26.1" rx="1.15" ry="2.2" fill="url(#pm-wheat)" transform="rotate(34 30.8 26.1)" />
      <ellipse cx="29.2" cy="26.8" rx="1.05" ry="2" fill="url(#pm-wheat)" transform="rotate(-2 29.2 26.8)" />
      <ellipse cx="31.6" cy="23.3" rx="1.1" ry="2.1" fill="url(#pm-wheat)" transform="rotate(26 31.6 23.3)" />
      <ellipse cx="30.1" cy="23.9" rx="1" ry="1.9" fill="url(#pm-wheat)" transform="rotate(-6 30.1 23.9)" />

      {/* Y 字：横向舒展，四周留白 */}
      <path
        d="M17.6 16.6h4.5L24 21.9l1.9-5.3h4.5l-4.1 8.6v4.6h-4.6v-4.6Z"
        fill="url(#pm-y)"
      />
    </svg>
  )
}
