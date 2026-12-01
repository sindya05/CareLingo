export default function Logo({ size = 34, light = false }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden="true">
      <rect x="2" y="2" width="44" height="44" rx="14" fill={light ? "rgba(255,255,255,0.16)" : "url(#cl-g)"} />
      <path
        d="M24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.6 0 6.8 1.6 9 4.1l-4.3 3.4A6.5 6.5 0 0 0 24 17.5 6.5 6.5 0 1 0 28.7 28l4.3 3.4A12 12 0 0 1 24 36Z"
        fill={light ? "#fff" : "#ffffff"}
        transform="translate(3.5 0) scale(0.92)"
      />
      <path
        d="M33 15c1.7 2.4 1.7 5.6 0 8M37.5 12c2.9 4 2.9 10 0 14"
        stroke={light ? "rgba(255,255,255,0.9)" : "#a7f3d0"}
        strokeWidth="2.6"
        strokeLinecap="round"
        fill="none"
      />
      <defs>
        <linearGradient id="cl-g" x1="2" y1="2" x2="46" y2="46">
          <stop stopColor="#0d9488" />
          <stop offset="1" stopColor="#2563eb" />
        </linearGradient>
      </defs>
    </svg>
  );
}
