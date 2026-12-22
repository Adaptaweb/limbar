import { test } from "node:test";
import assert from "node:assert/strict";
import { ACRYLIC, acrylicVeil, backdropBar, notchFollowsBar, notchThemes } from "./followBar.ts";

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

const under = { enabled: true, panelsFollow: false, glass: true, glassLook: "plus" as const, transparency: 40 };

test("Mica takes the glass off the notch and the bar, and Acrylic puts its own on both, whatever the bar's design", () => {
  const mica = { ...own, glass: true, glassLive: true, glassFrost: 0, backdrop: "mica" as const, backdropClear: 50 };
  assert.deepEqual([notchThemes(mica, under).glass, notchThemes(mica, under).glassLive], [false, false]);
  assert.deepEqual(backdropBar(under, mica), { ...under, panelsFollow: true, glass: false, transparency: 0 });
  const acrylic = { ...mica, glass: false, backdrop: "acrylic" as const };
  for (const bar of [under, { ...under, enabled: false }, undefined]) {
    const t = notchThemes(acrylic, bar);
    assert.deepEqual([t.glass, t.glassAlerts, t.glassLive, t.glassTransparency, t.glassFrost], [true, true, true, 0, ACRYLIC.glassFrost]);
  }
  assert.deepEqual(backdropBar(under, acrylic), { ...under, panelsFollow: true, glassLook: "crest", transparency: 0 });
});

test("Acrylic has a veil of its own, thinner as its slider goes up, and nothing else has", () => {
  const veil = (backdropClear: number) => acrylicVeil({ backdrop: "acrylic", backdropClear })!;
  assert.ok(veil(0) > veil(50) && veil(50) > veil(100) && veil(100) > 0.25);
  assert.equal(acrylicVeil({ backdrop: "mica", backdropClear: 50 }), null);
});

test("without a surface the settings are the same objects", () => {
  const none = { ...own, backdrop: "none" as const, backdropClear: 50 };
  assert.equal(backdropBar(under, none), under);
  assert.equal(notchThemes(none, { ...bar, enabled: false }), none);
});
