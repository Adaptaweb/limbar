import { test } from "node:test";
import assert from "node:assert/strict";
import { byCategory, categoryOf, guessCategory, normalizeCategories } from "./categories.ts";

const app = (name: string, id = `shell:AppsFolder\\${name}`) => ({ id, name, source: "start" as const });

test("an app's name tells what it is for, in English and in Spanish", () => {
  const is = (name: string) => guessCategory(app(name, "x"));
  assert.deepEqual(["Visual Studio Code", "Windows PowerShell", "Notepad++", "Steam", "Adobe Photoshop 2026", "WhatsApp", "Google Chrome", "Spotify", "Excel", "Adobe Acrobat"].map(is), ["dev", "dev", "dev", "games", "create", "talk", "talk", "media", "work", "work"]);
  assert.deepEqual(["Calculadora", "Configuración", "Cámara", "Bloc de notas", "Panel de control"].map(is), ["tools", "tools", "media", "tools", "tools"]);
  // Only where a word starts: "Barcode" is no Code, "Password" no Word.
  assert.deepEqual(["Barcode", "Password Safe", "Zzz"].map(is), ["other", "other", "other"]);
});

test("a name that tells nothing leaves it to the id", () => {
  assert.equal(guessCategory(app("Rechenhilfe", "shell:AppsFolder\\Microsoft.WindowsCalculator_8wekyb3d8bbwe!App")), "tools");
  assert.equal(guessCategory(app("Diseño 3", "C:\\Apps\\blender.exe")), "create");
});

test("the user's own category wins, and only real ones are kept", () => {
  const own = normalizeCategories({ a: "games", b: "nonsense", c: 3 });
  assert.deepEqual(own, { a: "games" });
  assert.deepEqual(normalizeCategories([1]), {});
  assert.equal(categoryOf({ id: "a", name: "Excel" }, own), "games");
  assert.deepEqual(byCategory([app("Excel", "a"), app("Steam", "s"), app("Zzz", "z")], own).map((c) => [c.id, c.apps.length]), [["games", 2], ["other", 1]]);
  // Pins, which are a name and an id, keep their own order in it.
  assert.deepEqual(byCategory([{ id: "s", name: "Steam" }, { id: "a", name: "Excel" }], own), [{ id: "games", apps: [{ id: "s", name: "Steam" }, { id: "a", name: "Excel" }] }]);
});
