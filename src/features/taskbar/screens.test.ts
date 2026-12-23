import assert from "node:assert/strict";
import { test } from "node:test";
import { TASKBAR_DEFAULTS, everyZones, micWanted, normalizeTaskbar, statusWanted, trayWanted, type TaskbarSettings } from "./model.ts";
import { appsFor, ownHeights, ownSize, ownZones, partsForBars, screenBar, screenOn, screensOff, sizeFor, withMoved, withScreen, withScreenOn, withSize, withZones, zonesFor, withApps } from "./screens.ts";
import { addWidget, privacyOnBar, todoOnBar } from "./widgets.ts";

const TWO = "\\\\.\\DISPLAY2";
const zones: TaskbarSettings["zones"] = { left: ["rings", "tool:timer"], center: ["start", "apps", "sys:recycle"], right: ["sys:desktop", "tray", "clock", "status"] };
const own: TaskbarSettings["zones"] = { left: [], center: ["start", "apps"], right: ["weather", "mic"] };
const base: TaskbarSettings = { ...TASKBAR_DEFAULTS, enabled: true, zones };

test("a bar without items of its own follows the main one, without its widgets, tools and main-only Windows buttons", () => {
  assert.equal(zonesFor(base, null), zones);
  assert.deepEqual(zonesFor(base, TWO), { left: [], center: ["start", "apps"], right: ["sys:desktop", "tray", "status"] });
  assert.deepEqual(zonesFor({ ...base, clockAll: true }, TWO).right, ["sys:desktop", "tray", "clock", "status"]);
  // A bar that does not know its monitor yet, and settings an older Crest saved (raw JSON from a storage event).
  assert.deepEqual(zonesFor(base, ""), zonesFor(base, TWO));
  assert.deepEqual(zonesFor({ ...base, screens: undefined as never }, TWO), zonesFor(base, TWO));
});

test("a change on one bar leaves the others as they are", () => {
  const second = { ...base, ...withZones(base, TWO, (z) => addWidget(z, "weather", "left")) };
  assert.equal(second.zones, zones);
  assert.deepEqual(zonesFor(second, TWO), { left: ["weather"], center: ["start", "apps"], right: ["sys:desktop", "tray", "status"] });
  const main = { ...second, ...withZones(second, null, (z) => addWidget(z, "processes", "left")) };
  assert.deepEqual(main.zones.left, ["rings", "tool:timer", "processes"]);
  assert.deepEqual(zonesFor(main, TWO), zonesFor(second, TWO));
  // Following the main bar again.
  assert.equal(ownZones({ ...main, ...withScreen(main, TWO, { zones: null }) }, TWO), null);
});

test("a monitor's bar turned off keeps its items and is named for Rust", () => {
  const t = { ...base, ...withScreen({ screens: { [TWO]: { on: true, zones: own, size: null, apps: "all" } } }, TWO, { on: false }) };
  assert.deepEqual(screensOff(t), [TWO]);
  assert.deepEqual(screenBar(t, TWO), { on: false, zones: own, size: null, apps: "all" });
  assert.deepEqual(screensOff(base), []);
});

test("the saved bars are read field by field, the ones as by default left out", () => {
  const saved = { [TWO]: { on: true, zones: { left: ["weather", "nonsense", "weather"] } }, A: { on: true, zones: null }, B: { on: false }, C: 5, "": { on: false } };
  const t = normalizeTaskbar({ screens: saved });
  assert.deepEqual(Object.keys(t.screens), [TWO, "B"]);
  // The fixed items are always there, as on the main bar; nothing else is put in.
  assert.deepEqual(t.screens[TWO].zones, { left: ["weather"], center: ["start", "apps"], right: [] });
  assert.deepEqual(normalizeTaskbar(t), t);
  for (const junk of [undefined, null, [], "x"]) assert.deepEqual(normalizeTaskbar({ screens: junk }).screens, {});
});

test("what Rust and the stores follow counts the items of every bar", () => {
  const bare: TaskbarSettings = { ...base, zones: { left: [], center: ["start", "apps"], right: [] } };
  const on = (items: TaskbarSettings["zones"]["right"], bar = true) => ({ ...bare, screens: { [TWO]: { on: bar, zones: { ...bare.zones, right: items }, size: null, apps: "all" as const } } });
  assert.ok(!trayWanted(bare) && trayWanted(on(["tray"])));
  assert.ok(!statusWanted(bare) && statusWanted(on(["status"])));
  assert.ok(!micWanted(bare) && micWanted(on(["mic"])));
  assert.ok(privacyOnBar(on(["sys:privacy"])) && todoOnBar(on(["todo"])));
  assert.ok(!micWanted(on(["mic"], false))); // that bar is off
  assert.ok(!micWanted({ ...on(["mic"]), allScreens: false })); // and here every other one
  assert.equal(everyZones({ ...bare, screens: undefined as never }).length, 1);
});

