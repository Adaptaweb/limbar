import { useMemo } from "react";
import { followStores } from "../../lib/bridge";
import { createStore } from "../../lib/store";
import type { StartPart } from "./startParts";
import { listening, tauriTransport } from "../../lib/tauriTransport";
import { isNative, settingsWindow } from "../../platform/native";
import { display, status, taskbar, type RecycleBin } from "../../platform/services";
import { islandOff } from "../window/model";
import { settings, updateSettings } from "../../settings/store";
import { normalizeFavorites } from "../launcher/apps";
import { backdropBar } from "../themes/followBar";
import { feedStores, panelStores } from "./barStores";
import { altTabWanted, applyWindowsPins, clipKeyWanted, keptPinIds, everyZones, keysWanted, micWanted, startKeyWanted, statusWanted, trayOnBar, type BarItem, type BarSize, type TaskbarSettings, type WindowList, type Zone } from "./model";
import { ownHeights, ownSize, screensOff, sizeFor, withSize, withZones, zonesFor } from "./screens";

/** In the bar's window: the open windows grouped by app, as Rust last sent them. */
export const barWindows = createStore<WindowList>({ groups: [], active: null });
/** In the bar's window: icons of the groups without an entry (the launcher has none for them), by group key; null = none. */
export const groupIcons = createStore<Record<string, string | null>>({});
/** In the bar's window: whether this bar shows (followBar); its widgets rest and its glass stops while it does not. */
export const barShown = createStore(true);
/** The site's full-screen demo offers a bar of its own, in the notch's page (src/dev/demo.ts); never set in the app. */
export const demoBarOffered = createStore(false);
/**
 * The monitor whose bar this window works on, null the main one: a bar's own in its window (followScreen), the one picked on the
 * Settings page (BarStage); "" for another monitor's bar that does not know its monitor yet, which follows the main bar.
 */
export const barScreen = createStore<string | null>(null);
/** In the settings: the item picked on the bar of Settings → Taskbar → Screens, "add" for what can be added to it; null before any pick. */
export const barPick = createStore<BarItem | "add" | null>(null);
/** What Settings → Start menu shows, chosen on its cards. */
export const startPart = createStore<StartPart>("menu");
/** In a bar's window, while its Recycle Bin button shows: the bin's count as Rust last sent it. */
export const recycleBin = createStore<RecycleBin | null>(null);

/** A change to the bar's settings, from the Taskbar pages and their widget rows; the notch applies on/off and the height to Rust (startTaskbar), the bar reads the rest itself. */
export function setTaskbar(patch: Partial<TaskbarSettings> | ((cur: TaskbarSettings) => Partial<TaskbarSettings>)) {
  updateSettings((s) => ({ taskbar: { ...s.taskbar, ...(typeof patch === "function" ? patch(s.taskbar) : patch) } }));
}

/** The items of the bar this window works on (barScreen). */
export const useBarZones = () => zonesFor(settings.use().taskbar, barScreen.use());
export const barZones = () => zonesFor(settings.get().taskbar, barScreen.get());

/** A change to the items of the bar this window works on (barScreen). */
export const setBarZones = (change: (zones: Record<Zone, BarItem[]>) => Record<Zone, BarItem[]>) => setTaskbar((cur) => withZones(cur, barScreen.get(), change));

/**
 * The settings with the size of the bar this window works on (barScreen) in place of the main bar's, under the app's surface
 * (followBar.ts backdropBar); the same object while nothing changes.
 */
export function useBarSettings(): TaskbarSettings {
  const { taskbar: own, themes } = settings.use(), screen = barScreen.use();
  const { backdrop, backdropClear } = themes;
  return useMemo(() => {
    const taskbar = backdropBar(own, { backdrop, backdropClear });
    return screen === null || !ownSize(taskbar, screen) ? taskbar : { ...taskbar, ...sizeFor(taskbar, screen) };
  }, [own, backdrop, backdropClear, screen]);
}
export const barSize = (): BarSize => sizeFor(settings.get().taskbar, barScreen.get());

