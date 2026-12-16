/**
 * Limbar's mark in one colour (assets/logo/limbar-mark-mono.svg): half a lime on the screen's edge with a mint leaf beside it, in the
 * text colour. Keeps upstream's name and 1024 box, so the places that draw it need no change.
 */
export function CrestMark({ size, className, viewBox = "0 0 1024 1024" }: { size: number; className?: string; viewBox?: string }) {
  return (
    <svg width={size} height={size} viewBox={viewBox} className={className} aria-hidden fill="currentColor">
      <path transform="translate(160 150) scale(2.75)" d={LIME} />
      <path transform="translate(160 150) scale(2.75)" d={LEAF} />
    </svg>
  );
}

const LIME = "M8 178A84 84 0 0 1 176 178H158A66 66 0 0 0 26 178ZM102.86 173.50L147.82 173.50A56 56 0 0 0 134.65 141.71ZM96.50 167.14L128.29 135.35A56 56 0 0 0 96.50 122.18ZM87.50 167.14L87.50 122.18A56 56 0 0 0 55.71 135.35ZM81.14 173.50L49.35 141.71A56 56 0 0 0 36.18 173.50ZM8 194H248V216H8Z";
const LEAF = "M214.0 182.2L217.4 174.8Q243.5 158.2 246.2 147.4L239.2 147.0Q252.5 129.8 251.3 118.7L244.3 118.3Q252.3 100.8 248.4 89.6L241.4 89.3Q245.5 71.6 239.6 60.3L232.6 59.9Q233.4 42.0 218.0 30.2Q201.4 40.3 200.3 58.2L193.3 57.8Q186.2 68.5 188.4 86.5L181.4 86.1Q176.4 96.9 182.5 115.1L175.5 114.7Q173.2 125.6 184.6 144.1L177.6 143.8Q179.2 154.8 203.4 174.0L206.0 181.8L211.1 84.6L215.7 72.7L219.1 85.1Z";
