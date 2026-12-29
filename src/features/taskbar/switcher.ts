// Crest's Alt+Tab (src-tauri taskbar/switcher.rs): what each key chooses and where each look puts the windows. Everything here is in CSS px
// at 100 % of Crest's scale, from the top left of the look's own panel.

import type { SwitchLook } from "./model";

/** An open window as Rust lists it, the last used first; its size on the screen, 0 when unknown, and its app: `pin` the entry with its icon. */
export interface SwitchWindow {
  id: number;
  title: string;
  minimized: boolean;
  w: number;
  h: number;
  key: string;
  name: string;
  pin: string | null;
}
export type SwitchDir = "left" | "right" | "up" | "down";
/** One key, as Rust sends it. `front`: the first window is the one in front, so the switcher starts on the next. */
export type SwitchEvent =
  | { kind: "open"; windows: SwitchWindow[]; front: boolean; back: boolean }
  | { kind: "step"; back: boolean }
  | { kind: "move"; dir: SwitchDir }
  | { kind: "close" }
  | { kind: "commit" }
  | { kind: "cancel" };

export interface Room {
  w: number;
  h: number;
}
export interface SwitchBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

const round = (n: number, by: number) => ((n % by) + by) % by;
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

/** The windows of each app as indexes into the list, the apps by their last used window. */
export function appsOf(windows: SwitchWindow[]): number[][] {
  const apps = new Map<string, number[]>();
  windows.forEach((w, i) => apps.set(w.key, [...(apps.get(w.key) ?? []), i]));
  return [...apps.values()];
}

/** The window the switcher opens on: the one before the one in front, or the last with Shift. By app, another app's. */
export function firstAt(windows: SwitchWindow[], front: boolean, back: boolean, look: SwitchLook): number {
  if (!front && !back) return 0;
  return stepAt(windows, 0, back, look);
}

/** Tab, or Shift+Tab with `back`: the next window round the list; by app, the next app's last used one, or the next window of the only app. */
export function stepAt(windows: SwitchWindow[], at: number, back: boolean, look: SwitchLook): number {
  const by = back ? -1 : 1;
  if (!windows.length) return 0;
  if (look !== "icons") return round(at + by, windows.length);
  const apps = appsOf(windows);
  if (apps.length === 1) return round(at + by, windows.length);
  return apps[round(apps.findIndex((a) => a.includes(at)) + by, apps.length)][0];
}

/** An arrow: across, as Tab; up and down, the nearest tile of the next row, or the next window of the same app. */
export function moveAt(windows: SwitchWindow[], at: number, dir: SwitchDir, look: SwitchLook, room: Room): number {
  const back = dir === "left" || dir === "up";
  if (dir === "left" || dir === "right" || look === "carousel") return stepAt(windows, at, back, look);
  if (look === "icons") {
    const own = appsOf(windows).find((a) => a.includes(at)) ?? [at];
    return own[round(own.indexOf(at) + (back ? -1 : 1), own.length)];
  }
  const { rows, tiles } = gridLayout(windows, at, room);
  if (rows.length < 2) return at;
  const next = rows[round(rows.findIndex((r) => r.includes(at)) + (back ? -1 : 1), rows.length)];
  const middle = (i: number) => tiles[i].x + tiles[i].w / 2;
  return next.reduce((best, i) => (Math.abs(middle(i) - middle(at)) < Math.abs(middle(best) - middle(at)) ? i : best));
}

/** The list without window `at`, and the choice after it: by app, another window of the same app first; null with none left. */
export function closeAt(windows: SwitchWindow[], at: number, look: SwitchLook): { windows: SwitchWindow[]; at: number } | null {
  const rest = windows.filter((_, i) => i !== at);
  if (!rest.length) return null;
  const own = look === "icons" ? rest.findIndex((w) => w.key === windows[at].key) : -1;
  return { windows: rest, at: own >= 0 ? own : Math.min(at, rest.length - 1) };
}

/** A window's width over its height, held to what a tile can show; a usual window's while it is unknown. */
export const ratioOf = (w: Pick<SwitchWindow, "w" | "h">) => (w.w > 0 && w.h > 0 ? clamp(w.w / w.h, 0.6, 2.2) : 1.6);

