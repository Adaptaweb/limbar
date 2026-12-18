// The notch following the taskbar's design (Taskbar → Bar design, Panels in the bar's design): while the bar is on and that switch is
// on, the notch's open panel, its status alerts and its tool bar wear the bar's glass and its transparency instead of Notch → Themes'
// own Glass settings, which stay saved as they were for when the switch goes off. Pure, so node --test runs it.

import type { TaskbarSettings } from "../taskbar/model.ts";
import type { ThemeSettings } from "./themes.ts";

type Bar = Pick<TaskbarSettings, "enabled" | "panelsFollow" | "glass" | "transparency">;

/** Whether the notch takes the bar's design now. */
export const notchFollowsBar = (bar: Bar | undefined): boolean => !!bar && bar.enabled && bar.panelsFollow;

/**
 * The glass settings the notch draws with: Notch → Themes' own, or, following the bar, its Glass switched with the bar's (the status
 * alerts too) and its Transparency the bar's, which runs on the same scale (look.ts barVeil, themes.ts glassVeilAt).
 */
export function notchThemes<T extends Pick<ThemeSettings, "glass" | "glassAlerts" | "glassTransparency">>(themes: T, bar: Bar | undefined): T {
  if (!bar || !notchFollowsBar(bar)) return themes;
  return { ...themes, glass: bar.glass, glassAlerts: bar.glass || themes.glassAlerts, glassTransparency: bar.glass ? bar.transparency : themes.glassTransparency };
}