/** A change to the size the bar of this window has: its own, or the main bar's while it follows that. */
export const setBarSize = (patch: Partial<BarSize>) =>
  setTaskbar((cur) => {
    const screen = barScreen.get();
    return withSize(cur, screen !== null && ownSize(cur, screen) ? screen : null, patch);
  });

/** Where a bar's window leaves which bar's settings it opens, for the settings window (followAskedBar). */
const ASKED = "crest:settings-bar";

/** From a bar's menu: opens the settings window at a page of the bar's, on this bar's monitor. */
export function openBarSettings(section: string): Promise<void> {
  // The time makes each ask a change, which the storage event needs.
  localStorage.setItem(ASKED, JSON.stringify({ screen: barScreen.get(), at: Date.now() }));
  return settingsWindow.open(section);
}

/** In the settings window: its pages work on the monitor of the bar it was opened from, now and each time a bar asks again. */
export function followAskedBar() {
  const take = (raw: string | null, since: number) => {
    try {
      const asked = JSON.parse(raw ?? "null") as { screen?: unknown; at?: unknown } | null;
      if (asked && Number(asked.at) >= since) barScreen.set(typeof asked.screen === "string" ? asked.screen : null);
    } catch {
      // Not ours to read: the window stays on the main bar.
    }
  };
  // Opened from elsewhere long after, the window starts on the main bar.
  take(localStorage.getItem(ASKED), Date.now() - 15_000);
  window.addEventListener("storage", (e) => e.key === ASKED && take(e.newValue, 0));
}

/** In the window of another monitor's bar: which monitor it stands on, now and whenever that changes. Settles once it is known. */
export function followScreen(label: string): Promise<void> {
  const take = (bars: { label: string; monitor: string }[]) => {
    const mine = bars.find((b) => b.label === label);
    if (mine) barScreen.set(mine.monitor);
  };
  barScreen.set("");
  taskbar.onScreens(take);
  return taskbar.screens().then(take, () => {});
}

/**
 * The notch applies the bar's on/off, height, docking and hiding to Rust, the only window that does: as saved when Crest starts, then
 * on every change of any. The first time the bar is on and its pinned list was never filled, the notch fills it with Windows' pinned apps;
 * while the bar is on, what is pinned or unpinned on Windows' taskbar follows on it (followPins).
 */
