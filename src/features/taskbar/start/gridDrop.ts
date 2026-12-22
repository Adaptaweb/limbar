// Where a pin dragged over the Start menu's grid would land. Pure, so it runs under the tests; the drag is window/StartDrag.tsx.

export interface Cell {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** `at`: the index it goes before, the count for the end. `over`: the cell whose middle holds the pointer. */
export interface GridDrop {
  at: number;
  over: number | null;
}

/** The place for a pointer at `x`, `y` over `cells`, laid out in rows in reading order (`rtl` from the right); null without any. */
export function gridDrop(cells: readonly Cell[], x: number, y: number, rtl: boolean): GridDrop | null {
  if (!cells.length) return null;
  // The last row that starts above the pointer, or the first one; under the last row it goes to the end.
  const last = cells[cells.length - 1];
  if (y > last.y + last.h) return { at: cells.length, over: null };
  const top = cells.reduce((t, c) => (c.y <= y && c.y > t ? c.y : t), cells[0].y);
  // The places are rounded one by one, so a row's tops can differ a little.
  const inRow = (c: Cell) => Math.abs(c.y - top) < c.h / 2;
  const first = cells.findIndex(inRow);
  const row = cells.filter(inRow);
  const before = row.filter((c) => (rtl ? c.x + c.w / 2 > x : c.x + c.w / 2 < x)).length;
  const inside = row.findIndex((c) => x >= c.x + c.w / 4 && x <= c.x + (3 * c.w) / 4 && y >= c.y + c.h / 8 && y <= c.y + (7 * c.h) / 8);
  return { at: first + before, over: inside < 0 ? null : first + inside };
}

/** The place the dragged one takes while the others make way: `at` counts them with it at `pos`, where it is now. */
export const placeFor = (at: number, pos: number): number => (at > pos ? at - 1 : at);

/** `keys` with the one at `from` moved to `to`. */
export function moved(keys: readonly string[], from: number, to: number): string[] {
  const rest = keys.filter((_, i) => i !== from);
  rest.splice(to, 0, keys[from]);
  return rest;
}
