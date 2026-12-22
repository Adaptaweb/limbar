// What the notch and the bar wear, from two settings. The app's surface (Theme → Surface, `backdrop`): Mica, the desktop's picture
// blurred, or Acrylic, the screen behind blurred, goes over everything: the bar, its panels and Start menu, the notch, its alerts and
// the settings window; the glass settings under it stay saved as they were for when it goes off. Without it, the notch can follow the
// taskbar's design (Panels in the bar's design): while the bar is on and that switch is on, the notch's open panel, its status alerts
// and its tool bar wear the bar's glass and its transparency instead of their own Glass settings. Pure, so node --test runs it.

import type { TaskbarSettings } from "../taskbar/model.ts";
import type { ThemeSettings } from "./themes.ts";

type Bar = Pick<TaskbarSettings, "enabled" | "panelsFollow" | "glass" | "transparency">;
type Look = Pick<ThemeSettings, "glass" | "glassAlerts" | "glassTransparency"> & Partial<Pick<ThemeSettings, "backdrop" | "backdropClear" | "glassLive" | "glassRefraction" | "glassFrost" | "glassRim">>;

/**
 * Acrylic, drawn by the glass: no bend, a faint rim, and a frost past the slider's end, which blurs the rim as much as the middle
 * (params.ts lodFor).
 */
export const ACRYLIC = { glassRefraction: 0, glassFrost: 700, glassRim: 35 } as const;

/** Acrylic's transparency on the glass's scale, for what still reads it (themes.ts glassVeilAt). */
const acrylicTransparency = (clear: number): number => clear * 2 - 100;

/**
 * Acrylic's own veil, one over the whole surface, or null without Acrylic: 0.9 to 0.3 as the slider clears. Clearer than the glass's
 * safe one: the blur leaves no edges behind the text, and a veil that thick over a dark tint reads as plain black.
 */
export const acrylicVeil = (themes: Partial<Pick<ThemeSettings, "backdrop" | "backdropClear">>): number | null =>
  themes.backdrop === "acrylic" ? 0.9 - 0.006 * Math.min(100, Math.max(0, themes.backdropClear ?? 50)) : null;

/** Whether the notch takes the bar's design now. */
export const notchFollowsBar = (bar: Bar | undefined): boolean => !!bar && bar.enabled && bar.panelsFollow;

/** The glass settings under the app's surface; the same object without one. */
export function backdropThemes<T extends Look>(themes: T): T {
  if (themes.backdrop === "mica") return { ...themes, glass: false, glassLive: false };
  if (themes.backdrop === "acrylic") return { ...themes, ...ACRYLIC, glass: true, glassAlerts: true, glassLive: true, glassTransparency: acrylicTransparency(themes.backdropClear ?? 50) };
  return themes;
}

/** The bar's settings under the app's surface: its panels follow it, and its glass is the surface's; the same object without one. */
export function backdropBar<T extends Pick<TaskbarSettings, "panelsFollow" | "glass" | "glassLook" | "transparency">>(bar: T, themes: Partial<Pick<ThemeSettings, "backdrop" | "backdropClear">>): T {
  if (themes.backdrop === "mica") return { ...bar, panelsFollow: true, glass: false, transparency: 0 };
  if (themes.backdrop === "acrylic") return { ...bar, panelsFollow: true, glass: true, glassLook: "crest", transparency: acrylicTransparency(themes.backdropClear ?? 50) };
  return bar;
}

/**
 * The glass settings the notch draws with: the app's surface's; else its own, or, following the bar, its Glass switched with the bar's
 * (the status alerts too) and its Transparency the bar's, which runs on the same scale (look.ts barVeil, themes.ts glassVeilAt).
 */
export function notchThemes<T extends Look>(themes: T, bar: Bar | undefined): T {
  if (themes.backdrop === "mica" || themes.backdrop === "acrylic") return backdropThemes(themes);
  if (!bar || !notchFollowsBar(bar)) return themes;
  return { ...themes, glass: bar.glass, glassAlerts: bar.glass || themes.glassAlerts, glassTransparency: bar.glass ? bar.transparency : themes.glassTransparency };
}
