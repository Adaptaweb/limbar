// Finding a copy by what is typed, for the clipboard over Win+V (taskbar/window/ClipPanel.tsx) and the bar's search. Pure, so it runs under the tests.

import type { ClipItem } from "../../platform/clipboard";

/** What a copy shows on one line: its text without its line breaks. */
export const clipLine = (item: Pick<ClipItem, "text">): string => item.text.slice(0, 300).replace(/\s+/g, " ").trim();

/**
 * The copies that hold every word of `query`, pins first, else in the order given (the newest first). `found`: the ids Rust found in the
 * whole texts and paths, of which the list has only the start. `kindName` names a copy's kind, so "image" finds the pictures.
 */
export function findClips(items: ClipItem[], query: string, found: ReadonlySet<number>, kindName: (kind: ClipItem["kind"]) => string): ClipItem[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const hits = items.filter((i) => {
    if (!words.length || found.has(i.id)) return true;
    const text = `${i.text}\n${kindName(i.kind)}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });
  return [...hits.filter((i) => i.pinned), ...hits.filter((i) => !i.pinned)];
}

/** The copy Enter pastes until another is picked: the newest, wherever the pins above it leave it. -1 for none. */
export const newestClip = (items: ClipItem[]): number => items.reduce((best, i, at) => (best < 0 || i.copiedAt > items[best].copiedAt ? at : best), -1);
