/** Vertical pitch, own goal at the bottom. Chalk lines drawn to FIFA proportions (68 × 105). */
export function PitchMarkings() {
  return (
    <svg viewBox="0 0 68 105" preserveAspectRatio="none" className="absolute inset-0 h-full w-full" aria-hidden>
      <g fill="none" stroke="var(--chalk)" strokeWidth="0.35">
        <rect x="1.5" y="1.5" width="65" height="102" />
        <line x1="1.5" y1="52.5" x2="66.5" y2="52.5" />
        <circle cx="34" cy="52.5" r="9.15" />
        <rect x="13.84" y="1.5" width="40.32" height="16.5" />
        <rect x="24.84" y="1.5" width="18.32" height="5.5" />
        <rect x="13.84" y="87" width="40.32" height="16.5" />
        <rect x="24.84" y="98" width="18.32" height="5.5" />
        <path d="M26.7 18 A9.15 9.15 0 0 0 41.3 18" />
        <path d="M26.7 87 A9.15 9.15 0 0 1 41.3 87" />
      </g>
      <g fill="var(--chalk)">
        <circle cx="34" cy="52.5" r="0.5" />
        <circle cx="34" cy="12.5" r="0.4" />
        <circle cx="34" cy="92.5" r="0.4" />
      </g>
    </svg>
  );
}

export const pitchSurface: React.CSSProperties = {
  backgroundColor: "var(--pitch-a)",
  backgroundImage: "repeating-linear-gradient(180deg, var(--pitch-a) 0 6.25%, var(--pitch-b) 6.25% 12.5%)",
};
