import type { PartId } from "../../notch/row/parts.ts";
import type { BarItem, BarSize, ScreenBar, ShownApps, TaskbarSettings, Zone } from "./model.ts";
import { addWidget, barPartsFor, barWidgets, isSys, isTool, isWidget, removeWidget, sysPrimaryOnly, type Removable } from "./widgets.ts";

/*
 * Which items each monitor's bar holds and how big it is. The main bar's are the settings' own; a bar on another monitor has its own in
 * `screens`, by the monitor's name, or follows the main bar until something is changed on it.
 */

type Zones = Record<Zone, BarItem[]>;
type Bars = Pick<TaskbarSettings, "zones" | "screens" | "clockAll">;

/** A bar other than the main one, as Rust lists it: its window and its monitor (screens.rs `taskbar_screens`). */
export interface BarScreen {
  label: string;
  monitor: string;
}

const ON: ScreenBar = { on: true, zones: null, size: null, apps: "all" };
/** What is saved for a monitor's bar. Another window gets the raw JSON, which an older Crest saved without `screens`. */
export const screenBar = (t: Pick<TaskbarSettings, "screens">, screen: string): ScreenBar =>
  t.screens && Object.hasOwn(t.screens, screen) ? t.screens[screen] : ON;

/** The items a bar on another monitor has of its own; null while it follows the main bar. */
export const ownZones = (t: Pick<TaskbarSettings, "screens">, screen: string): Zones | null => screenBar(t, screen).zones;

/** What a bar that follows the main one shows of it: no widgets, tools or the Windows buttons Windows keeps on its main taskbar; the clock with `clockAll`. */
function followed({ zones, clockAll }: Bars): Zones {
  const keep = (id: BarItem) => (id === "clock" ? clockAll : !isWidget(id) && !isTool(id) && !(isSys(id) && sysPrimaryOnly(id)));
  return { left: zones.left.filter(keep), center: zones.center.filter(keep), right: zones.right.filter(keep) };
}

/** The items of a monitor's bar; null is the main one. */
export const zonesFor = (t: Bars, screen: string | null): Zones => (screen === null ? t.zones : (ownZones(t, screen) ?? followed(t)));

/** The settings patch that saves something else for a monitor's bar. */
export const withScreen = (t: Pick<TaskbarSettings, "screens">, screen: string, patch: Partial<ScreenBar>): Pick<TaskbarSettings, "screens"> => ({
  screens: { ...t.screens, [screen]: { ...screenBar(t, screen), ...patch } },
});

/** The settings patch that changes the items of a monitor's bar, null the main one; on one that followed the main bar, what it showed becomes its own. */
export const withZones = (t: Bars, screen: string | null, change: (zones: Zones) => Zones): Partial<TaskbarSettings> => {
  const zones = change(zonesFor(t, screen));
  return screen === null ? { zones } : withScreen(t, screen, { zones });
};

type Sizes = Pick<TaskbarSettings, "screens"> & BarSize;

/** The size a bar on another monitor has of its own; null while it has the main bar's. Null also for a bar saved by a Crest without sizes. */
export const ownSize = (t: Pick<TaskbarSettings, "screens">, screen: string): BarSize | null => screenBar(t, screen).size ?? null;

/** The size of a monitor's bar; null is the main one. */
export const sizeFor = (t: Sizes, screen: string | null): BarSize =>
  (screen === null ? null : ownSize(t, screen)) ?? { height: t.height, iconSize: t.iconSize, widgetSize: t.widgetSize };

/** The settings patch that changes the size of a monitor's bar, null the main one; on one with the main bar's size, what it had becomes its own. */
export const withSize = (t: Sizes, screen: string | null, patch: Partial<BarSize>): Partial<TaskbarSettings> =>
  screen === null ? patch : withScreen(t, screen, { size: { ...sizeFor(t, screen), ...patch } });

/** The apps a monitor's bar shows; null is the main one. All also for a bar saved by a Crest without the choice. */
export const appsFor = (t: Pick<TaskbarSettings, "screens" | "shownApps">, screen: string | null): ShownApps => (screen === null ? t.shownApps : screenBar(t, screen).apps) ?? "all";

/** The settings patch that changes the apps a monitor's bar shows, null the main one. */
export const withApps = (t: Pick<TaskbarSettings, "screens">, screen: string | null, apps: ShownApps): Partial<TaskbarSettings> =>
  screen === null ? { shownApps: apps } : withScreen(t, screen, { apps });

/** The heights that are not the main bar's, by monitor, for Rust (`taskbar.apply`). */
export const ownHeights = (t: Pick<TaskbarSettings, "screens">): Record<string, number> =>
  Object.fromEntries(Object.keys(t.screens ?? {}).flatMap((name): [string, number][] => {
    const size = ownSize(t, name);
    return size ? [[name, size.height]] : [];
  }));

/** Whether a monitor other than the main one has a bar. */
export const screenOn = (t: Pick<TaskbarSettings, "screens" | "allScreens">, screen: string): boolean => t.allScreens && screenBar(t, screen).on;

/**
 * The settings patch that gives a monitor its bar or takes it. `others`: the monitors beside it and the main one, which stay without one when
 * this is the first to get one back after Show on all displays was off.
 */
export function withScreenOn(t: Pick<TaskbarSettings, "screens" | "allScreens">, screen: string, on: boolean, others: readonly string[]): Partial<TaskbarSettings> {
  if (!on || t.allScreens) return withScreen(t, screen, { on });
  let screens = withScreen(t, screen, { on }).screens;
  for (const name of others) if (name !== screen) screens = withScreen({ screens }, name, { on: false }).screens;
  return { allScreens: true, screens };
}

/** The settings patch that moves an item from one monitor's bar to the same zone of another's (null: the main one); one the other has already stays where it is there. */
export function withMoved(t: Bars, id: Removable, from: string | null, to: string | null): Partial<TaskbarSettings> {
  const zone = (["left", "center", "right"] as const).find((z) => zonesFor(t, from)[z].includes(id));
  if (!zone || from === to) return {};
  const taken = withZones(t, from, (zones) => removeWidget(zones, id));
  return { ...taken, ...withZones({ ...t, ...taken }, to, (zones) => addWidget(zones, id, zone)) };
}

/** The monitors whose bar is off, for Rust (`taskbar.spread`). */
export const screensOff = (t: Pick<TaskbarSettings, "screens">): string[] => Object.entries(t.screens ?? {}).flatMap(([name, bar]) => (bar.on ? [] : [name]));

/** The widgets the notch's stores run for all bars together (barPartsFor for each, `up` by window; one not heard of yet is up). */
export function partsForBars(t: Pick<TaskbarSettings, "enabled" | "zones" | "screens">, others: readonly BarScreen[], up: Record<string, boolean>): PartId[] {
  const bars = [{ label: "taskbar", zones: t.zones as Zones | null }, ...others.map((o) => ({ label: o.label, zones: ownZones(t, o.monitor) }))];
  return [...new Set(bars.flatMap(({ label, zones }) => (zones ? barPartsFor(barWidgets(zones), t.enabled, up[label] !== false) : [])))];
}
