import { test } from "node:test";
import assert from "node:assert/strict";
import { START_PINS, byLetter, countUse, findApps, firstPins, indexApps, lastInstalled, lastStarted, nearStart, readUses, startLists, weightOf, type Uses } from "./model.ts";
import type { LauncherApp } from "../../launcher/apps.ts";

const app = (name: string, id = name): LauncherApp => ({ id, name, source: "start" });
const NAMES = ["Google Chrome", "Calculadora", "Visual Studio Code", "Visual Studio 2022", "Código QR", "Word", "WordPad", "Microsoft Edge", "Paint", "Photoshop", "7-Zip File Manager", "Notepad++", "PowerShell"];
const index = indexApps(NAMES.map((n) => app(n)));
const DAY = 24 * 60 * 60 * 1000;
const find = (q: string, uses: Uses = {}) => findApps(index, q, uses, 0).map((a) => a.name);

test("a few letters find the app: its name's start, a word's start, its initials, letters across its words", () => {
  assert.equal(find("calc")[0], "Calculadora");
  assert.equal(find("chr")[0], "Google Chrome");
  assert.equal(find("vsc")[0], "Visual Studio Code");
  assert.equal(find("vscode")[0], "Visual Studio Code");
  assert.equal(find("code vis")[0], "Visual Studio Code");
  assert.equal(find("ps")[0], "PowerShell");
  assert.equal(find("shell")[0], "PowerShell");
  assert.equal(find("7z")[0], "7-Zip File Manager");
  assert.equal(find("notepad++")[0], "Notepad++");
});

test("accents and case do not matter, and no text finds nothing", () => {
  assert.equal(find("CODIGO")[0], "Código QR");
  assert.deepEqual(find("   "), []);
  assert.deepEqual(find("zzzz"), []);
});

test("one slip still finds the app, but only with letters enough", () => {
  assert.equal(find("chorme")[0], "Google Chrome");
  assert.equal(find("clculadora")[0], "Calculadora");
  assert.equal(find("photoshpo")[0], "Photoshop");
  assert.deepEqual(find("wrd"), []);
  assert.equal(nearStart("calx", "calculadora"), true);
  assert.equal(nearStart("xylc", "calculadora"), false);
});

test("the exact name comes first, then what is started most", () => {
  assert.deepEqual(find("word").slice(0, 2), ["Word", "WordPad"]);
  assert.equal(find("word", { WordPad: { n: 50, at: 0 } })[0], "Word");
  assert.equal(find("p")[0], "Paint");
  assert.equal(find("p", { Photoshop: { n: 1, at: 0 } })[0], "Photoshop");
  assert.equal(find("c")[0], "Código QR");
  assert.equal(find("c", { "Google Chrome": { n: 5, at: 0 } })[0], "Google Chrome");
});

test("uses fade by half in 30 days, and the least used go past the most kept", () => {
  assert.equal(weightOf({ a: { n: 4, at: 0 } }, "a", 30 * DAY), 2);
  assert.equal(weightOf({}, "toString", 0), 0);
  assert.deepEqual(countUse({ a: { n: 4, at: 0 } }, "a", 30 * DAY), { a: { n: 3, at: 30 * DAY } });
  let uses: Uses = Object.fromEntries(Array.from({ length: 100 }, (_, i) => [`x${i}`, { n: i + 2, at: 0 }]));
  uses = countUse(uses, "new", 0);
  assert.equal(Object.keys(uses).length, 100);
  assert.ok(uses.new && !uses.x0);
});

test("saved uses that are broken are dropped", () => {
  assert.deepEqual(readUses(null), {});
  assert.deepEqual(readUses("{"), {});
  assert.deepEqual(readUses("[1]"), {});
  assert.deepEqual(readUses('{"a":{"n":1,"at":2},"b":null,"c":{"n":"1"}}'), { a: { n: 1, at: 2 } });
});

test("the apps started last, only those still installed", () => {
  const uses: Uses = { Word: { n: 9, at: 1 }, Paint: { n: 1, at: 5 }, Gone: { n: 1, at: 9 } };
  assert.deepEqual(lastStarted(NAMES.map((n) => app(n)), uses).map((a) => a.name), ["Paint", "Word"]);
});

test("the apps installed in the last 30 days, newest first, only those Windows dates", () => {
  const list = [{ ...app("Old"), installed: 0 }, { ...app("Paint"), installed: 35 * DAY }, app("Word"), { ...app("Edge"), installed: 39 * DAY }];
  assert.deepEqual(lastInstalled(list, 40 * DAY).map((a) => a.name), ["Edge", "Paint"]);
  assert.deepEqual(lastInstalled(list, 40 * DAY, 1).map((a) => a.name), ["Edge"]);
});

test("apps alone hides both lists and leaves their switches", () => {
  assert.deepEqual(startLists({ startOnlyApps: false, startRecent: true, startInstalled: false }), { recent: true, installed: false });
  assert.deepEqual(startLists({ startOnlyApps: true, startRecent: true, startInstalled: true }), { recent: false, installed: false });
});

test("the first pins are the bar's, the Launcher's and Windows' own, each once and a page at most", () => {
  const calc = app("Calculadora", "shell:AppsFolder\\Microsoft.WindowsCalculator_8wekyb3d8bbwe!App");
  const pins = firstPins([{ id: "a", name: "A" }], [{ id: "a", name: "A" }, { id: "b", name: "B" }], [calc, app("Other")]);
  assert.deepEqual(pins.map((p) => p.name), ["A", "B", "Calculadora"]);
  assert.equal(firstPins(Array.from({ length: 40 }, (_, i) => ({ id: `${i}`, name: `${i}` })), [], []).length, START_PINS);
});

test("all the apps go under their first letter without its accent", () => {
  assert.deepEqual(byLetter([app("7-Zip"), app("Ábaco"), app("Avión"), app("Word")]).map((g) => [g.letter, g.apps.length]), [["#", 1], ["A", 2], ["W", 1]]);
});
