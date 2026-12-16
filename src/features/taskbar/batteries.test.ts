import { test } from "node:test";
import assert from "node:assert/strict";
import { arranged, batteryChoices, normalizeBatteries, raised, withPick, type BatteryPick } from "./batteries.ts";
import { batteriesHeight, btByPlace, btKind, btShown, type BtDevice } from "./quickPages.ts";

const dev = (id: string, p: Partial<BtDevice> = {}): BtDevice => ({ id, name: id, categories: [], connected: true, battery: 50, ...p });
const pick = (id: string, p: Partial<BatteryPick> = {}): BatteryPick => ({ id, name: "", shown: true, ...p });

test("a saved list becomes valid: each device once, shown unless switched off", () => {
  assert.deepEqual(normalizeBatteries(undefined), []);
  assert.deepEqual(normalizeBatteries([null, 3, {}, { id: "" }, { id: "a" }, { id: "a", shown: false }, { id: "b", name: 4, shown: false }, { id: "c", name: "x".repeat(60) }]), [
    pick("a"),
    pick("b", { shown: false }),
    pick("c", { name: "x".repeat(40) }),
  ]);
});

test("the widget follows the user's order, names and switches; the others come after by name", () => {
  const list = [dev("mouse"), dev("pad"), dev("buds"), dev("keys")];
  const shown = btShown(arranged(list, [pick("pad", { name: " Mando " }), pick("buds", { shown: false }), pick("mouse")]), "devices");
  assert.deepEqual(shown.map((d) => d.name), ["Mando", "mouse", "keys"]);
  assert.deepEqual(btShown(arranged(list, []), "devices").map((d) => d.id), ["buds", "keys", "mouse", "pad"]);
});

test("a device asleep keeps its place, and is the lowest only when none is awake", () => {
  const list = [dev("a", { battery: 10, asleep: true }), dev("b", { battery: 60 }), dev("c", { battery: null, asleep: true }), dev("d", { battery: null })];
  assert.deepEqual(btShown(list, "devices").map((d) => d.id), ["a", "b", "c"]);
  assert.deepEqual(btShown(list, "lowest").map((d) => d.id), ["b"]);
  assert.deepEqual(btShown([list[0], list[2]], "lowest").map((d) => d.id), ["a"]);
  // Nothing read yet: no figure to show alone.
  assert.deepEqual(btShown([list[2]], "lowest"), []);
  // More than fit: the ones awake first.
  const many = [dev("z", { battery: 5, asleep: true }), ...["e", "f", "g", "h"].map((id) => dev(id))];
  assert.deepEqual(btShown(many, "devices").map((d) => d.id), ["e", "f", "g", "h"]);
});

test("the batteries page lists every device that reports, in the user's order, and sizes itself to them", () => {
  const many = ["f", "e", "d", "c", "b", "a"].map((id) => dev(id));
  const list = [...many, dev("quiet", { battery: null }), dev("off", { connected: false })];
  assert.deepEqual(btByPlace(arranged(list, [pick("d"), pick("a", { shown: false })])).map((d) => d.id), ["d", "b", "c", "e", "f"]);
  assert.equal(btKind(["Audio.Headset"]), "Kopfhörer");
  assert.equal(btKind(["Input.Gaming"]), "Controller");
  assert.equal(btKind(["Communication.Phone"]), null);
  assert.deepEqual([0, 1, 4, 5, 9].map(batteriesHeight), [40, 92, 392, 492, 492]);
});

test("the settings list what reports a battery and what was set, and a change keeps the devices away now", () => {
  const list = [dev("b"), dev("a"), dev("phone", { battery: null }), dev("off", { connected: false, battery: null }), dev("gone", { connected: false, battery: null })];
  const picks = [pick("away"), pick("off", { name: "Mouse" })];
  const choices = batteryChoices(list, picks);
  assert.deepEqual(choices.map((c) => c.device.id), ["off", "a", "b"]);
  assert.deepEqual(withPick(choices, picks, "a", { shown: false }), [pick("off", { name: "Mouse" }), pick("a", { shown: false }), pick("b"), pick("away")]);
  assert.deepEqual(raised(choices, picks, "b").map((p) => p.id), ["off", "b", "a", "away"]);
  assert.deepEqual(raised(choices, picks, "off"), picks);
});
