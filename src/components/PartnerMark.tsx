/** 合作伙伴徽章：六边金环 + 麦穗环抱 + Y 字徽记（纯手绘矢量） */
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
          <stop offset="0" stopColor="#fff0c4" />
          <stop offset="0.45" stopColor="#e6be62" />
          <stop offset="1" stopColor="#b0862c" />
        </linearGradient>
        <linearGradient id="pm-core" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#3a2a0c" />
          <stop offset="1" stopColor="#241a06" />
        </linearGradient>
        <linearGradient id="pm-leaf" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffe6a6" />
          <stop offset="1" stopColor="#c99a3c" />
        </linearGradient>
      </defs>

      {/* 六边金环 */}
      <path
        d="M24 2.6 42.6 13.3v21.4L24 45.4 5.4 34.7V13.3Z"
        fill="url(#pm-ring)"
      />
      {/* 内芯 */}
      <path
        d="M24 6.6 38.9 15.2v17.6L24 41.4 9.1 32.8V15.2Z"
        fill="url(#pm-core)"
      />
      {/* 左右麦穗：三段叶片 */}
      <path
        d="M14.2 20.6c-2 4.6-.2 9.3 4.2 11.9"
        stroke="url(#pm-leaf)"
        strokeWidth="2.1"
        fill="none"
        strokeLinecap="round"
      />
      <path
        d="M33.8 20.6c2 4.6.2 9.3-4.2 11.9"
        stroke="url(#pm-leaf)"
        strokeWidth="2.1"
        fill="none"
        strokeLinecap="round"
      />
      <path
        d="M12.6 23.4 10.4 22.2M13.4 27.2 10.9 27M15.6 30.6 13.8 32"
        stroke="url(#pm-leaf)"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <path
        d="M35.4 23.4 37.6 22.2M34.6 27.2 37.1 27M32.4 30.6 34.2 32"
        stroke="url(#pm-leaf)"
        strokeWidth="1.6"
        strokeLinecap="round"
      />

      {/* Y 字徽记 */}
      <path
        d="M16.8 15.2 24 24.6l7.2-9.4"
        stroke="url(#pm-ring)"
        strokeWidth="3.2"
        fill="none"
        strokeLinecap="butt"
        strokeLinejoin="round"
      />
      <path
        d="M24 24.6v9.6"
        stroke="url(#pm-ring)"
        strokeWidth="3.2"
        strokeLinecap="butt"
      />
    </svg>
  )
}
