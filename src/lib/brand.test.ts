import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { APP_NAME, branded, brandedDict } from "./brand.ts";

test("texts show this build's name, ids stay", () => {
  assert.deepEqual(brandedDict({ "Crest beenden": "Quit Crest", Notch: "Notch" }), { "Crest beenden": `Quit ${APP_NAME}`, Notch: "Notch" });
});

test("what is about Crest's author keeps Crest's name", () => {
  assert.equal(branded("Support Crest", "Crest unterstützen"), "Support Crest");
});

test("the bundle has this name and its own identifier, and looks for no updates of Crest's", () => {
  const conf = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8"));
  assert.equal(conf.productName, APP_NAME);
  assert.ok(!conf.identifier.includes("andrealo20"));
  assert.ok(!conf.plugins.updater.endpoints.some((e: string) => e.includes("andrealo20")));
});
