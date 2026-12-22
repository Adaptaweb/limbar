// Mica's tone (mica.ts), and Acrylic's (the glass's veil, BarGlass.tsx and GlassLayer.tsx). Pure, so node --test runs it.

import type { Rgba } from "./color.ts";

const luma = (c: Rgba) => (0.299 * c.r + 0.587 * c.g + 0.114 * c.b) / 255;

/** Windows' own Mica tones: #202020 on a dark theme and #f3f3f3 on a light one. Pure black or white has no room for a colour. */
const DARK = 32 / 255, LIGHT = 243 / 255;

/** The background as Mica takes it: a darker one raised towards white to DARK, a lighter one lowered towards black to LIGHT. */
export function micaBase(c: Rgba): Rgba {
  const l = luma(c);
  const mix = (to: number, share: number): Rgba => ({ r: Math.round(c.r + (to - c.r) * share), g: Math.round(c.g + (to - c.g) * share), b: Math.round(c.b + (to - c.b) * share), a: 1 });
  if (l < DARK) return mix(255, (DARK - l) / (1 - l));
  if (l > LIGHT) return mix(0, 1 - LIGHT / l);
  return { ...c, a: 1 };
}

/** The same tone for a shader's colour, 0 to 1 a channel. */
export function glTone([r, g, b]: readonly [number, number, number, ...number[]]): [number, number, number] {
  const c = micaBase({ r: r * 255, g: g * 255, b: b * 255, a: 1 });
  return [c.r / 255, c.g / 255, c.b / 255];
}

/** The share of the plain tone over the wallpaper's colours, for the slider's 0 to 100: never all of either. */
export const micaTint = (clear: number): number => 0.9 - 0.65 * (Math.min(100, Math.max(0, clear)) / 100);
