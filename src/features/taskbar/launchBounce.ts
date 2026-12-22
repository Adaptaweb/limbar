// When an app's icon bounces on the bar: from its start until a window of it shows. Pure, so node --test runs it.

import { launchId, type BarButton } from "./model.ts";

/** What an app had when it was started: its open windows and the window in front. */
export interface Before { count: number; active: number | null }

const all = (buttons: readonly BarButton[]) => buttons.flatMap((b) => (b.folder ? b.folder.apps : [b]));
/** The windows of the app `id` names: its Start entry, or its button's key for one without. */
const windowsOf = (buttons: readonly BarButton[], id: string) => all(buttons).filter((b) => launchId(b) === id || b.key === id).flatMap((b) => b.windows.map((w) => w.id));

export const before = (buttons: readonly BarButton[], id: string, active: number | null): Before => ({ count: new Set(windowsOf(buttons, id)).size, active });

/** Whether the app has shown up since: one more window, or one of its windows come to the front (an app that keeps to one window). */
export function arrived(buttons: readonly BarButton[], id: string, active: number | null, was: Before): boolean {
  const now = new Set(windowsOf(buttons, id));
  return now.size > was.count || (active !== null && active !== was.active && now.has(active));
}

/** The key of the button that bounces for app `id`: its own, or the folder's it is started from; none for an app not on the bar. */
export function bouncer(buttons: readonly BarButton[], id: string): string | null {
  const of = (b: BarButton) => launchId(b) === id || b.key === id;
  return (buttons.find((b) => !b.folder && of(b)) ?? buttons.find((b) => b.folder?.apps.some(of)))?.key ?? null;
}
