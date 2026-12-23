// Crest's Start menu: the search over the Start list, made for a few letters and Enter, what it learns from what is started, and the
// apps pinned in it. Pure, so it runs under the tests; the panel is window/StartPanel.tsx.

import type { Favorite, LauncherApp } from "../../launcher/apps.ts";
import { fold } from "../../settings/search.ts";

/** The pins the menu starts with, until the user changes them. */
export const START_PINS = 18;
/** The apps under Recently opened at least: two rows of two, wider in a wide menu (look.ts startListCols). */
export const START_RECENT = 4;

/** An app with its name made ready once, so a key only compares: folded, its words, and their first letters. */
export interface Indexed {
  app: LauncherApp;
  name: string;
  words: string[];
  /** The words with a joined name taken apart at its capitals ("PowerShell": power, shell), for the letters across them. */
  parts: string[];
  initials: string;
}

export function indexApps(apps: readonly LauncherApp[]): Indexed[] {
  return apps.map((app) => {
    const name = fold(app.name).trim();
    const split = (s: string) => fold(s).split(/[\s\-_.:()+&/]+/).filter(Boolean);
    const parts = split(app.name.replace(/(\p{Ll})(\p{Lu})/gu, "$1 $2"));
    return { app, name, words: [...new Set([...split(app.name), ...parts])], parts, initials: parts.map((w) => w[0]).join("") };
  });
}

/** How often each app was started from the menu, fading by half every HALF_LIFE, and when it was last (ms). */
export type Uses = Record<string, { n: number; at: number }>;
const HALF_LIFE = 30 * 24 * 60 * 60 * 1000;
/** The apps remembered at most: the ones used least go. */
const USES_MAX = 100;

/** How much an app is used at `now`. */
export const weightOf = (uses: Uses, id: string, now: number): number => {
  const u = Object.hasOwn(uses, id) ? uses[id] : undefined;
  return u ? u.n * 0.5 ** (Math.max(0, now - u.at) / HALF_LIFE) : 0;
};

/** The uses once `id` was started at `now`. */
export function countUse(uses: Uses, id: string, now: number): Uses {
  const next: Uses = { ...uses, [id]: { n: weightOf(uses, id, now) + 1, at: now } };
  const ids = Object.keys(next);
  if (ids.length <= USES_MAX) return next;
  const kept = ids.sort((a, b) => weightOf(next, b, now) - weightOf(next, a, now)).slice(0, USES_MAX);
  if (!kept.includes(id)) kept[kept.length - 1] = id;
  return Object.fromEntries(kept.map((k) => [k, next[k]]));
}

/** The uses as saved, anything that is not one dropped. */
export function readUses(raw: string | null): Uses {
  try {
    const v: unknown = JSON.parse(raw ?? "{}");
    if (typeof v !== "object" || v === null || Array.isArray(v)) return {};
    return Object.fromEntries(
      Object.entries(v).filter((e): e is [string, { n: number; at: number }] => Number.isFinite((e[1] as { n?: unknown } | null)?.n) && Number.isFinite((e[1] as { at?: unknown } | null)?.at)),
    );
  } catch {
    return {};
  }
}

/** Whether every letter of `q` comes in `name` in order, each jump landing on a word's start: "vscode" in "visual studio code". */
function skims({ parts: words }: Indexed, q: string): boolean {
  const from = (w: number, at: number): boolean => {
    if (at === q.length) return true;
    for (let i = w; i < words.length; i++) {
      let n = 0;
      while (n < words[i].length && words[i][n] === q[at + n]) n++;
      for (; n > 0; n--) if (from(i + 1, at + n)) return true;
    }
    return false;
  };
  return from(0, 0);
}

/** Whether `q` is one slip away from the start of `word`: a letter wrong, missing, extra, or two swapped. */
export function nearStart(q: string, word: string): boolean {
  let i = 0;
  while (i < q.length && q[i] === word[i]) i++;
  if (i === q.length) return true;
  const rest = (a: number, b: number) => word.startsWith(q.slice(a), b);
  return rest(i + 1, i + 1) || rest(i + 1, i) || rest(i, i + 1) || (q[i] === word[i + 1] && q[i + 1] === word[i] && rest(i + 2, i + 2));
}

/** How well an app fits the text, 0 the best; null when it does not. */
function tier(x: Indexed, q: string, typed: string[], joined: string): number | null {
  if (x.name === q) return 0;
  if (x.name.startsWith(q)) return 1;
  if (typed.every((w) => x.words.some((n) => n.startsWith(w)))) return 2;
  if (joined.length > 1 && (x.initials.startsWith(joined) || skims(x, joined))) return 3;
  if (typed.every((w) => x.name.includes(w))) return 4;
  // A slip only counts with letters enough to tell the word, and with its first letter right.
  if (joined.length > 3 && typed.length === 1 && x.words.some((n) => n[0] === q[0] && nearStart(q, n))) return 5;
  return null;
}

