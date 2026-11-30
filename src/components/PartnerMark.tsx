/** 合作伙伴徽章：金色盾形 + 内部星徽 */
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
        <linearGradient id="pm-gold" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffe9a8" />
          <stop offset="0.5" stopColor="#e3b452" />
          <stop offset="1" stopColor="#a97c1f" />
        </linearGradient>
      </defs>
      <path
        d="M24 3.5 41.5 11v14.6c0 9-7.6 16.2-17.5 19-9.9-2.8-17.5-10-17.5-19V11Z"
        fill="url(#pm-gold)"
        stroke="rgba(120,88,20,0.45)"
        strokeWidth="1"
      />
      <path
        d="M24 21.5 25.9 26l4.9.5-3.6 3.2 1 4.8-4.2-2.4-4.2 2.4 1-4.8-3.6-3.2 4.9-.5Z"
        fill="#2b1f06"
      />
    </svg>
  )
}
