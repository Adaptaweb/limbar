// The Dock effect's geometry: under the pointer the icons grow, their neighbours move aside for them and the bar widens, as macOS's Dock
// does. Pure, so node --test runs it.

import { magnify } from "./look.ts";

/** One thing on the bar at rest: its left edge and width, and the width of its icon if that grows (0 for a widget, which only moves). */
export interface DockCell { x: number; w: number; icon: number }

export interface Spread {
  /** Each icon's scale, and how far each cell moves, px. */
  scale: number[];
  shift: number[];
  /** What each cell takes at the pointer beyond its own width, px. */
  extra: number[];
  /** How far the row's left end and right end move, px: left at most 0, right at least 0. */
  left: number;
  right: number;
}

/** How much the icon under the pointer grows with the Dock effect: more than without it, as its neighbours make room. */
export const DOCK_MAGNIFY = 1.75;

/** The most a row can grow to one side, px, for icons of `size`: the curve covers five places, whose growth adds up to two and a half. */
export const dockReach = (size: number): number => Math.ceil(2.6 * (DOCK_MAGNIFY - 1) * size);

/**
 * The row with the pointer at `pointer`: the place under it stays under it, so what is pointed at at rest is what is pointed at grown.
 * `strength` 0 to 1 eases the whole in and out. `room`: how far each end may move; the row leans to the side that has some, and with too
 * little on both the icons still grow but move aside less.
 */
export function spread(cells: readonly DockCell[], pointer: number, unit: number, strength: number, room: { left: number; right: number }): Spread {
  const at = (q: number) => {
    const scale = cells.map((c) => (c.icon ? 1 + (magnify(q - (c.x + c.w / 2), unit, DOCK_MAGNIFY) - 1) * strength : 1));
    const full = cells.map((c, i) => (scale[i] - 1) * c.icon);
    const total = full.reduce((n, e) => n + e, 0), free = Math.max(0, room.left) + Math.max(0, room.right);
    const k = total > free ? free / total : 1;
    const extra = full.map((e) => e * k), sum = total * k;
    // The growth up to `x`, each cell's spread evenly over its width.
    const upTo = (x: number) => cells.reduce((n, c, i) => n + extra[i] * Math.min(1, Math.max(0, (x - c.x) / c.w)), 0);
    const left = Math.min(0, Math.max(-upTo(q), -Math.max(0, room.left)));
    const base = Math.max(-Math.max(0, room.left), Math.min(left, Math.max(0, room.right) - sum));
    return { scale, extra, sum, base, upTo };
  };
  // The place at rest that lies under the pointer once grown: the pointer itself, unless an end holds the row back.
  let low = pointer - dockReachOf(cells), high = pointer + dockReachOf(cells);
  let now = at(pointer);
  if (Math.abs(now.upTo(pointer) + now.base) > 0.01) {
    for (let i = 0; i < 16; i++) {
      const q = (low + high) / 2;
      now = at(q);
      if (q + now.upTo(q) + now.base > pointer) high = q;
      else low = q;
    }
  }
  const { scale, extra, sum, base, upTo } = now;
  return { scale, extra, shift: cells.map((c) => base + upTo(c.x + c.w / 2)), left: base, right: base + sum };
}

const dockReachOf = (cells: readonly DockCell[]) => dockReach(Math.max(0, ...cells.map((c) => c.icon)));
