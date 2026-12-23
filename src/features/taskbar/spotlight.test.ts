import assert from "node:assert/strict";
import { test } from "node:test";
import { SPOTLIGHT_PILL, SPOTLIGHT_ROWS, SPOTLIGHT_W, placeSpotlight } from "./spotlight.ts";

test("the search stands in the very middle of a screen with room for its rows", () => {
  const p = placeSpotlight({ width: 1920, height: 1080, off: 64 }, false, 1);
  assert.deepEqual(p, { x: 640, y: 512, w: SPOTLIGHT_W, pill: SPOTLIGHT_PILL, rows: 440 });
  assert.equal(placeSpotlight({ width: 1920, height: 1080, off: 64 }, true, 1).y, 512);
});

test("with its rows there from the start, all of it stands in the middle", () => {
  const p = placeSpotlight({ width: 1920, height: 1080, off: 64 }, false, 1, true);
  assert.equal(p.y + (p.pill + p.rows) / 2, 540);
});

test("on a low screen it goes up so its rows stay clear of the bar", () => {
  const p = placeSpotlight({ width: 1280, height: 720, off: 64 }, false, 1);
  assert.equal(p.y, 252);
  assert.equal(p.y + p.pill + p.rows, 720 - 64 - 8);
  assert.ok(p.rows <= SPOTLIGHT_ROWS);
});

test("it never leaves the window, whatever Crest's scale", () => {
  const p = placeSpotlight({ width: 600, height: 400, off: 64 }, true, 1.5);
  assert.equal(p.y, 72);
  assert.equal(p.w, 584);
  assert.ok(p.x === 8 && p.rows >= 0);
});
