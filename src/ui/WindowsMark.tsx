/** The Windows mark in one colour: four equal squares with a gap of a twelfth of the side, in the text colour. */
export function WindowsMark({ size, className }: { size: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 12 12" className={className} aria-hidden fill="currentColor">
      <rect x="0" y="0" width="5.5" height="5.5" />
      <rect x="6.5" y="0" width="5.5" height="5.5" />
      <rect x="0" y="6.5" width="5.5" height="5.5" />
      <rect x="6.5" y="6.5" width="5.5" height="5.5" />
    </svg>
  );
}

/** One square of the rounded mark: round at the mark's own corner, barely so at the others. */
const ROUND_SQUARE = "M1.9 0H5.3a.35.35 0 0 1 .35.35V5.3a.35.35 0 0 1-.35.35H.35A.35.35 0 0 1 0 5.3V1.9A1.9 1.9 0 0 1 1.9 0Z";

/** The Windows mark with round outer corners, its four squares closer together. */
export function RoundWindowsMark({ size, className }: { size: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 12 12" className={className} aria-hidden fill="currentColor">
      {[0, 90, 180, 270].map((turn) => (
        <path key={turn} d={ROUND_SQUARE} transform={`rotate(${turn} 6 6)`} />
      ))}
    </svg>
  );
}
