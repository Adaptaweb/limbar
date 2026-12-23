// What Crest's Start menu keeps while a bar's window lives: what was started from it, its pins, and the apps read ahead, so the first
// letters typed find their app at once.

import { createStore } from "../../../lib/store";
import { launcher } from "../../../platform/services";
import { settings } from "../../../settings/store";
import type { Favorite, LauncherApp } from "../../launcher/apps";
import { launcherApps, launcherIcons, loadApps } from "../../launcher/store";
import { setTaskbar } from "../store";
import { normalizeFolders, type Pins } from "../folderModel";
import { launchFailed, launching } from "../window/bounce";
import { countUse, firstPins, lastInstalled, readUses, startLists, type Uses } from "./model";

const USES_KEY = "crest.start.uses";
/** The list is read again as the menu opens once it is this old, ms: an app installed meanwhile shows up. */
const STALE = 60_000;

function savedUses(): Uses {
  try {
    return readUses(localStorage.getItem(USES_KEY));
  } catch {
    return {};
  }
}

export const startUses = createStore<Uses>(savedUses());

/** Counts a start, over what another monitor's bar saved meanwhile. */
function used(id: string): void {
  const next = countUse(savedUses(), id, Date.now());
  startUses.set(next);
  try {
    localStorage.setItem(USES_KEY, JSON.stringify(next));
  } catch {
    // Not saved: the order still follows it until the bar's window goes.
  }
}

/** Starts an app, or brings it forward when it is open unless `fresh`; rejects with Rust's code (launcher.rs `launcher_open`). */
export async function startApp(id: string, how: { admin?: boolean; fresh?: boolean } = {}): Promise<void> {
  const reuse = !how.admin && !how.fresh;
  launching(id, reuse);
  await launcher.open(id, how.admin === true, reuse).catch((code) => {
    launchFailed(id);
    throw code;
  });
  used(id);
}

/** The apps as the menu opens: the list read ahead at once, read again behind it once it is old. */
export function freshApps(): void {
  startUses.set(savedUses());
  void loadApps(Date.now() - launcherApps.get().readAt > STALE);
}

/** The menu's pins: the user's, or the first ones until they change them. */
export function startPins(apps: readonly LauncherApp[] | null): Favorite[] {
  const { taskbar, launcher: l } = settings.get();
  return taskbar.startPins ?? firstPins(taskbar.pinned ?? [], l.favorites ?? [], apps ?? []);
}

/** The apps the menu lists as installed last, `limit` at most: none with the list off. */
export function useInstalled(limit: number): LauncherApp[] {
  const { apps } = launcherApps.use();
  return startLists(settings.use().taskbar).installed ? lastInstalled(apps ?? [], Date.now(), limit) : [];
}

/** Changes the pins and their folders; the first change keeps the first pins as the user's own. */
export function editPins(edit: (p: Pins) => Pins): void {
  const { pinned, folders } = edit({ pinned: startPins(launcherApps.get().apps), folders: settings.get().taskbar.startFolders });
  setTaskbar({ startPins: pinned, startFolders: normalizeFolders(folders, pinned) });
}

/** Reads the list and the pins' icons ahead of the first click, once the bar has settled. */
export async function preloadStart(): Promise<void> {
  const { startMenu, spotlight } = settings.get().taskbar;
  if (!startMenu && !spotlight) return;
  await loadApps();
  const ids = startPins(launcherApps.get().apps).map((p) => p.id).filter((id) => !(id in launcherIcons.get()));
  if (!ids.length) return;
  const icons = await launcher.icons(ids).catch(() => null);
  if (icons) launcherIcons.set((s) => ({ ...s, ...icons }));
}
