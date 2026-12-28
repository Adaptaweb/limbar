// How Crest's Start menu looks: its grid, its icons and where it opens, set in Settings → Start menu. Pure, so it runs under the
// tests; the menu (window/StartPanel.tsx) and the drawing of it in the settings read their measures from here.

export const START_SHAPES = ["original", "circle", "round", "square"] as const;
export type StartShape = (typeof START_SHAPES)[number];
export const START_PLATES = ["neutral", "accent", "app"] as const;
export type StartPlate = (typeof START_PLATES)[number];
export const START_SPACINGS = ["compact", "normal", "wide"] as const;
export type StartSpacing = (typeof START_SPACINGS)[number];
export const START_PLACES = ["center", "button"] as const;
export type StartPlace = (typeof START_PLACES)[number];

/** The menu over the bar, a panel in the very middle of the screen, or the whole screen, as a Mac's Launchpad. */
export const START_LAYOUTS = ["menu", "center", "full"] as const;
export type StartLayout = (typeof START_LAYOUTS)[number];
/** The grid of one layout: what fits a menu is lost on a whole screen. */
export interface StartGrid {
  cols: number;
  rows: number;
  iconSize: number;
}

/** The centred panel's size, in per cent of its monitor. */
export interface StartPanelSize {
  w: number;
  h: number;
}

export interface StartLook {
  layout: StartLayout;
  /** The centred panel's own size; null follows its grid. */
  panel: StartPanelSize | null;
  /** The grids of the two large layouts; the menu's own is `cols`, `rows` and `iconSize` below (drawnLook). */
  grids: Record<Exclude<StartLayout, "menu">, StartGrid>;
  /** Apps in a row and the rows in sight: the menu grows with both, and more rows scroll. */
  cols: number;
  rows: number;
  /** px at 100 %. */
  iconSize: number;
  names: boolean;
  /** "original" leaves each icon as its app drew it; the others put it on a plate of that shape. */
  shape: StartShape;
  /** The plate's colour: a plain fill, the theme's accent, or the main colour of the app's own icon. */
  plate: StartPlate;
  gray: boolean;
  spacing: StartSpacing;
  /** In the middle of its monitor, or over the Start button. */
  place: StartPlace;
}

export const START_COLS = [4, 10] as const;
export const START_ROWS = [2, 6] as const;
export const START_ICON = [24, 160] as const;
export const START_PANEL = [30, 95] as const;
/** The edge the icons are read at by default (launcher.rs ICON_PX), device px: drawn larger, they come from the large ones (LARGE_PX). */
const READ_AT = 64;

export const START_LOOK: StartLook = { layout: "menu", panel: null, grids: { center: { cols: 6, rows: 4, iconSize: 64 }, full: { cols: 7, rows: 4, iconSize: 64 } }, cols: 6, rows: 3, iconSize: 40, names: true, shape: "original", plate: "neutral", gray: false, spacing: "normal", place: "center" };

/** Ready looks; each leaves where the menu opens as it is. */
export const START_PRESETS = {
  classic: { cols: 6, rows: 3, iconSize: 40, names: true, shape: "original", plate: "neutral", gray: false, spacing: "normal" },
  dense: { cols: 8, rows: 5, iconSize: 28, names: true, shape: "original", plate: "neutral", gray: false, spacing: "compact" },
  large: { cols: 5, rows: 3, iconSize: 60, names: true, shape: "original", plate: "neutral", gray: false, spacing: "normal" },
  icons: { cols: 8, rows: 4, iconSize: 48, names: false, shape: "circle", plate: "neutral", gray: false, spacing: "normal" },
  colour: { cols: 6, rows: 3, iconSize: 52, names: true, shape: "round", plate: "app", gray: false, spacing: "normal" },
} as const satisfies Record<string, Omit<StartLook, "place" | "layout" | "panel" | "grids">>;
export type StartPreset = keyof typeof START_PRESETS;

/** The ready look in use, or null once anything of it was changed. */
export const presetOf = (look: StartLook): StartPreset | null =>
  (Object.keys(START_PRESETS) as StartPreset[]).find((k) => Object.entries(START_PRESETS[k]).every(([key, v]) => drawnLook(look)[key as keyof StartLook] === v)) ?? null;

