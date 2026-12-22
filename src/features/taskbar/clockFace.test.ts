import { test } from "node:test";
import assert from "node:assert/strict";
import { CLOCK_FONTS, clockStack } from "./clockFace.ts";
import { normalizeTaskbar } from "./model.ts";

const face = (clockFace: unknown) => normalizeTaskbar({ clockFace }).clockFace;

test("the clock's own version starts clean, in the app font with the date", () => {
  assert.deepEqual(face(undefined), { font: "auto", weight: "normal", size: 22, color: "auto", hex: "#ffffff", date: true, ghosts: true });
});

test("every font it offers is kept, and anything unknown becomes a valid face", () => {
  for (const font of CLOCK_FONTS) assert.equal(face({ font }).font, font);
  assert.deepEqual(face({ font: "toString", weight: 3, size: 900, color: "x", hex: "red", date: 1, ghosts: 0 }), { font: "auto", weight: "normal", size: 26, color: "auto", hex: "#ffffff", date: true, ghosts: true });
  assert.equal(face({ hex: "#AABBCC" }).hex, "#aabbcc");
});

test("a bar without saved versions starts with it, one saved with the digital clock keeps that", () => {
  assert.deepEqual(normalizeTaskbar({}).variants, { clock: "segment" });
  assert.deepEqual(normalizeTaskbar({ variants: {} }).variants, {});
});

test("the app's font follows the style, the round one is there in both", () => {
  assert.notEqual(clockStack("auto", "crest"), clockStack("auto", "material"));
  assert.equal(clockStack("rounded", "crest"), clockStack("rounded", "material"));
});
