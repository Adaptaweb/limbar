import { test } from "node:test";
import assert from "node:assert/strict";
import { START_LOOK, START_PRESETS, centerSize, changeLook, drawnLook, fitCols, fullGrid, mainColour, normalizeStartLook, presetOf, startCell, startGlyph, startListCols, startRadius, startSize, wantsLarge, type StartPreset } from "./look.ts";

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

test("each layout keeps a grid of its own, and a change goes to the one in use", () => {
  const full = changeLook(START_LOOK, { layout: "full" });
  assert.deepEqual([drawnLook(full).cols, drawnLook(full).iconSize, full.cols, full.iconSize], [7, 64, 6, 40]);
  const wider = changeLook(full, { cols: 9, names: false });
  assert.deepEqual([wider.grids.full.cols, wider.grids.full.rows, wider.grids.center.cols, wider.cols, wider.names], [9, 4, 6, 6, false]);
  assert.deepEqual(changeLook(changeLook(full, { layout: "menu" }), { cols: 8 }).grids, full.grids);
  assert.equal(presetOf(changeLook(full, START_PRESETS.icons)), "icons");
  const odd = normalizeStartLook({ layout: "round", grids: { full: { cols: 99 }, center: 3 } });
  assert.deepEqual([odd.layout, odd.grids.full, odd.grids.center], ["menu", { cols: 10, rows: 4, iconSize: 64 }, START_LOOK.grids.center]);
});

test("the centred panel and a page of the whole screen follow their grid, and a small screen gets fewer cells", () => {
  const center = drawnLook(changeLook(START_LOOK, { layout: "center" })), full = drawnLook(changeLook(START_LOOK, { layout: "full" }));
  assert.deepEqual(centerSize(center, { w: 1920, h: 1080 }), { w: 784, h: 612 });
  const page = fullGrid(full, { w: 1920, h: 1020 });
  assert.deepEqual([page.cols, page.rows], [7, 4]);
  assert.ok(page.cellW > startCell(full).w && page.cols * page.cellW <= 1920 && page.rows * page.cellH <= 1020 - 188);
  const small = fullGrid(full, { w: 800, h: 520 });
  assert.deepEqual([small.cols, small.rows], [5, 3]);
});

test("the centred panel takes a size of its own, held to what its field and one row need", () => {
  const screen = { w: 1920, h: 1080 };
  const own = normalizeStartLook({ layout: "center", panel: { w: 80, h: 70 } });
  assert.deepEqual(centerSize(drawnLook(own), screen), { w: 1536, h: 756 });
  assert.deepEqual(changeLook(own, { iconSize: 128 }).panel, own.panel);
  assert.deepEqual(normalizeStartLook({ panel: { w: 5, h: "x" } }).panel, { w: 30, h: 70 });
  assert.equal(normalizeStartLook({ panel: 7 }).panel, null);
  const big = drawnLook(changeLook(own, { iconSize: 160, panel: { w: 30, h: 30 } })), least = centerSize(big, screen);
  assert.ok(least.w >= 620 && least.h > startCell(big).h);
});

test("icons too large for their columns get fewer of them, and the large pictures only past the usual size", () => {
  const big = { ...START_LOOK, cols: 10, iconSize: 160 };
  assert.equal(normalizeStartLook({ iconSize: 999 }).iconSize, 160);
  assert.ok(fitCols(big, 1800) < 10 && fitCols(big, 1800) * startCell(big).w <= 1800);
  assert.equal(fitCols(big, 50), 1);
  // A panel made for its grid keeps all of it.
  assert.equal(fitCols(START_LOOK, startSize(START_LOOK, 0).w - 32), 6);
  assert.deepEqual([wantsLarge(START_LOOK, 1), wantsLarge(START_LOOK, 2), wantsLarge(big, 1)], [false, true, true]);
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
