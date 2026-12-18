import { test } from "node:test";
import assert from "node:assert/strict";
import { notchFollowsBar, notchThemes } from "./followBar.ts";

const own = { glass: false, glassAlerts: false, glassTransparency: -20 };
const bar = { enabled: true, panelsFollow: true, glass: true, transparency: 40 };

test("the notch keeps its own glass unless the bar is on and the switch is on", () => {
  assert.equal(notchThemes(own, { ...bar, panelsFollow: false }), own);
  assert.equal(notchThemes(own, { ...bar, enabled: false }), own);
  assert.equal(notchFollowsBar(bar), true);
});

test("following, the notch's glass, its alerts and its transparency are the bar's; without the bar's glass, its own transparency stays", () => {
  assert.deepEqual(notchThemes(own, bar), { glass: true, glassAlerts: true, glassTransparency: 40 });
  assert.deepEqual(notchThemes({ ...own, glass: true }, { ...bar, glass: false }), { glass: false, glassAlerts: false, glassTransparency: -20 });
});
