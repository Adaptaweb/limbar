import { test } from "node:test";
import assert from "node:assert/strict";
import { DOCK_MAGNIFY, dockReach, spread, type DockCell } from "./dockSpread.ts";

const W = 40, GAP = 6, UNIT = W + GAP, ICON = 24;
const row = (n: number, icon = ICON): DockCell[] => Array.from({ length: n }, (_, i) => ({ x: 100 + i * UNIT, w: W, icon }));
const free = { left: 500, right: 500 };
const near = (a: number, b: number, d = 0.1) => assert.ok(Math.abs(a - b) <= d, `${a} is not ${b}`);
const centre = (c: DockCell) => c.x + c.w / 2;

test("the icon under the pointer grows most and stays under it, its neighbours moving away on both sides", () => {
  const cells = row(7), s = spread(cells, centre(cells[3]), UNIT, 1, free);
  near(s.scale[3], DOCK_MAGNIFY);
  near(s.shift[3], 0);
  assert.ok(s.shift[2] < 0 && s.shift[4] > 0);
  near(s.shift[2], -s.shift[4]);
  near(s.left, -s.right);
});

test("the grown icons keep the room between them they have at rest", () => {
  const cells = row(9), s = spread(cells, centre(cells[4]) + 9, UNIT, 1, free);
  for (let i = 1; i < cells.length; i++) {
    const end = (j: number, side: number) => centre(cells[j]) + s.shift[j] + (side * s.scale[j] * ICON) / 2;
    near(end(i, -1) - end(i - 1, 1), UNIT - ICON);
  }
});

test("at an end of the row it grows to the other side only", () => {
  const cells = row(6), s = spread(cells, cells[0].x, UNIT, 1, free);
  near(s.left, 0);
  assert.ok(s.right > 0);
});

test("a widget moves aside and does not grow", () => {
  const cells = [...row(5), { x: 100 + 5 * UNIT, w: 90, icon: 0 }], s = spread(cells, centre(cells[4]), UNIT, 1, free);
  assert.equal(s.scale[5], 1);
  near(s.shift[5], s.right);
});

test("an end against the screen's edge stays, and what is under the pointer is still under it", () => {
  const cells = row(8);
  for (let p = cells[0].x + 2; p < cells[7].x + W; p += 7) {
    const s = spread(cells, p, UNIT, 1, { left: 0, right: 500 });
    near(s.left, 0);
    const under = cells.findIndex((c, i) => Math.abs(centre(c) + s.shift[i] - p) <= (W + s.extra[i] + GAP) / 2 + 0.1);
    assert.notEqual(under, -1);
  }
});

test("without room the icons grow and the row stays within it", () => {
  const cells = row(6), s = spread(cells, centre(cells[2]), UNIT, 1, { left: 4, right: 6 });
  assert.ok(Math.max(...s.scale) > 1.6);
  assert.ok(s.left >= -4.01 && s.right <= 6.01);
  assert.ok(spread(cells, centre(cells[2]), UNIT, 1, { left: 0, right: 0 }).shift.every((x) => Math.abs(x) < 0.01));
});

test("it eases in from rest, and the reach holds the widest it gets", () => {
  const cells = row(12);
  assert.ok(spread(cells, 300, UNIT, 0, free).shift.every((x) => Math.abs(x) < 0.01));
  for (let p = 100; p < 640; p += 5) {
    const s = spread(cells, p, UNIT, 1, free);
    assert.ok(s.right - s.left <= dockReach(ICON));
  }
});
