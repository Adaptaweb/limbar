/** Limbar’s living desktop in the text colour, scaled to the original 1024-unit box. */
export function CrestMark({ size, className, viewBox = "0 0 1024 1024" }: { size: number; className?: string; viewBox?: string }) {
  return (
    <svg width={size} height={size} viewBox={viewBox} className={className} aria-hidden fill="currentColor">
      <g transform="scale(4)">
        <circle cx="170" cy="96" r="30" />
        <rect x="94" y="28" width="68" height="18" rx="9" />
        <path d="M20 172C70 120 120 128 170 166C196 148 218 146 236 150V180H20Z" />
        <path fillRule="evenodd" d="M59 190H197A15 15 0 0 1 197 220H59A15 15 0 0 1 59 190ZM106 198A7 7 0 1 0 106 212A7 7 0 1 0 106 198ZM128 198A7 7 0 1 0 128 212A7 7 0 1 0 128 198ZM150 198A7 7 0 1 0 150 212A7 7 0 1 0 150 198Z" />
      </g>
    </svg>
  );
}
