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

export interface StartLook {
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
/** Up to the size the icons are read at (launcher.rs ICON_PX): past it they blur. */
export const START_ICON = [24, 64] as const;

export const START_LOOK: StartLook = { cols: 6, rows: 3, iconSize: 40, names: true, shape: "original", plate: "neutral", gray: false, spacing: "normal", place: "center" };

/** Ready looks; each leaves where the menu opens as it is. */
export const START_PRESETS = {
  classic: { cols: 6, rows: 3, iconSize: 40, names: true, shape: "original", plate: "neutral", gray: false, spacing: "normal" },
  dense: { cols: 8, rows: 5, iconSize: 28, names: true, shape: "original", plate: "neutral", gray: false, spacing: "compact" },
  large: { cols: 5, rows: 3, iconSize: 60, names: true, shape: "original", plate: "neutral", gray: false, spacing: "normal" },
  icons: { cols: 8, rows: 4, iconSize: 48, names: false, shape: "circle", plate: "neutral", gray: false, spacing: "normal" },
  colour: { cols: 6, rows: 3, iconSize: 52, names: true, shape: "round", plate: "app", gray: false, spacing: "normal" },
} as const satisfies Record<string, Omit<StartLook, "place">>;
export type StartPreset = keyof typeof START_PRESETS;

/** The ready look in use, or null once anything of it was changed. */
export const presetOf = (look: StartLook): StartPreset | null =>
  (Object.keys(START_PRESETS) as StartPreset[]).find((k) => Object.entries(START_PRESETS[k]).every(([key, v]) => look[key as keyof StartLook] === v)) ?? null;

export function normalizeStartLook(v: unknown): StartLook {
  const s = (typeof v === "object" && v !== null ? v : {}) as Record<string, unknown>, d = START_LOOK;
  const int = (x: unknown, [min, max]: readonly [number, number], or: number) => (typeof x === "number" && Number.isFinite(x) ? Math.round(Math.min(max, Math.max(min, x))) : or);
  const one = <T extends string>(all: readonly T[], x: unknown, or: T) => (all.includes(x as T) ? (x as T) : or);
  return {
    cols: int(s.cols, START_COLS, d.cols),
    rows: int(s.rows, START_ROWS, d.rows),
    iconSize: int(s.iconSize, START_ICON, d.iconSize),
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
const PAD = 32;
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

/** The menu's size at 100 %, before it is held to its monitor (panelModel.ts fitPanel): with as many `lists` under the grid. */
export function startSize(look: StartLook, lists: number): { w: number; h: number } {
  const cell = startCell(look);
  return {
    w: Math.max(MIN_W, PAD + look.cols * cell.w + (look.cols - 1) * START_GAP),
    h: REST + look.rows * cell.h + (look.rows - 1) * START_GAP + lists * LIST,
  };
}

/** The columns of the lists, All apps and Recently opened, in a menu `w` wide: two, and one more for each 300 px past them. */
export const startListCols = (w: number): number => Math.max(2, Math.floor((w - PAD) / 280));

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
