import { askNotch } from "./tauriTransport";
import { isNotchWindow } from "./windowKind";
import { createStore } from "./store";
import { settings } from "../settings/store";
import { build, dailyCount, fetchChangelog, updater, type ChangelogEntry, type UpdateHandle } from "../platform/services";
import { isNative } from "../platform/native";
import { countCheck } from "./dailyCount";
import { CREST_SERVICES, OWN_UPDATES } from "./brand";

/*
 * Updates: check (anonymously, only the latest.json of the newest GitHub release), show the
 * version, download it on its own (settings.updates.install) or on click, then ask: install now or later. It never installs
 * without a click. Signed: the app only installs updates with a
 * valid signature (key in tauri.conf.json → plugins.updater.pubkey).
 */

/** `available`: found, not downloaded, waits for a click. `ready`: downloaded and verified, waits for the user to install it. */
export type Phase = "idle" | "checking" | "current" | "available" | "downloading" | "ready" | "installing" | "error";

export const update = createStore<{
  current: string | null;
  phase: Phase;
  /** New version, if available. */
  version: string | null;
  progress: number;
  checkedAt: number | null;
  /** Changelog of the new version (all versions, filtered in the UI); null = not loaded. */
  notes: ChangelogEntry[] | null;
  /** The Microsoft Store build: the Store updates it, so there is nothing to check here. */
  store: boolean;
  /** Something else updates it: the Store. */
  external: boolean;
  /** The last download or install failed; the update stays on offer. */
  installFailed: boolean;
  /** A portable copy: one click downloads and installs, there is no step in between. */
  oneStep: boolean;
}>({ current: null, phase: "idle", version: null, progress: 0, checkedAt: null, notes: null, store: false, external: !OWN_UPDATES, installFailed: false, oneStep: false });

let found: UpdateHandle | null = null;

export async function checkForUpdate() {
  // The notch keeps what it found, to install it later: the settings window asks it.
  if (!isNotchWindow) return askNotch({ kind: "checkUpdate" });
  // Store policy: the Store build never looks for updates anywhere else, not even on the automatic check.
  if (!OWN_UPDATES || (await build.info()).store) return;
  const { phase, version: waiting } = update.get();
  if (phase === "checking" || phase === "downloading" || phase === "installing") return;
  // A downloaded version stays on offer during the check, which only looks for a newer one.
  const ready = phase === "ready";
  if (!ready) update.set((s) => ({ ...s, phase: "checking" }));
  try {
    const next = await updater.check();
    if (ready) {
      if (update.get().phase !== "ready") return;
      if (next?.version === waiting) return update.set((s) => ({ ...s, checkedAt: Date.now() }));
    }
    found = next;
    const version = found?.version ?? null;
    const known = update.get();
    const oneStep = !!found && !found.download;
    // Downloading on its own goes straight to that phase: `available` is only for a version that waits for a click.
    const fetching = !!found?.download && settings.get().updates.install;
    update.set((s) => ({ ...s, phase: !found ? "current" : fetching ? "downloading" : "available", progress: 0, installFailed: false, oneStep, version, checkedAt: Date.now(), notes: version === known.version ? s.notes : null }));
    if (version && (version !== known.version || !known.notes)) {
      void fetchChangelog(version).then((notes) => update.get().version === version && update.set((s) => ({ ...s, notes })));
    }
    if (fetching) void download();
  } catch {
    if (ready) return;
    found = null;
    update.set((s) => ({ ...s, phase: "error", checkedAt: Date.now() }));
  }
}

/** A failed download stays on offer; the next check tries it again. */
async function download() {
  try {
    await found?.download?.((progress) => update.set((s) => ({ ...s, progress })));
    update.set((s) => ({ ...s, phase: "ready" }));
  } catch {
    update.set((s) => ({ ...s, phase: "available", installFailed: true }));
  }
}

/** The click on the offer: downloads a version not fetched yet (it is asked about once it is ready), installs a downloaded one. */
export async function installUpdate() {
  if (!isNotchWindow) return askNotch({ kind: "installUpdate" });
  const { phase } = update.get();
  if (!found || (phase !== "available" && phase !== "ready")) return;
  const fetching = phase === "available";
  update.set((s) => ({ ...s, phase: fetching ? "downloading" : "installing", progress: 0, installFailed: false }));
  if (fetching && found.download) return download();
  try {
    // A portable copy in a folder it can't write only opened the download page: the update stays on offer.
    if ((await found.install((progress) => update.set((s) => ({ ...s, progress })))) === "page") update.set((s) => ({ ...s, phase: "available" }));
  } catch {
    update.set((s) => ({ ...s, phase, installFailed: true }));
  }
}

/** A new version shows within hours; each check is one latest.json of a few KB, so this costs next to nothing. */
const EVERY = 4 * 60 * 60 * 1000;

/** On start (slightly delayed to keep startup fast) and every 4 hours after that, if allowed. */
export function startUpdateWatch() {
  void updater.current().then((current) => update.set((s) => ({ ...s, current })));
  void build.info().then(({ store }) => update.set((s) => ({ ...s, store, external: store || !OWN_UPDATES })));
  const auto = () => settings.get().updates.auto && void checkForUpdate();
  setTimeout(auto, 15_000);
  setInterval(auto, EVERY);
  // Never in the web demo or the showcase (no Tauri there) nor under the dev server.
  if (!isNative || import.meta.env.DEV || !CREST_SERVICES) return;
  const count = async () => {
    const day = await countCheck(settings.get().updates.count, counted.get().day, new Date(), dailyCount);
    if (day !== counted.get().day) counted.set({ day });
  };
  setTimeout(count, 10_000);
  // Hourly, so a PC left on past midnight UTC counts the new day.
  setInterval(count, 60 * 60 * 1000);
}

/** The last UTC day the daily count was counted on (dailyCount.ts). */
const counted = createStore<{ day: string | null }>({ day: null }, { persist: "dailyCount" });
