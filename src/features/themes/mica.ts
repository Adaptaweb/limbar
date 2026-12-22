// Mica (Theme → Surface): the desktop's picture on this window's monitor, heavily blurred and brought to the theme's lightness, so only
// its colours show and text reads on it as on the plain background. Baked once into a small picture per window, again when the
// wallpaper, the theme, the monitor or the slider changes: nothing is captured and nothing runs at rest. It stands still behind the
// app, as Windows' Mica does, so the windows between the desktop and Crest never show.

import { createStore } from "../../lib/store";
import { isNative, noWinApis } from "../../platform/native";
import { wallpapers } from "../../platform/services";
import { settings } from "../../settings/store";
import { contrastMore, reducedTransparency } from "../../notch/glass/media";
import { parseColor, type Rgba } from "./color";
import { activeTheme, forcedColors } from "./store";
import { micaBase, micaTint } from "./micaTone";

/** The baked pictures by the surface they stand for: the open panels' (the theme's background) and the closed notch's; w, h: the monitor's size, CSS px. */
interface Mica { open: string; closed: string; w: number; h: number }
const baked = createStore<Mica | null>(null);

/** The bake's width, px: the blur leaves nothing finer to lose. */
const WIDTH = 320;
/** The blur's radius, px of the bake. */
const BLUR = 18;

/** The wallpaper as last read, for the monitor `key` names. */
let picture: { key: string; image: HTMLImageElement | null } | null = null;
let reading = "";
let drawn = "";
let waiting = 0;

/** The window's monitor: another one has another place or size. */
const monitorKey = () => {
  const s = screen as Screen & { availLeft?: number; availTop?: number };
  return `${s.width}x${s.height}@${s.availLeft ?? 0},${s.availTop ?? 0}`;
};

const load = (src: string) =>
  new Promise<HTMLImageElement | null>((done) => {
    const image = new Image();
    image.onload = () => done(image);
    image.onerror = () => done(null);
    image.src = src;
  });

const css = (c: Rgba, a = 1) => `rgb(${c.r} ${c.g} ${c.b} / ${a})`;

/** One surface's picture: the wallpaper over the whole monitor (fill), blurred, at `base`'s lightness, under a veil of `base`. */
function bake(image: HTMLImageElement | null, base: Rgba, clear: number): string {
  const w = WIDTH, h = Math.max(1, Math.round((WIDTH * screen.height) / screen.width));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const c = canvas.getContext("2d");
  if (!c) return "none";
  const tone = micaBase(base);
  c.fillStyle = css(tone);
  c.fillRect(0, 0, w, h);
  if (image) {
    // Past the edges by the blur's reach, or they would fade.
    const m = BLUR * 2, k = Math.max((w + 2 * m) / image.naturalWidth, (h + 2 * m) / image.naturalHeight);
    const iw = image.naturalWidth * k, ih = image.naturalHeight * k;
    c.filter = `blur(${BLUR}px) saturate(1.1)`;
    c.drawImage(image, (w - iw) / 2, (h - ih) / 2, iw, ih);
    c.filter = "none";
    c.globalCompositeOperation = "luminosity";
    c.globalAlpha = 0.92;
    c.fillRect(0, 0, w, h);
    c.globalCompositeOperation = "source-over";
    c.globalAlpha = micaTint(clear);
    c.fillRect(0, 0, w, h);
  }
  return `url("${canvas.toDataURL("image/png")}")`;
}

function draw() {
  const { backdrop, backdropClear } = settings.get().themes;
  if (backdrop !== "mica") {
    window.clearTimeout(waiting);
    drawn = "";
    picture = null;
    if (baked.get()) baked.set(null);
    return;
  }
  // A page that is not shown yet can have a screen of no size: again shortly.
  window.clearTimeout(waiting);
  if (!screen.width || !screen.height) {
    waiting = window.setTimeout(draw, 500);
    return;
  }
  const key = monitorKey();
  if (picture?.key !== key) return read(key);
  const { vars } = activeTheme.get();
  const next = JSON.stringify([key, picture.image?.src.length, picture.image?.src.slice(-64), vars["--color-notch"], vars["--notch-closed"], backdropClear]);
  if (next === drawn) return;
  const open = parseColor(vars["--color-notch"]), closed = parseColor(vars["--notch-closed"]);
  if (!open || !closed) return;
  drawn = next;
  const first = bake(picture.image, open, backdropClear);
  baked.set({ open: first, closed: vars["--color-notch"] === vars["--notch-closed"] ? first : bake(picture.image, closed, backdropClear), w: screen.width, h: screen.height });
}

/** Reads the monitor's wallpaper, then draws; a plain colour or a picture that cannot be read leaves the theme's own tone. */
function read(key: string) {
  if (reading === key) return;
  reading = key;
  void wallpapers
    .backdrop()
    .catch(() => null)
    .then((src) => (src ? load(src) : null))
    .then((image) => {
      reading = "";
      picture = { key, image };
      draw();
    });
}

/** Follows the settings, the theme, the wallpaper and the window's monitor. Once per page. */
export function startMica() {
  if (noWinApis && isNative) return;
  draw();
  settings.subscribe(draw);
  activeTheme.subscribe(draw);
  wallpapers.onChanged(() => {
    picture = null;
    draw();
  });
  // A window that changes monitor changes its page's size or scale, or gets the focus there.
  addEventListener("resize", draw);
  addEventListener("focus", draw);
}

/**
 * Mica's CSS backgrounds, placed as if the picture lay over the monitor with the surface in its middle along `edge`; null while Mica is
 * off, not baked yet, or Windows asks for opaque surfaces.
 */
export function useMica(edge: "top" | "bottom" | "center" = "top"): { open: string; closed: string } | null {
  const mica = baked.use();
  const less = reducedTransparency.use(), more = contrastMore.use(), forced = forcedColors.use();
  if (!mica || less || more || forced) return null;
  const at = `center ${edge} / ${mica.w}px ${mica.h}px repeat`;
  return { open: `${mica.open} ${at}`, closed: `${mica.closed} ${at}` };
}