test("the notch runs the widgets of the bars that show, each once", () => {
  const t: TaskbarSettings = { ...base, zones: { ...zones, right: ["weather"] }, screens: { [TWO]: { on: true, zones: own, size: null, apps: "all" } } };
  const others = [{ label: "taskbar-1", monitor: TWO }];
  assert.deepEqual(partsForBars(t, others, {}), ["rings", "weather", "mic"]);
  // The main bar under a full-screen app: only the other bar's run, and the other way round.
  assert.deepEqual(partsForBars(t, others, { taskbar: false }), ["weather", "mic"]);
  assert.deepEqual(partsForBars(t, others, { "taskbar-1": false }), ["rings", "weather"]);
  // Its monitor not connected, following the main bar, or the bar off: nothing for it.
  assert.deepEqual(partsForBars(t, [], {}), ["rings", "weather"]);
  assert.deepEqual(partsForBars({ ...t, screens: {} }, others, { taskbar: false }), []);
  assert.deepEqual(partsForBars({ ...t, enabled: false }, others, {}), []);
});

test("a bar on another monitor has the main bar's size until it gets its own", () => {
  const t = normalizeTaskbar({ height: 44, iconSize: 32, widgetSize: 100 });
  assert.deepEqual(sizeFor(t, TWO), { height: 44, iconSize: 32, widgetSize: 100 });
  const own = { ...t, ...withSize(t, TWO, { iconSize: 24 }) };
  assert.deepEqual(sizeFor(own, TWO), { height: 44, iconSize: 24, widgetSize: 100 });
  assert.deepEqual(sizeFor(own, null), { height: 44, iconSize: 32, widgetSize: 100 });
  // A taller main bar later leaves it as it is, and only its own height goes to Rust.
  const taller = { ...own, ...withSize(own, null, { height: 60 }) };
  assert.equal(sizeFor(taller, TWO).height, 44);
  assert.deepEqual(ownHeights(taller), { [TWO]: 44 });
  assert.deepEqual(ownHeights(t), {});
  // Kept when loaded again, held to the range; a bar saved without sizes has none.
  assert.deepEqual(normalizeTaskbar({ ...own }).screens, own.screens);
  assert.equal(normalizeTaskbar({ screens: { [TWO]: { on: true, size: { height: 500 } } } }).screens[TWO].size?.height, normalizeTaskbar({ height: 500 }).height);
  assert.equal(ownSize({ screens: { [TWO]: { on: false, zones: null } as never } }, TWO), null);
});

test("one monitor gets its bar back alone after Show on all displays was off", () => {
  const t = normalizeTaskbar({ allScreens: false });
  assert.equal(screenOn(t, TWO), false);
  const on = { ...t, ...withScreenOn(t, TWO, true, [TWO, "third"]) };
  assert.deepEqual([screenOn(on, TWO), screenOn(on, "third")], [true, false]);
  const off = { ...on, ...withScreenOn(on, TWO, false, [TWO, "third"]) };
  assert.equal(screenOn(off, TWO), false);
});

test("an item moves to the same side of another monitor's bar", () => {
  const t = normalizeTaskbar({ zones: { left: ["weather"], center: ["start", "apps"], right: ["clock", "crest"] } });
  const moved = { ...t, ...withMoved(t, "weather", null, TWO) };
  assert.ok(!moved.zones.left.includes("weather"));
  assert.ok(zonesFor(moved, TWO).left.includes("weather"));
  const back = { ...moved, ...withMoved(moved, "weather", TWO, null) };
  assert.ok(back.zones.left.includes("weather") && !zonesFor(back, TWO).left.includes("weather"));
  assert.deepEqual(withMoved(t, "processes", null, TWO), {}); // not on that bar: nothing to move
});

test("each bar shows the apps chosen for it, and only a choice other than all is saved", () => {
  let t: TaskbarSettings = { ...base, ...withApps(base, TWO, "open") };
  assert.deepEqual([appsFor(t, null), appsFor(t, TWO)], ["all", "open"]);
  t = { ...t, ...withApps(t, null, "none") };
  assert.deepEqual([appsFor(t, null), appsFor(t, TWO)], ["none", "open"]);
  assert.equal(normalizeTaskbar(t).screens[TWO].apps, "open");
  assert.equal(normalizeTaskbar({ ...t, ...withApps(t, TWO, "all") }).screens[TWO], undefined);
  assert.equal(normalizeTaskbar({ shownApps: "x" }).shownApps, "all");
});