/** The look with the grid of the layout in use in place of the menu's: what is drawn. */
export const drawnLook = (look: StartLook): StartLook => (look.layout === "menu" ? look : { ...look, ...look.grids[look.layout] });

/** A change to the look as it is drawn: a grid goes to the layout in use, and the other layouts keep theirs. */
export function changeLook(look: StartLook, patch: Partial<Omit<StartLook, "grids">>): StartLook {
  const next = { ...look, ...patch }, { layout } = next;
  if (layout === "menu") return next;
  const { cols, rows, iconSize } = { ...look.grids[layout], ...patch };
  return { ...next, cols: look.cols, rows: look.rows, iconSize: look.iconSize, grids: { ...look.grids, [layout]: { cols, rows, iconSize } } };
}

export function normalizeStartLook(v: unknown): StartLook {
  const s = (typeof v === "object" && v !== null ? v : {}) as Record<string, unknown>, d = START_LOOK;
  const int = (x: unknown, [min, max]: readonly [number, number], or: number) => (typeof x === "number" && Number.isFinite(x) ? Math.round(Math.min(max, Math.max(min, x))) : or);
  const one = <T extends string>(all: readonly T[], x: unknown, or: T) => (all.includes(x as T) ? (x as T) : or);
  const grid = (x: unknown, or: StartGrid): StartGrid => {
    const g = (typeof x === "object" && x !== null ? x : {}) as Record<string, unknown>;
    return { cols: int(g.cols, START_COLS, or.cols), rows: int(g.rows, START_ROWS, or.rows), iconSize: int(g.iconSize, START_ICON, or.iconSize) };
  };
  const p = (typeof s.panel === "object" ? s.panel : null) as Record<string, unknown> | null;
  const grids = (typeof s.grids === "object" && s.grids !== null ? s.grids : {}) as Record<string, unknown>;
  return {
    layout: one(START_LAYOUTS, s.layout, d.layout),
    panel: p && { w: int(p.w, START_PANEL, 60), h: int(p.h, START_PANEL, 70) },
    grids: { center: grid(grids.center, d.grids.center), full: grid(grids.full, d.grids.full) },
    ...grid(s, d),
    names: s.names !== false,
    shape: one(START_SHAPES, s.shape, d.shape),
    plate: one(START_PLATES, s.plate, d.plate),
    gray: s.gray === true,
    spacing: one(START_SPACINGS, s.spacing, d.spacing),
    place: one(START_PLACES, s.place, d.place),
  };
}

/** The room round an icon in its cell, px: above and below, and at its sides, where a name needs more. */
const ROOM: Record<StartSpacing, { y: number; x: number; named: number }> = {
  compact: { y: 12, x: 14, named: 44 },
  normal: { y: 22, x: 24, named: 54 },
  wide: { y: 36, x: 40, named: 72 },
};
/** A name's line and the gap over it. */
const NAME = 22;
export const START_GAP = 4;
/** The panel's padding at both sides. */
export const START_PAD = 32;
/** All of the menu but the grid and the two lists under it, Recently installed and Recently opened: the field, the heads, the footer. */
const REST = 180;
/** One of those lists with its head. */
const LIST = 140;
/** The least the footer and the heads need. */
const MIN_W = 480;

export function startCell({ iconSize, names, spacing }: StartLook): { w: number; h: number } {
  const room = ROOM[spacing];
  return { w: iconSize + (names ? room.named : room.x), h: iconSize + room.y + (names ? NAME : 0) };
}

/** The columns of `look` that fit in `w` px, one at least: large icons in a narrow panel get fewer instead of running into each other. */
export const fitCols = (look: StartLook, w: number): number => Math.max(1, Math.min(look.cols, Math.floor((w + START_GAP) / (startCell(look).w + START_GAP))));

/** Whether the look's icons, at `ratio` device px each, are drawn past the size they are read at by default. */
export const wantsLarge = (look: StartLook, ratio: number): boolean => startGlyph(look.shape, look.iconSize) * ratio > READ_AT;

