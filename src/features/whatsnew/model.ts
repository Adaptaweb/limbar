/** What the closed notch announces: a version the updater found, or the changes of the version just installed. */
export type WhatsNew = { kind: "available" | "updated"; version: string } | null;

/** An update on offer: `found` until it is downloaded, `ready` once it only needs the go-ahead. */
export interface Offer {
  version: string;
  stage: "found" | "ready";
}

/** An offer put off, by "Later", the notice's ✕ or closing its page, and when (ms). */
export interface Later extends Offer {
  at: number;
}

/** "Later" is a day: then the same version asks once more. */
export const LATER_MS = 24 * 60 * 60 * 1000;

/** What the updater's phase offers. Nothing while it checks, installs or has no version. */
export function offerOf(u: { phase: string; version: string | null }): Offer | null {
  if (!u.version) return null;
  if (u.phase === "ready") return { version: u.version, stage: "ready" };
  return u.phase === "available" || u.phase === "downloading" ? { version: u.version, stage: "found" } : null;
}

/** Whether `later` still silences `offer`. Putting off a version that was still downloading does not answer the question it asks once ready. */
export function putOff(offer: Offer, later: Later | null, now: number): boolean {
  if (!later || later.version !== offer.version) return false;
  // A clock set back must not silence it for longer than a day.
  if (now < later.at || now - later.at >= LATER_MS) return false;
  return later.stage === "ready" || offer.stage === "found";
}

/**
 * An update on offer wins (it asks for a click), unless it was put off; otherwise the newest version
 * not seen since the last update. A fresh install has nothing unseen (src/lib/changelog.ts), and the Store build
 * never finds an update itself.
 */
export function whatsNew(p: { offer: Offer | null; later: Later | null; unseen: string | null; now: number }): WhatsNew {
  if (p.offer && !putOff(p.offer, p.later, p.now)) return { kind: "available", version: p.offer.version };
  if (p.unseen) return { kind: "updated", version: p.unseen };
  return null;
}
