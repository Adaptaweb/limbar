import { test } from "node:test";
import assert from "node:assert/strict";
import { gridDrop, moved, placeFor } from "./gridDrop.ts";

/** `n` cells of 100 by 80, three to a row, 4 apart. */
const cells = (n: number, rtl = false) => Array.from({ length: n }, (_, i) => ({ x: (rtl ? 2 - (i % 3) : i % 3) * 104, y: Math.floor(i / 3) * 84, w: 100, h: 80 }));

test("a pin lands before the cell whose first half the pointer is on, after it on the second", () => {
  assert.equal(gridDrop(cells(5), 10, 40, false)?.at, 0);
  assert.equal(gridDrop(cells(5), 90, 40, false)?.at, 1);
  assert.equal(gridDrop(cells(5), 110, 100, false)?.at, 4);
});

test("past a row's last cell the pin goes after it", () => {
  assert.deepEqual(gridDrop(cells(5), 305, 40, false), { at: 3, over: null });
  assert.deepEqual(gridDrop(cells(5), 280, 100, false), { at: 5, over: null });
  assert.deepEqual(gridDrop(cells(5), 10, 300, false), { at: 5, over: null });
  assert.equal(gridDrop([], 0, 0, false), null);
});

test("the middle of a cell is that cell, for a folder", () => {
  assert.equal(gridDrop(cells(5), 154, 40, false)?.over, 1);
  assert.equal(gridDrop(cells(5), 106, 40, false)?.over, null);
  assert.equal(gridDrop(cells(5), 154, 2, false)?.over, null);
});

test("a cell a little off its row's top stays in the row", () => {
  const pressed = cells(5).map((c, i) => (i === 2 ? { x: c.x + 2, y: c.y + 1.6, w: 96, h: 76.8 } : c));
  assert.equal(gridDrop(pressed, 10, 40, false)?.at, 0);
  assert.equal(gridDrop(pressed, 10, 100, false)?.at, 3);
});

test("the others make way once, and hold still while the pointer does", () => {
  const slots = cells(5);
  // The first pin dragged onto the far half of the third place, then onto the near half of it.
  let pos = placeFor(gridDrop(slots, 290, 40, false)!.at, 0);
  assert.equal(pos, 2);
  assert.equal(placeFor(gridDrop(slots, 290, 40, false)!.at, pos), 2);
  pos = placeFor(gridDrop(slots, 215, 40, false)!.at, 0);
  assert.equal(pos, 1);
  assert.equal(placeFor(gridDrop(slots, 215, 40, false)!.at, pos), 1);
  // And back over the second place's near half.
  assert.equal(placeFor(gridDrop(slots, 110, 40, false)!.at, 2), 1);
  assert.deepEqual(moved(["a", "b", "c", "d"], 0, 2), ["b", "c", "a", "d"]);
  assert.deepEqual(moved(["a", "b", "c", "d"], 3, 0), ["d", "a", "b", "c"]);
});

test("right to left the rows run from the right", () => {
  assert.equal(gridDrop(cells(5, true), 300, 40, true)?.at, 0);
  assert.equal(gridDrop(cells(5, true), 10, 40, true)?.at, 3);
});
