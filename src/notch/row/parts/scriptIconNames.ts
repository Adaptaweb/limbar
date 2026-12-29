/** Icons a crest-notify part may name (the same list as ICONS in src-tauri/src/notify_wire.rs). */
export const ICON_NAMES = [
  "puzzle", "star", "heart", "bell", "clock", "timer", "calendar", "cloud", "sun", "moon", "chart", "code", "terminal", "music", "book",
  "quote", "globe", "rocket", "lightning", "check", "warning", "flag", "fire", "coffee", "game", "build", "bug", "branch", "download",
  "upload", "cpu", "battery", "wifi", "money", "cart", "mail", "chat", "user", "home", "leaf",
] as const;
export type IconName = (typeof ICON_NAMES)[number];
