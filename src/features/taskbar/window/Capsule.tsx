import { useLayoutEffect, useRef, type CSSProperties, type ReactNode, type RefObject } from "react";
import { animate, motion, useMotionValue, useReducedMotion } from "motion/react";
import { springs } from "../../../design/motion";

/** The capsule: as wide as its buttons, springing to a new width when one comes or goes (at once with reduced motion). `style` is its surface's, a layer of its own that the Dock effect widens past the buttons' places (dock.ts). */
export function Capsule({ ref, height, style, gap, children }: { ref?: RefObject<HTMLDivElement | null>; height: number; style: CSSProperties; gap: number; children: ReactNode }) {
  const content = useRef<HTMLDivElement>(null);
  // A motion value set from the observer: Motion's first change after mount would not spring through `animate`.
  const width = useMotionValue(0);
  const reduced = useReducedMotion() === true;
  useLayoutEffect(() => {
    const el = content.current!;
    // The first width before the first paint, at once.
    width.jump(el.offsetWidth);
    const observer = new ResizeObserver(() => {
      if (reduced) width.jump(el.offsetWidth);
      else animate(width, el.offsetWidth, springs.glide);
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
      width.stop();
    };
  }, [width, reduced]);
  return (
    // Not clipped, so the names show above it: while it springs wider, a new button stands past its edge for a moment.
    <motion.div ref={ref} className="relative flex justify-center self-center text-label" style={{ height, width }}>
      <span aria-hidden data-dock-surface className="absolute inset-0" style={style} />
      <div ref={content} data-dock-row className="relative flex shrink-0 px-1" style={{ gap }}>
        {children}
      </div>
    </motion.div>
  );
}