/** Of `n` items in a line of which only `fits` show: the first and the one past the last, `at` among them. */
export function windowed(n: number, at: number, fits: number): [number, number] {
  const show = clamp(fits, 1, Math.max(1, n));
  const from = clamp(at - Math.floor(show / 2), 0, Math.max(0, n - show));
  return [from, Math.min(n, from + show)];
}

/** The mosaic: panel 1040 wide at most until its rows no longer fit, round a tile's icon and title over its picture. */
export const GRID = { w: 1040, pad: 28, gap: 12, tile: 10, head: 30, below: 8, hints: 40, heights: [140, 120, 100, 84, 70], least: 130 };

export interface GridLayout {
  w: number;
  h: number;
  /** Every window's tile, those of rows off the panel too (`shown` says which are drawn), and its picture's height. */
  tiles: SwitchBox[];
  picture: number;
  rows: number[][];
  shown: Set<number>;
}

export function gridLayout(windows: SwitchWindow[], at: number, room: Room): GridLayout {
  const { pad, gap, tile, head, below, hints, heights, least } = GRID;
  const most = room.h * 0.86, wide = Math.max(least + 2 * pad, room.w * 0.94);
  const lay = (picture: number, panel: number) => {
    const inner = panel - 2 * pad;
    const widths = windows.map((w) => Math.min(inner, Math.max(least, Math.round(picture * ratioOf(w))) + 2 * tile));
    const rows: number[][] = [];
    let used = Infinity;
    widths.forEach((w, i) => {
      if (used + gap + w > inner) {
        rows.push([]);
        used = -gap;
      }
      rows[rows.length - 1].push(i);
      used += gap + w;
    });
    const row = picture + head + below + 2 * tile;
    return { picture, panel, widths, rows, row, h: 2 * pad + rows.length * row + (rows.length - 1) * gap + hints };
  };
  const tries = heights.flatMap((p) => [Math.min(GRID.w, wide), wide].map((w) => [p, w] as const));
  let laid = lay(...tries[0]);
  for (const t of tries.slice(1)) {
    if (laid.h <= most) break;
    laid = lay(...t);
  }
  const { picture, widths, rows, row } = laid;
  // More rows than fit even so: those round the chosen one.
  const fits = Math.max(1, Math.floor((most - 2 * pad - hints + gap) / (row + gap)));
  const [from, to] = windowed(rows.length, rows.findIndex((r) => r.includes(at)), fits);
  const lines = rows.map((r) => r.reduce((sum, i) => sum + widths[i] + gap, -gap));
  // As wide as its widest row, so a few windows leave no empty glass; the keys' line needs its room.
  const w = Math.min(laid.panel, Math.max(480, Math.max(...lines) + 2 * pad));
  const tiles: SwitchBox[] = [];
  rows.forEach((r, n) => {
    let x = Math.round((w - lines[n]) / 2);
    for (const i of r) {
      tiles[i] = { x, y: pad + (n - from) * (row + gap), w: widths[i], h: row };
      x += widths[i] + gap;
    }
  });
  const count = to - from;
  return { w, h: 2 * pad + count * row + (count - 1) * gap + hints, tiles, picture, rows, shown: new Set(rows.slice(from, to).flat()) };
}

/** Where a grid's tile has its window's picture. */
export const gridPicture = (t: SwitchBox, picture: number): SwitchBox => ({ x: t.x + GRID.tile, y: t.y + GRID.tile + GRID.head + GRID.below, w: t.w - 2 * GRID.tile, h: picture });

/** By app: a line of icons with their names, and under it the chosen app's windows in a panel of their own. */
export const ICONS = { icon: 92, cell: 124, least: 76, pad: 24, name: 30, between: 16, picture: 220, head: 30, gap: 16, tile: 10 };

export interface IconsLayout {
  /** The icons' panel, the apps it shows ([from, to)) and each one's cell and icon. */
  icons: SwitchBox;
  range: [number, number];
  cell: number;
  icon: number;
  /** The windows' panel, those it shows and each one's tile from that panel's own corner; both panels from the corner of what holds them. */
  windows: SwitchBox;
  tiles: { i: number; box: SwitchBox; picture: SwitchBox }[];
  w: number;
  h: number;
}