export function startTaskbar() {
  if (!isNative) return;
  let last = "";
  let lastAnim = "";
  let lastIsland: boolean | null = null;
  let hides: string | null = null;
  let tray: boolean | null = null;
  let statusOn: boolean | null = null;
  let micOn: boolean | null = null;
  let spread: string | null = null;
  let keys: boolean | null = null;
  let winKeys = "";
  let desktops: boolean | null = null;
  let ends: boolean | null = null;
  let keysQueue = Promise.resolve();
  let queue = Promise.resolve();
  let seeded = false;
  let kept = false;
  let offPins: (() => void) | null = null;
  let reading = false;
  let again = false;
  // One read at a time; a change heard during one is read once more after it. Applied to the settings as they are then, to a pinned
  // list never seeded not at all (the seed brings Windows' pins), and only from a good read, so a failed one keeps the remembered ids.
  const followPins = () => {
    if (reading) {
      again = true;
      return;
    }
    reading = true;
    void taskbar
      .windowsPins(settings.get().taskbar.windowsPins)
      .then((r) => {
        if (!r.ok) return;
        const change = { added: normalizeFavorites(r.added) ?? [], removed: r.removed };
        updateSettings((s) => ({ taskbar: { ...s.taskbar, pinned: s.taskbar.pinned && applyWindowsPins(s.taskbar.pinned, change), windowsPins: r.now } }));
      }, () => {})
      .finally(() => {
        reading = false;
        if (again) {
          again = false;
          if (offPins) followPins();
        }
      });
  };
  const sync = () => {
    const { enabled, height, shape, pinned, autoHide, activeScreenOnly, hideAlways, allScreens, appsOn, position, allDesktops, endTask, keepClear, startMenu, startLook, spotlight } = settings.get().taskbar;
    const wantTray = everyZones(settings.get().taskbar).some(trayOnBar);
    // Outside the queue: a flag the display poll reads, which never waits for a bar to be built or taken down.
    if (`${autoHide}|${activeScreenOnly}|${hideAlways}` !== hides) {
      hides = `${autoHide}|${activeScreenOnly}|${hideAlways}`;
      void taskbar.autoHide(autoHide, activeScreenOnly, hideAlways);
    }
    // Likewise, the other monitors' bars and which windows each lists: Rust takes the bars down or builds them and lists again.
    const off = screensOff(settings.get().taskbar);
    const bars = JSON.stringify([allScreens, appsOn, off]);
    if (bars !== spread) {
      spread = bars;
      void taskbar.spread(allScreens, appsOn, off).catch(() => {});
    }
    // Likewise, whether the list takes the windows of the other virtual desktops.
    if (allDesktops !== desktops) {
      desktops = allDesktops;
      void taskbar.allDesktops(allDesktops).catch(() => {});
    }
    // Likewise, whether Rust lets a bar end an app.
    if (endTask !== ends) {
      ends = endTask;
      void taskbar.endTask(endTask).catch(() => {});
    }
    // Likewise, whether a zone holds the tray: Rust runs the spy while it does and the bar is on, so the bar turned off stops the
    // spy in Rust after Windows' taskbar is back (mod.rs `stop`), and the tray taken off stops it here, giving Explorer every icon back.
    if (wantTray !== tray) {
      tray = wantTray;
      void taskbar.trayOn(wantTray).catch(() => {});
    }
    // Likewise, whether the bar is on and shows Stato, or the Microphone widget: Rust follows the network and the volume, or the
    // microphone and the volume, only then.
    const wantStatus = statusWanted(settings.get().taskbar);
    const wantMic = micWanted(settings.get().taskbar);
    if (wantStatus !== statusOn || wantMic !== micOn) {
      statusOn = wantStatus;
      micOn = wantMic;
      void status.barOn(wantStatus, wantMic).catch(() => {});
    }
    // One try per start: a failed read leaves the list to the next start, and an app pinned meanwhile is never overwritten.
    if (enabled && pinned === null && !seeded) {
      seeded = true;
      void taskbar.importPins().then((apps) => {
        if (settings.get().taskbar.pinned === null) updateSettings((s) => ({ taskbar: { ...s.taskbar, pinned: normalizeFavorites(apps) } }));
      }, () => {});
    }
    // Once per start: Rust forgets the own pins taken off the bar, the Launcher and the Start menu. Never again, as a later call could come between
    // a pin Rust just saved and the settings change that names it.
    if (enabled && pinned !== null && !kept) {
      kept = true;
      void taskbar.keepPins(keptPinIds(pinned, settings.get().launcher.favorites, settings.get().taskbar.startPins)).catch(() => {});
    }
    // Once as the bar comes on, for what changed while Crest was closed, then on each change Rust hears.
    if (enabled && !offPins) {
      offPins = taskbar.onWindowsPins(followPins);
      followPins();
    } else if (!enabled && offPins) {
      offPins();
      offPins = null;
    }
    // A docked bar takes no gaps off the work area; the other shapes differ only in the bar's page.
    const docked = shape === "docked";
    // Another shape keeps its room only when asked (#108).
    const clear = !docked && keepClear;
    // The bars with a height of their own; the page of each draws it, Rust keeps its room (bar.rs `band_on`).
    const heights = ownHeights(settings.get().taskbar);
    // The search, the clipboard and the window switcher in the middle of the screen, and the Start menu there or over all of it, need the bars' windows as tall as their monitors.
    const tall = clipKeyWanted(settings.get().taskbar) || altTabWanted(settings.get().taskbar) || (spotlight && settings.get().behavior.hotkeys.search !== "") || (startMenu && startLook.layout !== "menu");
    const key = JSON.stringify([enabled, height, docked, position, clear, heights, tall]);
    if (key !== last) {
      last = key;
      // One change at a time, in their order: Rust finishes each (an Off once its window is gone) before the next is sent, after a
      // failed one too.
      const apply = () => taskbar.apply(enabled, height, docked, position, clear, heights, tall);
      queue = queue.then(apply, apply);
    }
    // The notch off only while the bar is on (#137), after the bar's change so the bar is there first.
    const island = !islandOff(settings.get().behavior, enabled);
    if (island !== lastIsland) {
      lastIsland = island;
      const send = () => display.island(island);
      queue = queue.then(send, send);
    }
    // After the bar's change, in the same queue: Rust turns Windows' own animation off only while the bar is on.
    const anim = enabled ? settings.get().taskbar.windowAnimation : "off";
    if (anim !== lastAnim) {
      lastAnim = anim;
      const send = () => taskbar.windowAnimation(anim);
      queue = queue.then(send, send);
    }
    // The Windows key for Crest's Start menu and Win+V for its clipboard and Alt+Tab for its switcher, after the bar's change so there is a bar to open them on.
    const wantStart = startKeyWanted(settings.get().taskbar), wantClips = clipKeyWanted(settings.get().taskbar), wantTabs = altTabWanted(settings.get().taskbar);
    if (`${wantStart}|${wantClips}|${wantTabs}` !== winKeys) {
      winKeys = `${wantStart}|${wantClips}|${wantTabs}`;
      const send = () => taskbar.startKey(wantStart, wantClips, wantTabs).catch(() => {});
      queue = queue.then(send, send);
    }
    // The bar's Windows keys, in a queue of their own so two changes never overlap (each may restart Explorer), and each only after
    // the bar's changes sent so far: the bar turned off gives Windows' taskbar back before the keys' Explorer restart. The first
    // sync sends the saved state, so a start after a crash with the switch or the bar off gives the keys back; as the start, it
    // never restarts Explorer (#104).
    const wantKeys = keysWanted(settings.get().taskbar);
    if (wantKeys !== keys) {
      const start = keys === null;
      keys = wantKeys;
      const send = () => taskbar.keys(wantKeys, start).then(() => {}, () => {});
      const bar = queue;
      keysQueue = keysQueue.then(() => bar).then(send, send);
    }
  };
  sync();
  settings.subscribe(sync);
}

