import { test } from "node:test";
import assert from "node:assert/strict";
import { arrived, before, bouncer } from "./launchBounce.ts";
import type { BarButton } from "./model.ts";

const app = (id: string, windows: number[] = []) => ({ key: `k-${id}`, name: id, pin: { id, name: id }, pins: [], windows: windows.map((w) => ({ id: w })) }) as unknown as BarButton;
const folder = (...apps: BarButton[]) => ({ key: "f", name: "f", pin: null, pins: [], windows: [], folder: { id: "f", apps } }) as BarButton;

test("an app has arrived with its first window, or with one more", () => {
  const was = before([app("a")], "a", 9);
  assert.equal(arrived([app("a")], "a", 9, was), false);
  assert.equal(arrived([app("a", [1])], "a", 9, was), true);
  const open = before([app("a", [1])], "a", 9);
  assert.equal(arrived([app("a", [1])], "a", 9, open), false);
  assert.equal(arrived([app("a", [1, 2])], "a", 9, open), true);
});

test("an app that brings its one window forward has arrived; another app's window in front is not it", () => {
  const bar = [app("a", [1]), app("b", [5])], was = before(bar, "a", 5);
  assert.equal(arrived(bar, "a", 1, was), true);
  assert.equal(arrived(bar, "a", 7, was), false);
  assert.equal(arrived(bar, "a", null, was), false);
});

test("the app's own button bounces, a folder for an app inside it, and nothing for an app not on the bar", () => {
  const bar = [app("a"), folder(app("b"))];
  assert.equal(bouncer(bar, "a"), "k-a");
  assert.equal(bouncer(bar, "b"), "f");
  assert.equal(bouncer(bar, "k-a"), "k-a");
  assert.equal(bouncer(bar, "c"), null);
  assert.equal(arrived([folder(app("b")), app("b", [3])], "b", null, before(bar, "b", null)), true);
});
