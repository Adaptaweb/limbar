/** What Settings → Start menu sets, one at a time: each has its card under the drawn desktop (StartStage). */
export const START_PARTS = ["menu", "search", "clipboard", "switcher"] as const;
export type StartPart = (typeof START_PARTS)[number];

const OF_GROUP: Record<string, StartPart> = { "settings-taskbar-search": "search", "settings-taskbar-clipboard": "clipboard", "settings-taskbar-switcher": "switcher" };

/** The part that holds the group `id` of the page; the Start menu's own have no other. */
export const partOfGroup = (id: string): StartPart => OF_GROUP[id] ?? "menu";