/** The bar's entry only: follows Rust's list as the mirror follows its picture (src/mirror/main.ts), and fetches the icons it lacks. */
export function startBarWindows() {
  let fresh = false;
  taskbar.onWindows((list) => {
    fresh = true;
    barWindows.set(list);
  });
  // The list sent before this page loaded; a newer one may already be here.
  void taskbar.windows().then((list) => {
    if (!fresh) barWindows.set(list);
  });
  barWindows.subscribe(fetchGroupIcons);
}

/**
 * The bar's entry: follows whether this bar shows (Rust tells each bar its own), on every monitor, since a hidden bar's glass must
 * stop, and the notch's stores (barStores.ts): the widgets' data, which another monitor's bar gets while it has items of its own, and the
 * panel's, sent while the panel shows a tool (feed.tsx). The hello goes through Rust, as the bar may not emit.
 */
export function followBar() {
  let heard = false;
  taskbar.onShown((on) => {
    heard = true;
    barShown.set(on);
  });
  const hello = () =>
    void listening()
      .then(() => taskbar.hello())
      .then((on) => {
        // A change heard while the hello was on its way is newer than its answer.
        if (!heard) barShown.set(on);
      }, () => {});
  followStores(tauriTransport, { ...feedStores, ...panelStores }, hello);
}

const asked = new Set<string>();

/** Asks Rust once per group key, even while the list changes faster than it answers. */
function fetchGroupIcons() {
  const keys = barWindows.get().groups.filter((g) => !g.pins.length && !asked.has(g.key)).map((g) => g.key);
  if (!keys.length) return;
  for (const key of keys) asked.add(key);
  void taskbar.icons(keys).then(
    (icons) => {
      // A key Rust leaves out (a group it no longer lists) is asked again when the group comes back.
      for (const key of keys) if (!(key in icons)) asked.delete(key);
      groupIcons.set((s) => ({ ...s, ...icons }));
    },
    () => {},
  );
}
