import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { START_PARTS, partOfGroup } from "./startParts.ts";

const read = (f: string) => readFileSync(join(import.meta.dirname, f), "utf8");

test("a group found by the settings' search opens the part that holds it", () => {
  assert.equal(partOfGroup("settings-taskbar-start-size"), "menu");
  assert.equal(partOfGroup("settings-taskbar-search"), "search");
  assert.equal(partOfGroup("settings-taskbar-clipboard"), "clipboard");
  assert.equal(partOfGroup("settings-taskbar-switcher"), "switcher");
});

test("every group outside the Start menu's own names is mapped to its part", () => {
  const ids = ["TaskbarSettings.tsx", "SwitcherSettings.tsx"].flatMap((f) => [...read(f).matchAll(/<Group id="(settings-taskbar-(?:search|clipboard|switcher))"/g)].map((m) => m[1]));
  assert.deepEqual(new Set(ids.map(partOfGroup)), new Set(START_PARTS.filter((p) => p !== "menu")));
});

test("the search's index draws every part, as the page shows one", () => {
  const page = read("TaskbarSettings.tsx");
  assert.match(page, /export function StartIndex\(\)[\s\S]*?START_PARTS\.map/);
});
