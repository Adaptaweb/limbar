// The devices of the Device batteries widget as the user arranged them: which show, in which order and under what name.

import type { BtDevice } from "./quickPages.ts";

/** One device the user has set something for; one without is shown, under its own name, after these. */
export interface BatteryPick {
  id: string;
  /** The user's own name, empty for the device's. */
  name: string;
  shown: boolean;
}

/** The longest name kept. */
const NAME_MAX = 40;

/** Whatever was saved becomes a valid list, each device once. */
export function normalizeBatteries(v: unknown): BatteryPick[] {
  const seen = new Set<string>();
  return (Array.isArray(v) ? v : []).flatMap((p: unknown) => {
    const pick = p as Partial<Record<keyof BatteryPick, unknown>> | null;
    if (typeof pick !== "object" || pick === null || typeof pick.id !== "string" || !pick.id || seen.has(pick.id)) return [];
    seen.add(pick.id);
    return [{ id: pick.id, name: typeof pick.name === "string" ? pick.name.slice(0, NAME_MAX) : "", shown: pick.shown !== false }];
  });
}

/** The devices the user shows, under the user's names, each picked one with its place. */
export function arranged(list: readonly BtDevice[], picks: readonly BatteryPick[]): BtDevice[] {
  return list.flatMap((d) => {
    const place = picks.findIndex((p) => p.id === d.id);
    if (place < 0) return [d];
    const pick = picks[place];
    return pick.shown ? [{ ...d, name: pick.name.trim() || d.name, place }] : [];
  });
}

/** A device in the settings' list: as the PC names it, and what the user set. */
export interface BatteryChoice {
  device: BtDevice;
  pick: BatteryPick;
}

/** What the settings list: the devices that report a battery and those the user has set something for, in the widget's order. */
export function batteryChoices(list: readonly BtDevice[], picks: readonly BatteryPick[]): BatteryChoice[] {
  const place = (id: string) => {
    const i = picks.findIndex((p) => p.id === id);
    return i < 0 ? picks.length : i;
  };
  return list
    .filter((d) => place(d.id) < picks.length || (d.connected && (d.battery !== null || d.asleep === true)))
    .map((device) => ({ device, pick: picks[place(device.id)] ?? { id: device.id, name: "", shown: true } }))
    .sort((a, b) => place(a.device.id) - place(b.device.id) || a.device.name.localeCompare(b.device.name));
}

/** The picks once the listed devices are `choices`; those of devices away now stay, after them. */
const saved = (choices: readonly BatteryChoice[], picks: readonly BatteryPick[]): BatteryPick[] => [
  ...choices.map((c) => c.pick),
  ...picks.filter((p) => !choices.some((c) => c.pick.id === p.id)),
];

export const withPick = (choices: readonly BatteryChoice[], picks: readonly BatteryPick[], id: string, patch: Partial<Omit<BatteryPick, "id">>): BatteryPick[] =>
  saved(choices.map((c) => (c.pick.id === id ? { ...c, pick: { ...c.pick, ...patch } } : c)), picks);

/** The device one place up; the first one stays. */
export function raised(choices: readonly BatteryChoice[], picks: readonly BatteryPick[], id: string): BatteryPick[] {
  const i = choices.findIndex((c) => c.pick.id === id);
  if (i < 1) return [...picks];
  const next = [...choices];
  [next[i - 1], next[i]] = [next[i], next[i - 1]];
  return saved(next, picks);
}
