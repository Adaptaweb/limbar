/*
 * This build's own name. Limbar is a modified version of Crest (github.com/andrealo20/crest, GPL-3.0): the translation ids and the
 * dictionaries keep saying Crest, so upstream's changes still merge, and t() shows them under this name.
 */

export const APP_NAME = "Limbar";

/** Crest's services (updates, daily count, bug report form) are for Crest itself: this build uses none of them. */
export const CREST_SERVICES: boolean = false;

/** Updates come from this fork's own GitHub releases, signed with its own key (scripts/release.mjs). */
export const OWN_UPDATES: boolean = true;

/** Texts about Crest's own author and funding, which stay Crest's. */
const ABOUT_CREST = new Set([
  "Crest unterstützen",
  "Crest ist kostenlos, ohne Werbung, und wird von einer Person entwickelt. Wenn es dir gefällt, kannst du es unterstützen.",
  "Basiert auf Crest von Andrea Loroni, quelloffen unter der GPL-3.0",
]);

/** `text` under this build's name; `id` is the translation id it belongs to. */
export const branded = (text: string, id: string = text): string => (ABOUT_CREST.has(id) ? text : text.replaceAll("Crest", APP_NAME));

/** A whole dictionary with its texts branded; the ids stay. */
export const brandedDict = (dict: Record<string, string>): Record<string, string> =>
  Object.fromEntries(Object.entries(dict).map(([id, text]) => [id, branded(text, id)]));
