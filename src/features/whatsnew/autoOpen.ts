// The What's new page opening by itself, once per version and kind: when the updater finds a new version (with Install on the page),
// and on the first start after an update (the changes just installed). The closed notch's notice stays for whoever closes the page.
// With Limbar's taskbar on, the closed notch's line is easy to miss: the notch opens on the page instead of only announcing it.

import { unseenNow } from "../../lib/changelog";
import { createStore } from "../../lib/store";
import { update } from "../../lib/update";
import { settingsWindow } from "../../platform/native";
import { whatsNew } from "./model";
import { dismissed, opened } from "./store";

/** The last notice opened by itself, as "kind:version": the same one never opens again, even after a restart. */
const shown = createStore<string | null>(null, { persist: "whatsnew-auto" });
/** Past the start's rush (monitors, the bar, the first check), so the page opens on a settled notch. */
const DELAY_MS = 4000;

export function startWhatsNewAutoOpen(): () => void {
  let timer = 0;
  const check = () => {
    const u = update.get();
    const news = whatsNew({ available: u.phase === "available" ? u.version : null, dismissed: dismissed.get(), unseen: unseenNow() });
    if (!news) return;
    const key = `${news.kind}:${news.version}`;
    if (key === shown.get() || timer) return;
    timer = window.setTimeout(() => {
      timer = 0;
      shown.set(key);
      opened.set(news);
      void settingsWindow.notchOpen("whatsnew");
    }, DELAY_MS);
  };
  const off = update.subscribe(check);
  check();
  return () => {
    off();
    window.clearTimeout(timer);
  };
}
