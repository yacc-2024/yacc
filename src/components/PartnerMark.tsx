/** 合作伙伴徽章：六边金属金环 + Y 字 + 麦穗（纯手绘矢量） */
export function PartnerMark({ size = 28 }: { size?: number }) {
  return (
    <svg
      viewBox="0 0 48 48"
      width={size}
      height={size}
      aria-hidden="true"
      className="partner-mark"
    >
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
          <stop offset="1" stopColor="#1f1605" />
        </linearGradient>
        <linearGradient id="pm-grain" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffeab0" />
          <stop offset="1" stopColor="#c9982f" />
        </linearGradient>
      </defs>

      {/* 六边金属环 */}
      <path d="M24 2.4 42.8 13.2v21.6L24 45.6 5.2 34.8V13.2Z" fill="url(#pm-ring)" />
      {/* 环上的金属刻线 */}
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
        strokeOpacity="0.55"
        strokeWidth="0.55"
      />
      <path
        d="M24 7.2 38.6 15.6v16.8L24 40.8 9.4 32.4V15.6Z"
        fill="none"
        stroke="#6d4f12"
        strokeOpacity="0.5"
        strokeWidth="0.7"
      />

      {/* 深色内芯 */}
      <path d="M24 8.4 37.8 16.4v15.2L24 39.6 10.2 31.6V16.4Z" fill="url(#pm-core)" />

      {/* 左侧麦穗：茎 + 四粒麦粒 */}
      <path
        d="M16.6 20.4c-2.9 4.3-2.2 9.5 1.6 13"
        stroke="url(#pm-grain)"
        strokeWidth="1.5"
        fill="none"
        strokeLinecap="round"
      />
      <ellipse cx="14.6" cy="22.4" rx="1.5" ry="2.7" fill="url(#pm-grain)" transform="rotate(-28 14.6 22.4)" />
      <ellipse cx="13.5" cy="26" rx="1.5" ry="2.7" fill="url(#pm-grain)" transform="rotate(-18 13.5 26)" />
      <ellipse cx="13.9" cy="29.8" rx="1.5" ry="2.7" fill="url(#pm-grain)" transform="rotate(-8 13.9 29.8)" />
      <ellipse cx="15.8" cy="33" rx="1.4" ry="2.5" fill="url(#pm-grain)" transform="rotate(6 15.8 33)" />

      {/* 右侧麦穗 */}
      <path
        d="M31.4 20.4c2.9 4.3 2.2 9.5-1.6 13"
        stroke="url(#pm-grain)"
        strokeWidth="1.5"
        fill="none"
        strokeLinecap="round"
      />
      <ellipse cx="33.4" cy="22.4" rx="1.5" ry="2.7" fill="url(#pm-grain)" transform="rotate(28 33.4 22.4)" />
      <ellipse cx="34.5" cy="26" rx="1.5" ry="2.7" fill="url(#pm-grain)" transform="rotate(18 34.5 26)" />
      <ellipse cx="34.1" cy="29.8" rx="1.5" ry="2.7" fill="url(#pm-grain)" transform="rotate(8 34.1 29.8)" />
      <ellipse cx="32.2" cy="33" rx="1.4" ry="2.5" fill="url(#pm-grain)" transform="rotate(-6 32.2 33)" />

      {/* Y 字：完整字符 */}
      <path
        d="M14.9 14.2h5.5L24 21.4l3.6-7.2h5.5l-6.4 11.9v9.9h-5.4v-9.9Z"
        fill="url(#pm-ring)"
      />
    </svg>
  )
}
