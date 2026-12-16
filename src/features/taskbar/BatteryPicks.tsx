import { useEffect, useState } from "react";
import { t } from "../../i18n";
import { btIcon } from "../../notch/row/status";
import { STATUS_ICON } from "../../notch/row/statusIcons";
import { taskbar } from "../../platform/services";
import { settings } from "../../settings/store";
import { Switch, TextField } from "../../ui/controls";
import { CaretUp, Lightning } from "../../ui/iconset";
import { batteryChoices, raised, withPick, type BatteryPick } from "./batteries";
import type { BtDevice } from "./quickPages";
import { setTaskbar } from "./store";

/** How often the list is read again while it is open: a device switched on meanwhile shows up. */
const EVERY = 15_000;

/** What a device says of its battery now. */
function state(d: BtDevice): string {
  if (!d.connected) return t("Getrennt");
  if (d.asleep) return d.battery === null ? t("Aus oder im Schlaf") : t("Aus oder im Schlaf · zuletzt {p} %", { p: d.battery });
  return d.battery === null ? t("Verbunden") : `${d.battery}%`;
}

/** Under the Device batteries' versions: the devices found, each with its name, its place and whether the bar shows it. */
export function BatteryPicks() {
  const picks = settings.use().taskbar.batteries ?? [];
  const [list, setList] = useState<BtDevice[] | null>(null);
  useEffect(() => {
    let live = true;
    // A failed read keeps the last list; a first one says nothing was found.
    const read = () => void taskbar.batteryDevices().then((d) => live && setList(d), () => live && setList((cur) => cur ?? []));
    read();
    const id = window.setInterval(read, EVERY);
    return () => {
      live = false;
      window.clearInterval(id);
    };
  }, []);
  if (!list) return null;
  const choices = batteryChoices(list, picks);
  const save = (change: (cur: BatteryPick[]) => BatteryPick[]) => setTaskbar((cur) => ({ batteries: change(cur.batteries ?? []) }));
  return (
    <div className="flex flex-col gap-2 px-3 pb-3 pt-1">
      <p className="text-caption text-label-2">{t(choices.length ? "Zeigt bekannte Geräte mit USB-Empfänger und Bluetooth-Geräte, die ihren Akku melden. Die Reihenfolge gilt auch in der Leiste." : "Kein Gerät gefunden, das seinen Akku meldet")}</p>
      {choices.map(({ device: d, pick }, i) => {
        const Icon = STATUS_ICON[btIcon(d.categories)];
        const name = pick.name.trim() || d.name;
        return (
          <div key={d.id} className="flex items-center gap-2">
            <Icon size={16} weight="regular" className={`shrink-0 ${pick.shown ? "text-label" : "text-label-3"}`} aria-hidden />
            <TextField value={pick.name} placeholder={d.name} width="w-40" onChange={(v) => save((cur) => withPick(choices, cur, d.id, { name: v }))} />
            <span className="flex min-w-0 flex-1 items-center gap-1 text-caption text-label-2">
              {d.charging && <Lightning size={11} weight="fill" className="shrink-0" aria-label={t("Lädt")} />}
              <span className="truncate">{state(d)}</span>
            </span>
            <button
              aria-label={t("{name} nach oben", { name })}
              title={t("Nach oben")}
              disabled={i === 0}
              onClick={() => save((cur) => raised(choices, cur, d.id))}
              className="pressable flex size-6 shrink-0 items-center justify-center rounded-full text-label-3 hover:bg-fill-2 hover:text-label-2 disabled:opacity-30"
            >
              <CaretUp size={12} weight="bold" />
            </button>
            <Switch label={name} checked={pick.shown} onChange={(shown) => save((cur) => withPick(choices, cur, d.id, { shown }))} />
          </div>
        );
      })}
    </div>
  );
}