/** The weight at which an app started often passes one whose name fits a step better. */
const OFTEN = 3;

/** The apps for the text, best first: how the name fits, then what is started most, then the shorter name. */
export function findApps(index: readonly Indexed[], query: string, uses: Uses, now: number, limit = 8): LauncherApp[] {
  const q = fold(query).trim().replace(/\s+/g, " ");
  if (!q) return [];
  const typed = q.split(" ");
  const joined = typed.join("");
  return index
    .flatMap((x) => {
      const t = tier(x, q, typed, joined);
      if (t === null) return [];
      const weight = weightOf(uses, x.app.id, now);
      return [{ x, weight, rank: t > 1 && weight >= OFTEN ? t - 1 : t }];
    })
    .sort((a, b) => a.rank - b.rank || b.weight - a.weight || a.x.name.length - b.x.name.length || (a.x.name < b.x.name ? -1 : 1))
    .slice(0, limit)
    .map((r) => r.x.app);
}

/** The apps started last from the menu that are still installed, newest first. */
export const lastStarted = (apps: readonly LauncherApp[], uses: Uses, limit = START_RECENT): LauncherApp[] =>
  apps
    .filter((a) => Object.hasOwn(uses, a.id))
    .sort((a, b) => uses[b.id].at - uses[a.id].at)
    .slice(0, limit);

/** The apps used most, `limit` of them: with too few started from here yet, the pins fill the rest. */
export function mostUsed(apps: readonly LauncherApp[], uses: Uses, pins: readonly Favorite[], now: number, limit: number): Favorite[] {
  const used = apps.filter((a) => Object.hasOwn(uses, a.id)).sort((a, b) => weightOf(uses, b.id, now) - weightOf(uses, a.id, now));
  const out = new Map<string, Favorite>();
  for (const a of [...used, ...pins]) if (!out.has(a.id)) out.set(a.id, { id: a.id, name: a.name });
  return [...out.values()].slice(0, limit);
}

/** An app counts as recently installed this long. */
const NEW_FOR = 30 * 24 * 60 * 60 * 1000;

/** The apps installed last, newest first. */
export const lastInstalled = (apps: readonly LauncherApp[], now: number, limit = START_RECENT): LauncherApp[] =>
  apps
    .filter((a) => a.installed !== undefined && now - a.installed < NEW_FOR)
    .sort((a, b) => b.installed! - a.installed!)
    .slice(0, limit);

/** The lists under the pins the settings let show: neither with apps alone. */
export const startLists = (s: { startOnlyApps: boolean; startRecent: boolean; startInstalled: boolean }): { recent: boolean; installed: boolean } => ({
  recent: !s.startOnlyApps && s.startRecent,
  installed: !s.startOnlyApps && s.startInstalled,
});

/** Windows' own apps that fill the first pins, by a part of their id. */
const COMMON = [
  "Microsoft.Windows.Explorer",
  "windows.immersivecontrolpanel_",
  "MSEdge",
  "Microsoft.WindowsStore_",
  "Microsoft.Windows.Photos_",
  "Microsoft.WindowsCalculator_",
  "Microsoft.WindowsNotepad_",
  "Microsoft.WindowsTerminal_",
  "Microsoft.Paint_",
  "Microsoft.ScreenSketch_",
];

/** The pins until the user changes them: the bar's, the Launcher's, then Windows' own apps on this PC, a page of them. */
export function firstPins(bar: readonly Favorite[], launcher: readonly Favorite[], apps: readonly LauncherApp[]): Favorite[] {
  const common = COMMON.flatMap((part) => apps.find((a) => a.id.includes(part)) ?? []);
  const out = new Map<string, Favorite>();
  for (const a of [...bar, ...launcher, ...common]) if (!out.has(a.id)) out.set(a.id, { id: a.id, name: a.name });
  return [...out.values()].slice(0, START_PINS);
}

/** All the apps under their first letter, in the list's order; digits and signs under "#". */
export function byLetter(apps: readonly LauncherApp[]): { letter: string; apps: LauncherApp[] }[] {
  const groups = new Map<string, LauncherApp[]>();
  for (const a of apps) {
    const first = fold(a.name).trim()[0] ?? "";
    const letter = /\p{L}/u.test(first) ? first.toUpperCase() : "#";
    groups.set(letter, [...(groups.get(letter) ?? []), a]);
  }
  return [...groups].map(([letter, list]) => ({ letter, apps: list }));
}
