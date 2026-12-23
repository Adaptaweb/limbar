import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { toolOff } from "./tools.ts";

const tools = [
  { id: "overview", enabled: true },
  { id: "media", enabled: true },
  { id: "timer", enabled: true },
  { id: "notes", enabled: false },
];

test("a tool dropped on the trash is switched off in its place, so its switch brings it back there", () => {
  assert.deepEqual(toolOff(tools, "media", ["overview", "media", "timer"]), [
    { id: "overview", enabled: true },
    { id: "media", enabled: false },
    { id: "timer", enabled: true },
    { id: "notes", enabled: false },
  ]);
  // The others are the very same entries.
  assert.equal(toolOff(tools, "media", ["overview", "media", "timer"])[0], tools[0]);
});

test("the last tool on the tool bar stays on, and a tool not on it changes nothing, so nothing is written", () => {
  assert.equal(toolOff(tools, "overview", ["overview"]), tools);
  assert.equal(toolOff(tools, "media", ["overview", "timer"]), tools);
});

test("nothing the settings' migration reads is declared after it runs: it would throw on every load, and the settings start over", () => {
  const src = readFileSync(new URL("./store.ts", import.meta.url), "utf8");
  const run = src.indexOf("settings.set(migrate)");
  assert.ok(run > 0);
  const body = src.slice(src.indexOf("function migrate("), src.indexOf("export function updateAsk("));
  assert.ok(body.length > 1000);
  for (const [, name] of src.slice(run).matchAll(/^(?:export )?(?:const|let|class) (\w+)/gm)) assert.doesNotMatch(body, new RegExp(`\\b${name}\\b`), name);
});
