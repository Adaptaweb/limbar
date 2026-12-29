import assert from "node:assert/strict";
import { test } from "node:test";
import { appsOf, around, carouselBox, closeAt, firstAt, gridLayout, gridPicture, iconsLayout, moveAt, stepAt, windowed, type SwitchWindow } from "./switcher.ts";

const win = (id: number, key: string, w = 1600, h = 1000): SwitchWindow => ({ id, title: `Window ${id}`, minimized: false, w, h, key, name: key, pin: null });
const FEW = [win(1, "a"), win(2, "b"), win(3, "a"), win(4, "c")];
const many = (n: number) => Array.from({ length: n }, (_, i) => win(i, `app${i % 12}`, 800 + (i % 5) * 300, 900));
const FULL = { w: 1920, h: 1080 }, SMALL = { w: 1280, h: 720 };

test("the switcher opens on the window used before, or on the last with Shift", () => {
  assert.equal(firstAt(FEW, true, false, "grid"), 1);
  assert.equal(firstAt(FEW, true, true, "grid"), 3);
  // Only the desktop in front: the last used window itself.
  assert.equal(firstAt(FEW, false, false, "grid"), 0);
  assert.equal(firstAt([win(1, "a")], true, false, "carousel"), 0);
  // By app it is another app's window, never the same app's second one.
  assert.equal(firstAt([win(1, "a"), win(2, "a"), win(3, "b")], true, false, "icons"), 2);
});

test("Tab goes round the windows, or round the apps", () => {
  assert.equal(stepAt(FEW, 3, false, "grid"), 0);
  assert.equal(stepAt(FEW, 0, true, "carousel"), 3);
  assert.deepEqual(appsOf(FEW), [[0, 2], [1], [3]]);
  assert.equal(stepAt(FEW, 2, false, "icons"), 1);
  assert.equal(stepAt(FEW, 3, false, "icons"), 0);
  // With one app alone, Tab goes round its windows.
  assert.equal(stepAt([win(1, "a"), win(2, "a")], 0, false, "icons"), 1);
});

test("up and down take the nearest tile of the next row, or the app's next window", () => {
  const list = many(10), { rows, tiles } = gridLayout(list, 0, FULL);
  assert.ok(rows.length > 1);
  const down = moveAt(list, 1, "down", "grid", FULL);
  assert.ok(rows[1].includes(down));
  const off = (i: number) => Math.abs(tiles[i].x + tiles[i].w / 2 - tiles[1].x - tiles[1].w / 2);
  assert.ok(rows[1].every((i) => off(down) <= off(i)));
  assert.ok(rows[rows.length - 1].includes(moveAt(list, 1, "up", "grid", FULL)));
  assert.equal(moveAt(FEW.slice(0, 3), 1, "down", "grid", FULL), 1);
  assert.equal(moveAt(FEW, 0, "down", "icons", FULL), 2);
  assert.equal(moveAt(FEW, 2, "down", "icons", FULL), 0);
  assert.equal(moveAt(FEW, 0, "up", "carousel", FULL), 3);
});

test("a closed window leaves the choice beside it, by app on the same app", () => {
  assert.deepEqual(closeAt(FEW, 3, "grid"), { windows: FEW.slice(0, 3), at: 2 });
  assert.equal(closeAt(FEW, 0, "icons")?.at, 1);
  assert.equal(closeAt([win(1, "a")], 0, "grid"), null);
});

test("a line longer than its room shows the part round the chosen one", () => {
  assert.deepEqual(windowed(5, 4, 10), [0, 5]);
  assert.deepEqual(windowed(10, 0, 3), [0, 3]);
  assert.deepEqual(windowed(10, 5, 3), [4, 7]);
  assert.deepEqual(windowed(10, 9, 3), [7, 10]);
});

test("the mosaic fits its room with any number of windows, the chosen one on it and no two tiles over each other", () => {
  for (const room of [FULL, SMALL]) {
    for (const n of [1, 3, 10, 40, 120]) {
      const at = n - 1, { w, h, tiles, shown, picture } = gridLayout(many(n), at, room);
      assert.ok(w <= room.w && h <= room.h, `${n}`);
      assert.ok(shown.has(at));
      const drawn = [...shown].map((i) => tiles[i]);
      assert.ok(drawn.every((t) => t.x >= 0 && t.x + t.w <= w && t.y >= 0 && t.y + t.h <= h));
      drawn.forEach((a, i) => drawn.slice(i + 1).forEach((b) => assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y)));
      const p = gridPicture(tiles[at], picture);
      assert.ok(p.x >= tiles[at].x && p.y + p.h <= tiles[at].y + tiles[at].h);
    }
  }
  assert.equal(gridLayout(FEW, 0, FULL).picture, 140);
});

test("the icons and the chosen app's windows fit their room", () => {
  const lone = Array.from({ length: 30 }, (_, i) => win(i, "a"));
  for (const room of [FULL, SMALL]) {
    for (const list of [FEW, many(60), lone]) {
      const at = list.length - 1, l = iconsLayout(list, at, room);
      assert.ok(l.w <= room.w && l.h <= room.h);
      assert.ok(l.tiles.some((t) => t.i === at));
      assert.ok(l.tiles.every((t) => t.box.x + t.box.w <= l.windows.w && t.picture.y + t.picture.h <= l.windows.h));
    }
  }
  assert.deepEqual(iconsLayout(FEW, 0, FULL).tiles.map((t) => t.i), [0, 2]);
});

test("the carousel turns the shorter way and keeps its pictures apart and on the screen", () => {
  assert.equal(around(4, 5), -1);
  assert.equal(around(-1, 2), -1);
  for (const room of [FULL, SMALL]) {
    for (const turn of [0, 0.25, 0.5, 0.75]) {
      const boxes = [-2, -1, 0, 1, 2].flatMap((o) => carouselBox(o + turn, 9, 1.78, room) ?? []);
      assert.ok(boxes.every((b) => b.x >= 0 && b.x + b.w <= room.w));
      boxes.slice(1).forEach((b, i) => assert.ok(boxes[i].x + boxes[i].w <= b.x));
    }
  }
  assert.equal(carouselBox(0, 1, 1.6, FULL)?.alpha, 1);
  assert.equal(carouselBox(1, 2, 1.6, FULL)?.alpha, 0.75);
  assert.equal(carouselBox(3, 9, 1.6, FULL), null);
});
