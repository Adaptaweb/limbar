import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ICON_NAMES } from "./scriptIconNames.ts";

test("icon names match the Rust list", () => {
  const rust = readFileSync(new URL("../../../../src-tauri/src/notify_wire.rs", import.meta.url), "utf8");
  const block = /pub const ICONS: &\[&str\] = &\[([\s\S]*?)\];/.exec(rust)![1];
  assert.deepEqual([...block.matchAll(/"([a-z]+)"/g)].map((m) => m[1]), [...ICON_NAMES]);
});