/** The menu's size at 100 %, before it is held to its monitor (panelModel.ts fitPanel): with as many `lists` under the grid. */
export function startSize(look: StartLook, lists: number): { w: number; h: number } {
  const cell = startCell(look);
  return {
    w: Math.max(MIN_W, START_PAD + look.cols * cell.w + (look.cols - 1) * START_GAP),
    h: REST + look.rows * cell.h + (look.rows - 1) * START_GAP + lists * LIST,
  };
}

/** The centred panel: its padding at both sides, and all of it but the grid: the field, the chips and the room under them. */
export const CENTER_PAD = 28;
const CENTER_REST = 168;
/** The least its field and its buttons need. */
const CENTER_MIN = 620;

/** The centred panel's size at 100 %, for a look as drawn (drawnLook) on a monitor of `screen` px, before it is held to it. */
export function centerSize(look: StartLook, screen: { w: number; h: number }): { w: number; h: number } {
  const cell = startCell(look);
  // Its own size, with room for the field and one row at least.
  if (look.panel) return { w: Math.max(CENTER_MIN, Math.round((screen.w * look.panel.w) / 100)), h: Math.max(CENTER_REST + cell.h, Math.round((screen.h * look.panel.h) / 100)) };
  return {
    w: Math.max(CENTER_MIN, 2 * CENTER_PAD + look.cols * cell.w + (look.cols - 1) * START_GAP),
    h: CENTER_REST + look.rows * cell.h + (look.rows - 1) * START_GAP,
  };
}

/** The whole screen: the room over the grid (the field, clear of the notch), under it (the pages' dots) and at its sides, px. */
export const FULL_TOP = 132;
export const FULL_BOTTOM = 56;
const FULL_SIDE = 64;
/** How far a cell may spread on a large screen. */
const SPREAD = 1.4;

/** One page of the whole screen in `room`: as many columns and rows as asked for that fit, spread out while there is room. */
export function fullGrid(look: StartLook, room: { w: number; h: number }): { cols: number; rows: number; cellW: number; cellH: number } {
  const cell = startCell(look), w = room.w - 2 * FULL_SIDE, h = room.h - FULL_TOP - FULL_BOTTOM;
  const cols = Math.max(1, Math.min(look.cols, Math.floor(w / cell.w))), rows = Math.max(1, Math.min(look.rows, Math.floor(h / cell.h)));
  return { cols, rows, cellW: Math.floor(Math.min(w / cols, cell.w * SPREAD)), cellH: Math.floor(Math.min(h / rows, cell.h * SPREAD)) };
}

/** The columns of the lists, All apps and Recently opened, in a menu `w` wide: two, and one more for each 300 px past them. */
export const startListCols = (w: number): number => Math.max(2, Math.floor((w - START_PAD) / 280));

/** The corner of a plate, or of a folder, `size` px wide. */
export const startRadius = (shape: StartShape, size: number): number => size * (shape === "circle" ? 0.5 : shape === "square" ? 0.12 : 0.28);
/** The app's picture on its plate: a square in a circle needs more room round it. */
export const startGlyph = (shape: StartShape, size: number): number => (shape === "original" ? size : Math.round(size * (shape === "circle" ? 0.58 : 0.66)));

/**
 * The main colour of a picture's RGBA pixels as [r, g, b], or null for one with none (black, white and grey). Weighted by how strong
 * each pixel's colour is and split by hue, so a red and green icon gives one of them and not the brown between.
 */
export function mainColour(px: ArrayLike<number>): [number, number, number] | null {
  const bins = Array.from({ length: 12 }, () => [0, 0, 0, 0]);
  let seen = 0;
  for (let i = 0; i + 3 < px.length; i += 4) {
    const [r, g, b, a] = [px[i], px[i + 1], px[i + 2], px[i + 3]];
    if (a < 128) continue;
    seen++;
    const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
    if (d < 40) continue;
    const hue = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    const bin = bins[Math.floor(hue * 2) % 12], w = d / 255;
    bin[0] += r * w;
    bin[1] += g * w;
    bin[2] += b * w;
    bin[3] += w;
  }
  const best = bins.reduce((x, y) => (y[3] > x[3] ? y : x));
  // A speck of colour on a grey icon is not its colour.
  if (best[3] < seen * 0.03 || best[3] === 0) return null;
  return [0, 1, 2].map((c) => Math.round(best[c] / best[3])) as [number, number, number];
}
