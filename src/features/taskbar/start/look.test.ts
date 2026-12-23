import { test } from "node:test";
import assert from "node:assert/strict";
import { START_LOOK, START_PRESETS, mainColour, normalizeStartLook, presetOf, startCell, startGlyph, startListCols, startRadius, startSize, type StartPreset } from "./look.ts";

test("nothing saved is the look the menu always had, and what is wrong or out of range is held", () => {
  assert.deepEqual(normalizeStartLook(undefined), START_LOOK);
  assert.deepEqual(startSize(START_LOOK, 1), { w: 616, h: 580 });
  assert.equal(startSize(START_LOOK, 0).h, 440);
  assert.equal(startSize(START_LOOK, 2).h, 720);
  const odd = normalizeStartLook({ cols: 99, rows: 0, iconSize: "x", shape: "blob", plate: 1, names: false, place: "button" });
  assert.deepEqual([odd.cols, odd.rows, odd.iconSize, odd.shape, odd.plate, odd.names, odd.place], [10, 2, 40, "original", "neutral", false, "button"]);
});

test("the menu grows with its columns, rows, icons and names, and never gets too narrow for its footer", () => {
  const w = (p: object) => startSize({ ...START_LOOK, ...p }, 1).w, h = (p: object) => startSize({ ...START_LOOK, ...p }, 1).h;
  assert.ok(w({ cols: 8 }) > w({}) && h({ rows: 4 }) > h({}) && w({ iconSize: 60 }) > w({}) && h({ iconSize: 60 }) > h({}));
  assert.ok(h({ names: false }) < h({}) && w({ spacing: "wide" }) > w({}));
  assert.equal(w({ cols: 4, iconSize: 24, names: false }), 480);
  assert.ok(startCell(START_LOOK).w >= 90);
  assert.deepEqual([480, 616, 900, 1200].map(startListCols), [2, 2, 3, 4]);
});

test("a ready look is known until something of it changes; where the menu opens is no part of it", () => {
  for (const k of Object.keys(START_PRESETS) as StartPreset[]) {
    const look = normalizeStartLook({ ...START_PRESETS[k], place: "button" });
    assert.equal(presetOf(look), k);
    assert.equal(presetOf({ ...look, gray: true }), null);
  }
  assert.equal(presetOf(START_LOOK), "classic");
});

test("an app's picture stays whole inside its plate", () => {
  assert.equal(startGlyph("original", 40), 40);
  // The square's corner stays inside the circle.
  assert.ok((startGlyph("circle", 40) / 2) * Math.SQRT2 < startRadius("circle", 40));
});

test("an icon's main colour is one of its own, and a grey one has none", () => {
  const px = (...c: [number, number, number, number, number][]) => c.flatMap(([n, r, g, b, a]) => Array.from({ length: n }, () => [r, g, b, a]).flat());
  assert.deepEqual(mainColour(px([60, 220, 30, 30, 255], [40, 30, 200, 60, 255])), [220, 30, 30]);
  assert.equal(mainColour(px([50, 20, 20, 20, 255], [50, 240, 240, 240, 255])), null);
  assert.equal(mainColour(px([99, 230, 230, 230, 255], [1, 255, 0, 0, 255])), null);
  assert.equal(mainColour(px([50, 255, 0, 0, 0])), null);
});
