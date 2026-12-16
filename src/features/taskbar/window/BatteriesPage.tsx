import { useEffect, useLayoutEffect, useState } from "react";
import { t } from "../../../i18n";
import { formatAgo } from "../../../lib/format";
import { BT_ASLEEP } from "../../../notch/row/parts/BtPart";
import { btIcon } from "../../../notch/row/status";
import { STATUS_ICON } from "../../../notch/row/statusIcons";
import { taskbar } from "../../../platform/services";
import { settings } from "../../../settings/store";
import { Lightning } from "../../../ui/iconset";
import { arranged } from "../batteries";
import { closePanel, sizeQuickPage } from "../panel";
import { PAGE_ROW } from "../panelModel";
import { BATTERY_CARD, BATTERY_GAP, batteriesHeight, btByPlace, btKind, btWarns, type BtDevice } from "../quickPages";
import { openBarSettings } from "../store";
import { QuickPageFrame } from "./QuickPage";

/** How often the devices are asked again while the page is open: one switched on or put to charge meanwhile shows it. */
const EVERY = 10_000;

/** What the device is doing, and for one that does not answer how old its figure is. */
function stateOf(d: BtDevice): string {
  if (d.asleep) return [t("Aus oder im Schlaf"), d.ago == null ? null : t("gelesen {when}", { when: formatAgo(d.ago * 1000) })].filter(Boolean).join(" · ");
  if (d.charging) return t("Lädt");
  return t(btWarns(d) ? "Akku schwach" : "Verbunden");
}

/**
 * The quick panel's page behind the Device batteries widget: every device the user shows, not only the four the rings have room for,
 * each with what it is, how it is connected, its battery and its state. Its footer opens the widget's settings.
 */
export function BatteriesPage() {
  const [devices, setDevices] = useState<BtDevice[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    // A failed read keeps the last list.
    const read = () =>
      void taskbar.batteryDevices().then(
        (d) => {
          if (!live) return;
          setDevices(d);
          setFailed(false);
        },
        () => live && setFailed(true),
      );
    read();
    const id = window.setInterval(read, EVERY);
    const off = taskbar.onBluetooth(read);
    return () => {
      live = false;
      window.clearInterval(id);
      off();
    };
  }, []);

  const picks = settings.use().taskbar.batteries ?? [];
  const list = devices && btByPlace(arranged(devices, picks));
  const count = list?.length ?? 0;
  useLayoutEffect(() => sizeQuickPage("batteries", 1, batteriesHeight(count) - PAGE_ROW), [count]);

  return (
    <QuickPageFrame
      title={t("Geräteakkus")}
      note={null}
      footer={{
        label: t("Einstellungen …"),
        onClick: () => {
          closePanel();
          void openBarSettings("taskbar-item-bluetooth").catch(() => {});
        },
      }}
    >
      {list === null && failed && <p className="px-1 text-footnote text-label-2">{t("Das hat nicht geklappt")}</p>}
      {list !== null && !count && <p className="px-1 text-footnote text-label-2">{t("Kein Gerät gefunden, das seinen Akku meldet")}</p>}
      {count > 0 && (
        <ul className="flex flex-col" style={{ gap: BATTERY_GAP }}>
          {list?.map((d) => <Card key={d.id} device={d} />)}
        </ul>
      )}
    </QuickPageFrame>
  );
}

function Card({ device: d }: { device: BtDevice }) {
  const Icon = STATUS_ICON[btIcon(d.categories)];
  const kind = btKind(d.categories);
  const link = d.id.startsWith("usb:") ? t("USB-Empfänger") : t("Bluetooth");
  const tint = btWarns(d) ? "text-red" : d.charging ? "text-green" : "text-label";
  return (
    <li className="flex shrink-0 flex-col justify-center gap-2 rounded-[12px] bg-fill-1 px-3" style={{ height: BATTERY_CARD }}>
      <div className="flex items-center gap-2.5">
        <Icon size={20} weight="regular" className="shrink-0 text-label" style={{ opacity: d.asleep ? BT_ASLEEP : 1 }} aria-hidden />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-footnote font-medium text-label">{d.name}</span>
          <span className="truncate text-caption text-label-3">{kind ? `${t(kind)} · ${link}` : link}</span>
        </span>
        <span className={`flex shrink-0 items-center gap-1 ${tint}`} style={{ opacity: d.asleep ? BT_ASLEEP : 1 }}>
          {d.charging && <Lightning size={12} weight="fill" aria-hidden />}
          <span className="tabular text-body font-semibold">{d.battery === null ? "–" : `${d.battery}%`}</span>
        </span>
      </div>
      <div className="flex flex-col gap-1">
        <span className={`relative block h-1.5 overflow-hidden rounded-full bg-fill-2 ${tint}`} aria-hidden>
          <span className="absolute inset-y-0 start-0 block rounded-full bg-current" style={{ width: `${d.battery ?? 0}%`, opacity: d.asleep ? BT_ASLEEP : 1 }} />
        </span>
        <span className="truncate text-caption text-label-2">{stateOf(d)}</span>
      </div>
    </li>
  );
}