export function iconsLayout(windows: SwitchWindow[], at: number, room: Room): IconsLayout {
  const { pad, between, gap, tile, head } = ICONS;
  const wide = room.w * 0.92 - 2 * pad;
  const apps = appsOf(windows), app = apps.findIndex((a) => a.includes(at));
  const cell = Math.floor(clamp(wide / Math.max(1, apps.length), ICONS.least, ICONS.cell));
  const range = windowed(apps.length, app, Math.floor(wide / cell));
  const icon = Math.round((cell * ICONS.icon) / ICONS.cell);
  const iconsW = (range[1] - range[0]) * cell + 2 * pad, iconsH = icon + ICONS.name + 2 * pad;

  const own = apps[app] ?? [];
  const span = (h: number, list: number[]) => list.reduce((sum, i) => sum + Math.round(h * ratioOf(windows[i])) + 2 * tile + gap, -gap);
  const most = Math.max(90, Math.min(ICONS.picture, room.h * 0.86 - iconsH - between - 2 * pad - head - 2 * tile));
  // Lower pictures first, then only the windows round the chosen one.
  let h = most;
  while (h > 90 && span(h, own) > wide) h -= 10;
  let show = own.length;
  const chosen = own.indexOf(at);
  let [from, to] = windowed(own.length, chosen, show);
  while (show > 1 && span(h, own.slice(from, to)) > wide) [from, to] = windowed(own.length, chosen, --show);
  let x = pad;
  const tiles = own.slice(from, to).map((i) => {
    const pw = Math.min(Math.round(h * ratioOf(windows[i])), Math.floor(wide) - 2 * tile), box = { x, y: pad, w: pw + 2 * tile, h: h + head + 2 * tile };
    x += box.w + gap;
    return { i, box, picture: { x: box.x + tile, y: pad + tile + head, w: pw, h } };
  });
  const winW = x - gap + pad, winH = h + head + 2 * tile + 2 * pad;
  const w = Math.max(iconsW, winW);
  return {
    icons: { x: Math.round((w - iconsW) / 2), y: 0, w: iconsW, h: iconsH },
    range,
    cell,
    icon,
    windows: { x: Math.round((w - winW) / 2), y: iconsH + between, w: winW, h: winH },
    tiles,
    w,
    h: iconsH + between + winH,
  };
}

/** The carousel's pictures from the middle outwards, on a 1920 × 1080 screen: how far, how tall, how opaque. */
const CAROUSEL = [
  { x: 0, h: 420, alpha: 1 },
  { x: 582, h: 190, alpha: 0.75 },
  { x: 864, h: 96, alpha: 0.45 },
] as const;

/** The way round `n` windows from `from` to `to`, the shorter one; two have no way round. */
export function around(by: number, n: number): number {
  if (n < 3) return by;
  const r = round(by, n);
  return r > n / 2 ? r - n : r;
}

/** Where the window `off` places from the middle shows on a screen of `room` px, `off` between two places while the carousel turns; null when it does not. */
export function carouselBox(off: number, n: number, ratio: number, room: Room): (SwitchBox & { alpha: number }) | null {
  const far = Math.abs(off), last = CAROUSEL.length - 1;
  const from = CAROUSEL[Math.min(last, Math.floor(far))], to = CAROUSEL[Math.min(last, Math.floor(far) + 1)], part = far - Math.floor(far);
  const mix = (a: number, b: number) => a + (b - a) * part;
  // Past the last place it fades where it is, and near the far side of the round, where it changes sides, too.
  const side = n < 3 ? 1 : clamp((n / 2 - far) * 2, 0, 1);
  const alpha = mix(from.alpha, to.alpha) * (far > last ? clamp(1 - (far - last) * 5, 0, 1) : 1) * side;
  if (alpha < 0.03) return null;
  const k = clamp(Math.min(room.w / 1920, room.h / 1080), 0.3, 1.4);
  const h = mix(from.h, to.h) * k, w = Math.min(h * ratio, (h * 16) / 9);
  // A window wider than its place keeps its own proportions in it.
  const tall = w / ratio;
  const x = room.w / 2 + Math.sign(off) * mix(from.x, to.x) * k;
  return { x: Math.round(x - w / 2), y: Math.round(room.h * 0.44 - tall / 2), w: Math.round(w), h: Math.round(tall), alpha: Math.round(alpha * 100) / 100 };
}

/** How far down the middle picture ends at its tallest: the title goes below it. */
export const carouselFoot = (room: Room) => Math.round(room.h * 0.44 + (CAROUSEL[0].h * clamp(Math.min(room.w / 1920, room.h / 1080), 0.3, 1.4)) / 2);
