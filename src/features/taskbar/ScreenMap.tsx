import { useEffect, useState } from "react";
import { t } from "../../i18n";
import { display, type MonitorInfo } from "../../platform/services";

/** The monitors, read again as they change. */
export function useMonitors(): MonitorInfo[] {
  const [monitors, setMonitors] = useState<MonitorInfo[]>([]);
  useEffect(() => {
    let live = true;
    const read = () => void display.monitors().then((next) => live && setMonitors(next), () => {});
    read();
    const off = display.onMonitors(read);
    return () => {
      live = false;
      off();
    };
  }, []);
  return monitors;
}

/** What a monitor is called: the main one by that, another by its number, as display settings list them. */
export const monitorName = (monitors: readonly MonitorInfo[], m: MonitorInfo) => (m.primary ? t("Hauptbildschirm") : t("Bildschirm {n}", { n: monitors.indexOf(m) + 1 }));
