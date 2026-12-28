import { markSeen, useUnseen } from "../../lib/changelog";
import { createStore } from "../../lib/store";
import { update } from "../../lib/update";
import { offerOf, whatsNew, type Later, type WhatsNew } from "./model";

/** The offer the user put off: quiet for a day (model.ts). */
export const later = createStore<Later | null>(null, { persist: "update-later" });

/** The notice the page was opened from; the page marks it seen, so it keeps its own copy. */
export const opened = createStore<WhatsNew>(null);

export function useWhatsNew(): WhatsNew {
  const unseen = useUnseen();
  const u = update.use();
  return whatsNew({ offer: offerOf(u), later: later.use(), unseen: unseen[0]?.version ?? null, now: Date.now() });
}

/** The ✕ on the notice, or the page it opens: either way it has been seen. */
export function dismissWhatsNew(news: NonNullable<WhatsNew>) {
  if (news.kind === "updated") return markSeen();
  const offer = offerOf(update.get());
  if (offer) later.set({ ...offer, at: Date.now() });
}
