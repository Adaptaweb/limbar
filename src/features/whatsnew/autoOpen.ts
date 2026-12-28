// The What's new page opening by itself, once per version and kind: when a new version is downloaded (the page asks: install now
// or later) or, with downloads off, found, and on the first start after an update (the changes just installed). The closed notch's notice stays for whoever closes the page.
// With Limbar's taskbar on, the closed notch's line is easy to miss: the notch opens on the page instead of only announcing it.

import { unseenNow } from "../../lib/changelog";
import { createStore } from "../../lib/store";
import { update } from "../../lib/update";
import { settingsWindow } from "../../platform/native";
import { fullscreen } from "../system/gaming";
import { offerOf, whatsNew } from "./model";
import { later, opened } from "./store";

/** The last installed version whose page opened by itself: never again, even after a restart. An offer is held back by `later` instead. */
const shown = createStore<string | null>(null, { persist: "whatsnew-auto" });
/** Past the start's rush (monitors, the bar, the first check), so the page opens on a settled notch. */
const DELAY_MS = 4000;

export function startWhatsNewAutoOpen(): () => void {
  let timer = 0;
  const pending = () => {
    const u = update.get();
    // Over a game or a film nothing opens; it does once that ends. A download under way or failed only has its line in the closed notch.
    if (fullscreen.get() || u.phase === "downloading" || u.phase === "installing" || u.installFailed) return null;
    const news = whatsNew({ offer: offerOf(u), later: later.get(), unseen: unseenNow(), now: Date.now() });
    if (!news) return null;
    if (news.kind === "updated") return `${news.kind}:${news.version}` === shown.get() ? null : news;
    // Its page is already open.
    return opened.get()?.version === news.version ? null : news;
  };
  const check = () => {
    if (timer || !pending()) return;
    timer = window.setTimeout(() => {
      timer = 0;
      const news = pending();
      if (!news) return;
      if (news.kind === "updated") shown.set(`${news.kind}:${news.version}`);
      opened.set(news);
      void settingsWindow.notchOpen("whatsnew");
    }, DELAY_MS);
  };
  const offs = [update.subscribe(check), fullscreen.subscribe(check)];
  check();
  return () => {
    offs.forEach((off) => off());
    window.clearTimeout(timer);
  };
}
