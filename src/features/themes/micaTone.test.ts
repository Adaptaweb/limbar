import { test } from "node:test";
import assert from "node:assert/strict";
import { micaBase, micaTint } from "./micaTone.ts";

test("black rises to Windows' dark Mica, white falls to its light one, a theme between them keeps its colour", () => {
  assert.deepEqual(micaBase({ r: 0, g: 0, b: 0, a: 1 }), { r: 32, g: 32, b: 32, a: 1 });
  assert.deepEqual(micaBase({ r: 255, g: 255, b: 255, a: 1 }), { r: 243, g: 243, b: 243, a: 1 });
  assert.deepEqual(micaBase({ r: 40, g: 42, b: 54, a: 0.5 }), { r: 40, g: 42, b: 54, a: 1 });
});

test("the slider lets more of the wallpaper's colours in, and never all", () => {
  assert.ok(micaTint(0) > micaTint(50) && micaTint(50) > micaTint(100));
  assert.ok(micaTint(100) > 0 && micaTint(0) < 1 && micaTint(500) === micaTint(100));
});
