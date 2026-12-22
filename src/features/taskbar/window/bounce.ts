// The bounce of an app's icon as it opens, as in macOS's Dock (launchBounce.ts says when). One Web Animation per app, on a span of its
// own inside the button, so nothing else that moves the icon writes the same property; it ends at the end of a bounce, never in the air.

import { useCallback, useEffect, useRef, type RefObject } from "react";
import { arrived, before, bouncer, type Before } from "../launchBounce";
import type { BarButton, BarEdge } from "../model";

/** One bounce and the short rest on the bar after it, ms, and the longest an app is waited for: one that opens to the tray shows no window. */
const BOUNCE = 640, LONGEST = 8000;

type Heard = { start: (id: string, reuse: boolean) => void; stop: (id: string) => void };
let bar: Heard | null = null;
/** App `id` is being started, from the bar, a panel over it or Start; with `reuse` an open one only comes forward, and does not bounce. */
export const launching = (id: string, reuse = false): void => bar?.start(id, reuse);
/** It did not start. */
export const launchFailed = (id: string): void => bar?.stop(id);

/** Bounces the icons of the apps that open while `on`. `buttons`: every app's; `shown`: those with a button on the bar, in `elements`. */
export function useLaunchBounce(i: { on: boolean; buttons: BarButton[]; shown: BarButton[]; active: number | null; elements: RefObject<Map<string, HTMLElement>>; size: number; edge: BarEdge }) {
  const now = useRef(i);
  now.current = i;
  const running = useRef(new Map<string, { was: Before; move: Animation; timer: number }>());
  const stop = useCallback((id: string) => {
    const r = running.current.get(id);
    if (!r) return;
    running.current.delete(id);
    window.clearTimeout(r.timer);
    r.move.effect?.updateTiming({ iterations: Math.floor(r.move.effect.getComputedTiming().currentIteration ?? 0) + 1 });
  }, []);
  const { on } = i;
  useEffect(() => {
    if (!on) return;
    const start = (id: string, reuse: boolean) => {
      const { buttons, shown, active, elements, size, edge } = now.current;
      const was = before(buttons, id, active), key = bouncer(shown, id);
      const icon = key !== null && elements.current.get(key)?.querySelector<HTMLElement>("[data-bounce]");
      if (!icon || running.current.has(id) || (reuse && was.count)) return;
      const up = `0 ${edge === "top" ? "" : "-"}${Math.round(size * 0.6)}px`;
      // Thrown up and falling back: slower towards the top, faster towards the bar.
      const move = icon.animate(
        [
          { translate: "0 0", easing: "cubic-bezier(0.2, 0.65, 0.4, 1)" },
          { translate: up, offset: 0.45, easing: "cubic-bezier(0.6, 0, 0.8, 0.35)" },
          { translate: "0 0", offset: 0.9 },
          { translate: "0 0" },
        ],
        { duration: BOUNCE, iterations: Infinity },
      );
      running.current.set(id, { was, move, timer: window.setTimeout(() => stop(id), LONGEST) });
    };
    const mine: Heard = { start, stop };
    bar = mine;
    return () => {
      if (bar === mine) bar = null;
      for (const r of running.current.values()) {
        window.clearTimeout(r.timer);
        r.move.cancel();
      }
      running.current.clear();
    };
  }, [on, stop]);
  useEffect(() => {
    for (const [id, r] of running.current) if (arrived(i.buttons, id, i.active, r.was)) stop(id);
  });
}
