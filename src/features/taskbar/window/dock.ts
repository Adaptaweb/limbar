// The Dock effect on the bar (dockSpread.ts): moves the bar's items and widens its capsule as the pointer goes over it. It writes styles
// on the elements itself, outside React, and runs only while something moves: with the pointer still, or off the bar, nothing does.

import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { cancelFrame, frame, type FrameData, type MotionValue } from "motion/react";
import { createStore } from "../../../lib/store";
import { spread, type DockCell } from "../dockSpread";
import { LOOK, type Box } from "../look";
import type { BarShape } from "../model";

/** How long the size and the place take to come most of the way, ms. */
const EASE = 65, FOLLOW = 35;

interface Moved { x: number; w: number; shift: number }
/** The bar as moved now, for its glass: the capsule's ends and each item, at rest and its shift. Null at rest. */
export const dockMoved = createStore<{ left: number; right: number; items: Moved[] } | null>(null);

const shifts = new WeakMap<Element, number>();

/** An element's box as it is at rest: the Dock effect's shift of the item it is in taken back. A menu or a panel opens over this one, as the bar goes back once the pointer leaves for it. */
export function restBox(el: Element): Box {
  const r = el.getBoundingClientRect();
  let shift = 0;
  for (let e: Element | null = el; e; e = e.parentElement) shift += shifts.get(e) ?? 0;
  return { x: r.x - shift, y: r.y, w: r.width, h: r.height };
}

/** The glass's boxes where the bar draws them now: the capsule widened, each tile moved with its item. */
export function movedBoxes(shape: BarShape, boxes: Box[]): Box[] {
  const now = dockMoved.get();
  if (!now) return boxes;
  if (shape === "capsule") return boxes.map((b) => ({ ...b, x: b.x + now.left, w: b.w + now.right - now.left }));
  if (shape !== "tiles") return boxes;
  return boxes.map((b) => {
    const mid = b.x + b.w / 2, item = now.items.find((i) => mid >= i.x && mid <= i.x + i.w);
    return item ? { ...b, x: b.x + item.shift } : b;
  });
}

/** The items in a row, through the box-less spans they sit in. */
const items = (row: Element): HTMLElement[] =>
  ([...row.children] as HTMLElement[]).flatMap((el) => (el.classList.contains("contents") ? items(el) : el.offsetWidth > 0 ? [el] : []));

/**
 * Runs the effect on `bar` while `on`. `unit`: the pitch from one app to the next. `onSpread` hears when the bar starts to grow and when
 * it is back at rest, for the pointer's zone.
 */
export function useDock(bar: RefObject<HTMLElement | null>, i: { on: boolean; pointer: MotionValue<number>; unit: number; gap: number; shape: BarShape; onSpread: (on: boolean) => void }) {
  const now = useRef(i);
  now.current = i;
  const kick = useRef(() => {});
  const { on, pointer, shape } = i;
  useLayoutEffect(() => {
    const el = bar.current;
    if (!on || !el) return;
    let strength = 0, x = 0, running = false, touched = new Set<HTMLElement>();
    const set = (item: HTMLElement, shift: number) => {
      shifts.set(item, shift);
      item.style.translate = `${shift}px`;
    };
    const release = (item: HTMLElement) => {
      shifts.delete(item);
      item.style.translate = "";
      item.querySelectorAll<HTMLElement>("[data-dock-icon], [data-dock-hit]").forEach((s) => (s.style.scale = ""));
    };
    const surface = (left: number, right: number) => {
      const s = el.querySelector<HTMLElement>("[data-dock-surface]");
      if (s) Object.assign(s.style, { left: left ? `${left}px` : "", right: right ? `${-right}px` : "" });
    };
    const rest = () => {
      touched.forEach(release);
      touched = new Set();
      surface(0, 0);
      dockMoved.set(null);
    };
    const draw = () => {
      const { unit, gap } = now.current;
      const content = el.querySelector("[data-dock-row]");
      const rows = (content ? [content] : [...el.querySelectorAll("[data-zone]")]).map((row) => items(row)).filter((r) => r.length);
      // Everything is read before anything is written, so the page is laid out once a frame at most.
      const cells = rows.map((row) =>
        row.map((item): DockCell => {
          const r = restBox(item);
          return { x: r.x, w: r.w, icon: item.querySelector<HTMLElement>("[data-dock-icon]")?.offsetWidth ?? 0 };
        }),
      );
      const start = (r: number) => cells[r][0].x, end = (r: number) => cells[r].at(-1)!.x + cells[r].at(-1)!.w;
      const moved: Moved[] = [], seen = new Set<HTMLElement>();
      let left = 0, right = 0;
      rows.forEach((row, r) => {
        // Two zones share the free room between them, so they never meet.
        const room = {
          left: r ? Math.max(0, start(r) - end(r - 1) - gap) / 2 : Math.max(0, start(r) - LOOK.gap),
          right: r < rows.length - 1 ? Math.max(0, start(r + 1) - end(r) - gap) / 2 : Math.max(0, innerWidth - end(r) - LOOK.gap),
        };
        const s = spread(cells[r], x, unit, strength, room);
        if (content) ({ left, right } = s);
        row.forEach((item, n) => {
          const c = cells[r][n];
          set(item, s.shift[n]);
          moved.push({ x: c.x, w: c.w, shift: s.shift[n] });
          seen.add(item);
          if (!c.icon) return;
          item.querySelector<HTMLElement>("[data-dock-icon]")!.style.scale = String(s.scale[n]);
          // The click's area reaches to the neighbours', so none falls between two icons moved apart.
          const hit = item.querySelector<HTMLElement>("[data-dock-hit]");
          if (hit) hit.style.scale = `${(c.w + s.extra[n] + gap) / c.w} 1`;
        });
      });
      touched.forEach((item) => seen.has(item) || release(item));
      touched = seen;
      surface(left, right);
      dockMoved.set({ left, right, items: moved });
    };
    const stop = () => {
      running = false;
      cancelFrame(tick);
    };
    const tick = ({ delta }: FrameData) => {
      const to = pointer.get(), inside = Number.isFinite(to), aim = inside ? 1 : 0;
      // From rest the bar grows where the pointer came in, and goes back where it left.
      if (inside) x = strength < 0.02 ? to : x + (to - x) * (1 - Math.exp(-delta / FOLLOW));
      strength += (aim - strength) * (1 - Math.exp(-delta / EASE));
      const still = Math.abs(aim - strength) < 0.003 && (!inside || Math.abs(to - x) < 0.1);
      if (still) {
        strength = aim;
        if (inside) x = to;
        stop();
      }
      if (strength > 0) return draw();
      rest();
      now.current.onSpread(false);
    };
    const go = () => {
      if (running || (strength === 0 && !Number.isFinite(pointer.get()))) return;
      if (strength === 0) now.current.onSpread(true);
      running = true;
      frame.update(tick, true);
    };
    kick.current = go;
    const off = pointer.on("change", go);
    go();
    return () => {
      off();
      stop();
      kick.current = () => {};
      rest();
      now.current.onSpread(false);
    };
  }, [bar, on, pointer, shape]);
  // An app opened or closed under the pointer: the new row is moved too.
  useEffect(() => kick.current());
}
