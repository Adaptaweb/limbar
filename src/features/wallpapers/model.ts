// The Wallpapers tool's settings. Pure, so the saved shape can be repaired and tested without the app around it.

export type WallSource = "crest" | "folder";
export type WallFit = "fill" | "fit" | "span";
/** The automatic change, minutes: off, every 15 minutes, every hour, every day. */
export const EVERY = [0, 15, 60, 1440] as const;
export type WallEvery = (typeof EVERY)[number];

/** The videos behind the icons (wallpaper_live.rs): their folder, the file for every screen, and a screen's own by its id; "" is none. */
export interface LiveWallpapers {
  folder: string;
  all: string;
  screens: Record<string, string>;
}

/** Crest's collection or a folder (any path: Rust checks it), how a picture fills the screen, the automatic change, and the videos. */
export interface WallpaperSettings {
  source: WallSource;
  folder: string;
  fit: WallFit;
  every: WallEvery;
  live: LiveWallpapers;
}

export const WALLPAPER_DEFAULTS: WallpaperSettings = { source: "crest", folder: "", fit: "fill", every: 0, live: { folder: "", all: "", screens: {} } };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

const str = (v: unknown) => (typeof v === "string" ? v : "");

function normalizeLive(v: unknown): LiveWallpapers {
  const s = isObj(v) ? v : {};
  const screens = Object.entries(isObj(s.screens) ? s.screens : {}).filter((e): e is [string, string] => typeof e[1] === "string");
  return { folder: str(s.folder), all: str(s.all), screens: Object.fromEntries(screens) };
}

/** The video a screen plays, "" for its picture. */
export const liveOn = (live: LiveWallpapers, screen: string): string => live.screens[screen] ?? live.all;

/** `file` ("" for none) on one screen, or on every screen with `screen` null, where a screen's own choice ends. */
export const withLive = (live: LiveWallpapers, screen: string | null, file: string): LiveWallpapers =>
  screen === null ? { ...live, all: file, screens: {} } : { ...live, screens: { ...live.screens, [screen]: file } };

/** Saved settings as valid ones: an unknown value takes its default. */
export function normalizeWallpapers(v: unknown): WallpaperSettings {
  const s = isObj(v) ? v : {}, d = WALLPAPER_DEFAULTS;
  return {
    source: s.source === "folder" ? "folder" : d.source,
    folder: typeof s.folder === "string" ? s.folder : d.folder,
    fit: s.fit === "fit" || s.fit === "span" ? s.fit : d.fit,
    every: EVERY.includes(s.every as WallEvery) ? (s.every as WallEvery) : d.every,
    live: normalizeLive(s.live),
  };
}

/**
 * Milliseconds until the automatic change moves on, `at` the last change (0: none yet), `every` its minutes, null while it is off. Never
 * more than the interval, so a clock set back cannot hold it for days; 0 when it is late.
 */
export function dueIn(at: number, every: WallEvery, now: number): number | null {
  if (!every) return null;
  const span = every * 60_000;
  return at ? Math.min(span, Math.max(0, at + span - now)) : span;
}

/** A path's last part, a file's or a folder's name, whichever separator it uses. */
export function baseName(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, "");
  return trimmed.slice(Math.max(trimmed.lastIndexOf("\\"), trimmed.lastIndexOf("/")) + 1) || path;
}
