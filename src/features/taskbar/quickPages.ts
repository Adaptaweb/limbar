// The rules of the quick panel's Wi-Fi and Bluetooth pages: what each page shows and what a click on a row does. Pure, so they
// can be tested without the app around them.

/** What a network asks to join: nothing, a password typed in the row, or Windows' settings (src-tauri taskbar/wifi.rs `Kind`). */
export type WifiKind = "open" | "personal" | "enterprise";

/** One row of the Wi-Fi page, as Rust sends it: one per name, the network in use first. `bars` is 0 to 4. */
export interface WifiNetwork {
  ssid: string;
  bars: number;
  kind: WifiKind;
  /** Windows has a profile of that name. */
  saved: boolean;
  connected: boolean;
}

/** The Wi-Fi page's read: "ask" until Windows' location consent is given, "denied" when refused, "none" without an adapter. */
export interface WifiList {
  state: "allowed" | "ask" | "denied" | "none";
  networks: WifiNetwork[];
}

/** What the Wi-Fi page shows in place of its rows, or "list" when it lists them. */
export type WifiView = "off" | "loading" | "failed" | "ask" | "denied" | "none" | "settings" | "empty" | "list";

/** The page's view from the radio, the last read (null before the first) and the last read's failure, a fixed word. */
export function wifiView(on: boolean, list: WifiList | null, failed: string | null): WifiView {
  if (!on) return "off";
  if (failed === "settings") return "settings";
  if (list === null) return failed ? "failed" : "loading";
  if (list.state !== "allowed") return list.state;
  return list.networks.length ? "list" : "empty";
}

/** What a click on a network's row does: a company network goes to Settings, a new secured one asks its password in the row. */
export function wifiAction(n: WifiNetwork): "disconnect" | "connect" | "password" | "settings" {
  if (n.connected) return "disconnect";
  if (n.kind === "enterprise") return "settings";
  return n.kind === "open" || n.saved ? "connect" : "password";
}

function connectNote(code: string): string {
  switch (code) {
    case "password":
      return "Falsches Passwort";
    case "settings":
      return "In den Windows-Einstellungen ändern";
    case "unavailable":
      return "Netzwerk nicht erreichbar";
    case "timeout":
      return "Zeitüberschreitung";
    case "denied":
      return "Vom System nicht erlaubt";
    // Cancelled from the row (#174).
    case "cancelled":
      return "";
    default:
      return "Das hat nicht geklappt";
  }
}

/** A failed connection's answer (a fixed word from Rust): the footer's note (a t() key), and whether the password row or Settings opens. */
export function afterConnect(code: string): { note: string; password: boolean; settings: boolean } {
  return { note: connectNote(code), password: code === "password", settings: code === "settings" };
}

/** The rows the page asks room for: one per network, two for a line with its button, one for a line. */
/** One paired Bluetooth device, as Rust sends it (src-tauri taskbar/bluetooth.rs `BtRow`): connected ones first, `battery` 0 to 100 or null. */
export interface BtDevice {
  id: string;
  name: string;
  /** Windows' device categories ("Audio.Headphone", "Input.Mouse"), for the icon. */
  categories: string[];
  connected: boolean;
  battery: number | null;
  /** Device batteries only (batteryDevices): charging now, as a device with a USB receiver says; Bluetooth never does. */
  charging?: boolean;
  /** Device batteries only: off or asleep with its receiver plugged in, `battery` the last one read. */
  asleep?: boolean;
  /** Device batteries only: seconds since `battery` was read, for one with a USB receiver. */
  ago?: number | null;
  /** Its place in the user's order, for one the user arranged (batteries.ts). */
  place?: number;
}

/** What the Bluetooth page shows in place of its rows, or "list" when it lists them. */
export type BtView = "off" | "loading" | "failed" | "empty" | "list";

/** The page's view from the radio (null until read), the last read (null before the first) and whether the latest read failed. */
export function btView(on: boolean | null, devices: BtDevice[] | null, failed: boolean): BtView {
  if (on === null) return "loading";
  if (!on) return "off";
  if (devices === null) return failed ? "failed" : "loading";
  return devices.length ? "list" : "empty";
}

/** A device's caption as a t() key and its params: connected, with the battery when Windows has it; a paired one has none. */
export function btLine(d: BtDevice): [string, Record<string, number>?] | null {
  if (!d.connected) return null;
  return d.battery === null ? ["Verbunden"] : ["Verbunden · {p} %", { p: d.battery }];
}

/** The rows the page asks room for: one per device, one for a line. */
export function btRows(view: BtView, count: number): number {
  return view === "list" ? count : 1;
}

/** Device batteries: red at this or less, unless it says it is charging; earbuds at 20 % last under an hour. */
export const BT_LOW = 20;
/** The rings the `devices` version draws at most. */
export const BT_RINGS = 4;
export const btLow = (percent: number) => percent <= BT_LOW;
/** Whether a device is drawn in red: low, awake and not charging. */
export const btWarns = (d: BtDevice) => d.battery !== null && btLow(d.battery) && !d.charging && !d.asleep;

/** Whether Device batteries has something to say of a device. */
const btReports = (d: BtDevice) => d.connected && (d.battery !== null || d.asleep === true);

/** The devices that report a battery in the user's order, the others after them by name. */
export function btByPlace(list: readonly BtDevice[]): BtDevice[] {
  const place = (d: BtDevice) => d.place ?? Number.MAX_SAFE_INTEGER;
  return list.filter(btReports).sort((a, b) => place(a) - place(b) || a.name.localeCompare(b.name));
}

/**
 * The devices a Device batteries version draws: connected ones that report a battery, those asleep after the others; `lowest` the lowest
 * alone, `devices` up to four lowest, in the user's order and then by name, so two levels crossing never swap rings.
 */
export function btShown(list: readonly BtDevice[], version: "lowest" | "devices"): BtDevice[] {
  const level = (d: BtDevice) => (d.asleep ? 200 : 0) + (d.battery ?? 101);
  const charged = list.filter(btReports).sort((a, b) => level(a) - level(b) || a.name.localeCompare(b.name));
  return version === "lowest"
    ? charged.filter((d) => d.battery !== null).slice(0, 1)
    : btByPlace(charged.slice(0, BT_RINGS));
}

/** What a device is, as a t() key, for the batteries page; null for one Windows gives no such category. */
export function btKind(categories: readonly string[]): string | null {
  const c = categories.join(" ").toLowerCase();
  if (/headphone|headset/.test(c)) return "Kopfhörer";
  if (c.includes("mouse")) return "Maus";
  if (c.includes("keyboard")) return "Tastatur";
  return /gam|joystick/.test(c) ? "Controller" : null;
}

/** The batteries page: a device's card and the room between two, CSS px. */
export const BATTERY_CARD = 92, BATTERY_GAP = 8;
/** The cards it shows before it scrolls. */
const BATTERY_CARDS = 5;
/** The height of `count` cards, or of the one line shown without any. */
export const batteriesHeight = (count: number) => {
  const n = Math.min(count, BATTERY_CARDS);
  return n ? n * BATTERY_CARD + (n - 1) * BATTERY_GAP : 40;
};
