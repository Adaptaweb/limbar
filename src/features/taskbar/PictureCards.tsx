import { useRef, type ReactNode } from "react";
import { arrowStep } from "../../ui/radioKeys";

/**
 * Cards with a picture over their name, larger than StyleCards' drawings, for choices the picture explains by itself. A radio group: Tab
 * reaches the chosen card, arrows move and pick. It is a row to the settings' search, found by `label`.
 */
export function PictureCards<T extends string>({ label, value, options, onChange, height, min }: {
  label: string;
  value: T;
  options: { value: T; label: string; hint?: string; preview: ReactNode }[];
  onChange: (v: T) => void;
  /** The picture's height, px. */
  height: number;
  /** The least width of a card, px: as many stand side by side as fit. */
  min: number;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  return (
    <div data-row className="relative p-3 roomy:rounded-[16px]">
      <span data-row-label aria-hidden className="sr-only">{label}</span>
      <div role="radiogroup" aria-label={label} className="grid gap-2" style={{ gridTemplateColumns: `repeat(auto-fit, minmax(min(${min}px, 100%), 1fr))` }}>
        {options.map((o, i) => {
          const active = o.value === value;
          return (
            <button
              key={o.value}
              ref={(el) => void (refs.current[i] = el)}
              role="radio"
              aria-checked={active}
              title={o.hint}
              tabIndex={active ? 0 : -1}
              onClick={() => onChange(o.value)}
              onKeyDown={(e) => {
                const step = arrowStep(e.key, getComputedStyle(e.currentTarget).direction === "rtl");
                if (!step) return;
                e.preventDefault();
                const j = (i + step + options.length) % options.length;
                onChange(options[j].value);
                refs.current[j]?.focus();
              }}
              className={`pressable flex min-w-0 flex-col overflow-hidden rounded-[12px] outline-offset-2 outline-label transition-colors duration-150 focus-visible:outline-2 material:rounded-[16px] ${
                active ? "bg-secondary-container text-on-secondary-container ring-2 ring-label material:ring-primary" : "bg-fill-1 text-label-2 hover:bg-fill-2 hover:text-label"
              }`}
            >
              <span aria-hidden dir="ltr" className="flex w-full items-center justify-center overflow-hidden" style={{ height }}>
                {o.preview}
              </span>
              <span className="flex min-h-8 w-full flex-1 items-center justify-center bg-fill-1 px-2 py-1 text-center text-footnote font-semibold">{o.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
