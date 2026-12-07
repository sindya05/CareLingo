/**
 * DecorativeBackground — lightweight, fixed, non-interactive SVG backdrop of
 * soft healthcare + multilingual motifs (speech bubbles, mic, cross, capsule,
 * heartbeat, globe). Purely presentational: pointer-events none, low opacity,
 * aria-hidden. Renders one soft radial wash + a row of floating icons.
 */
const MOTIFS = [
  // language / speech
  <g key="chat"><path d="M4 6a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3v7a3 3 0 0 1-3 3H10l-5 4v-4H7a3 3 0 0 1-3-3Z" /></g>,
  // microphone
  <g key="mic"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M6 11a6 6 0 0 0 12 0M12 17v4" /></g>,
  // medical cross
  <g key="cross"><path d="M9.5 4h5v5.5H20v5h-5.5V20h-5v-5.5H4v-5h5.5Z" /></g>,
  // capsule (pill)
  <g key="pill"><rect x="4" y="9" width="16" height="7" rx="3.5" transform="rotate(-25 12 12)" /><path d="m9.5 8 5 8" /></g>,
  // heartbeat / pulse
  <g key="pulse"><path d="M3 12h4l2-5 4 10 2-5h6" /></g>,
  // globe (languages)
  <g key="globe"><circle cx="12" cy="12" r="8.5" /><path d="M3.5 12h17M12 3.5c2.5 2.3 3.8 5.2 3.8 8.5s-1.3 6.2-3.8 8.5c-2.5-2.3-3.8-5.2-3.8-8.5s1.3-6.2 3.8-8.5Z" /></g>,
];

export default function DecorativeBackground() {
  return (
    <div className="deco-bg" aria-hidden="true">
      <svg className="deco-wash" viewBox="0 0 1200 900" preserveAspectRatio="xMidYMid slice">
        <defs>
          <radialGradient id="dgw1" cx="20%" cy="15%" r="70%">
            <stop offset="0%" stopColor="#dbeafe" stopOpacity="0.85" />
            <stop offset="100%" stopColor="#dbeafe" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="dgw2" cx="85%" cy="90%" r="65%">
            <stop offset="0%" stopColor="#ccf3ec" stopOpacity="0.9" />
            <stop offset="100%" stopColor="#ccf3ec" stopOpacity="0" />
          </radialGradient>
        </defs>
        <rect width="1200" height="900" fill="url(#dgw1)" />
        <rect width="1200" height="900" fill="url(#dgw2)" />
      </svg>
      <div className="deco-icons">
        {MOTIFS.map((m, i) => (
          <svg
            key={i}
            className="deco-icon"
            style={{
              left: `${6 + (i % 4) * 24 + (i > 3 ? 10 : 0)}%`,
              top: i < 4 ? `${8 + i * 7}%` : `${58 + (i - 4) * 8}%`,
              animationDelay: `${i * 0.8}s`,
            }}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            {m}
          </svg>
        ))}
      </div>
    </div>
  );
}
