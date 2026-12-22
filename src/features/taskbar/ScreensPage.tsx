import { useEffect, useState } from "react";
import { t } from "../../i18n";
import { PART_IDS, type PartId } from "../../notch/row/parts";
import { nav } from "../../notch/nav";
import { settings } from "../../settings/store";
import type { RowSymbol } from "../../ui/materialNames";
import { Button, Group, Row, Select, Switch } from "../../ui/controls";
import { CaretLeft, CaretRight, Plus } from "../../ui/iconset";
import { clocks } from "../clocks/store";
import { normalizeZones } from "../clocks/zones";
import { WallpapersView } from "../wallpapers/WallpapersView";
import { BatteryPicks } from "./BatteryPicks";
import { BarStage, ItemFace } from "./BarStage";
import { itemName } from "./itemName";
import { variantOf, moveItem, stepAcross, SYS_IDS, TOOL_BUTTONS, type BarItem, type Zone } from "./model";
import { monitorName, useMonitors } from "./ScreenMap";
import { AppsPick } from "./ScreenPick";
import { screenOn, withMoved, withScreen, zonesFor } from "./screens";
import { barPick, barScreen, setBarZones, setTaskbar, useBarZones } from "./store";
import { BarDesign, StatusOptions, TaskbarSize } from "./TaskbarSettings";
import { UnreadPicks } from "./UnreadPicks";
import { ClockFaceOptions } from "./ClockFaceOptions";
import { WidgetOptions, widgetNeeds } from "./WidgetRows";
import { addWidget, isSys, isTool, isWidget, removeWidget, shownZones, sysOf, toolOf, toolShown, type Removable } from "./widgets";
import { SYMBOL, SYS_SYMBOL, usePreviewSurface, Versions } from "./WidgetsPage";

/*
 * Settings → Taskbar → Screens: everything that is one monitor's own, on one page. The bar itself is the menu (BarStage): a click on an
 * item shows its versions and options beside the bar's size and the monitor's wallpaper. It only saves, as the other Taskbar pages.
 */

const ZONES: { value: Zone; label: string }[] = [
  { value: "left", label: "Linke Seite" },
  { value: "center", label: "Mitte" },
  { value: "right", label: "Rechte Seite" },
];

type Category = "time" | "media" | "system" | "windows" | "tools";
const CATEGORIES: { id: Category; label: string }[] = [
  { id: "time", label: "Uhrzeit und Datum" },
  { id: "media", label: "Medien und Fokus" },
  { id: "system", label: "System und Daten" },
  { id: "windows", label: "Windows-Schaltflächen" },
  { id: "tools", label: "Tools" },
];
/** The widgets that are neither the system's nor some service's data, which the rest are. */
const CATEGORY: Partial<Record<PartId, Category>> = {
  clock: "time", date: "time", world: "time", progress: "time", weather: "time", calendar: "time", timeline: "time",
  title: "media", equalizer: "media", mic: "media", timer: "media", stopwatch: "media", todo: "media", note: "media", discord: "media", screentime: "media", keepawake: "media",
};
const categoryOf = (id: BarItem): Category => (isWidget(id) ? (CATEGORY[id] ?? "system") : isTool(id) ? "tools" : "windows");

/** What the gallery offers: all a bar can hold but Start and the apps, which every bar has. */
const OFFERED: Removable[] = [...PART_IDS, "sys:searchbox", "tray", "status", "crest", ...SYS_IDS.filter((id) => id !== "searchbox").map((id) => `sys:${id}` as const), ...TOOL_BUTTONS.map((id) => `tool:${id}` as const)];

const FIXED_SYMBOL = { start: "apps", apps: "web_asset", crest: "star", tray: "dock_to_bottom", status: "wifi" } as const satisfies Record<string, RowSymbol>;
const symbolOf = (id: BarItem): RowSymbol => (isWidget(id) ? SYMBOL[id] : isSys(id) ? SYS_SYMBOL[sysOf(id)] : isTool(id) ? "widgets" : FIXED_SYMBOL[id]);

const onBar = (zones: Record<Zone, BarItem[]>, id: BarItem) => ZONES.some((z) => zones[z.value].includes(id));

/** The item the page shows beside the bar, null for the gallery; before any pick the clock, or the gallery on a bar without one. */
function usePicked(): BarItem | null {
  const picked = barPick.use();
  const zones = useBarZones();
  return picked === "add" ? null : (picked ?? (onBar(zones, "clock") ? "clock" : null));
}

export function ScreensPage() {
  const item = usePicked();
  const monitor = barScreen.use();
  return (
    <>
      <BarStage selected={item} />
      <div className="flex flex-wrap items-start gap-4">
        <div className="flex min-w-0 flex-[1_1_240px] flex-col gap-3">
          <button
            onClick={() => barPick.set("add")}
            aria-pressed={item === null}
            className="pressable flex h-10 items-center justify-center gap-2 rounded-[12px] bg-primary text-body font-semibold text-on-primary outline-offset-2 outline-label focus-visible:outline-2 material:rounded-full"
          >
            <Plus size={15} weight="bold" />
            {t("Zur Leiste hinzufügen")}
          </button>
          <CopyMain />
          <TaskbarSize />
          <Group id="settings-taskbar-wallpapers" title={t("Hintergrundbild")}>
            {/* Another monitor starts afresh, as its picture or video can be of another tab. */}
            <WallpapersView key={monitor ?? ""} monitor={monitor} card />
          </Group>
        </div>
        <div className="flex min-w-0 flex-[3_1_340px] flex-col gap-4">{item ? <ItemPanel key={item} id={item} /> : <Gallery />}</div>
      </div>
      <BarDesign />
    </>
  );
}

/** The page's rows for the settings' search: each item's panel and the size, whatever is picked. Wallpapers would read the folder's pictures: its name stands for it. */
export function ScreensIndex() {
  return (
    <>
      <TaskbarSize />
      <Group id="settings-taskbar-wallpapers">
        <Row icon="wallpaper" label={t("Hintergrundbild")} />
      </Group>
      <BarDesign />
      {(["start", "apps", ...OFFERED] as BarItem[]).map((id) => (
        <ItemPanel key={id} id={id} />
      ))}
    </>
  );
}

/** On a monitor other than the main one: the main bar's items in place of this bar's, on a second click within 3 s. */
function CopyMain() {
  const picked = barScreen.use();
  const [confirm, setConfirm] = useState(false);
  useEffect(() => {
    if (!confirm) return;
    const id = window.setTimeout(() => setConfirm(false), 3000);
    return () => window.clearTimeout(id);
  }, [confirm]);
  useEffect(() => setConfirm(false), [picked]);
  if (picked === null) return null;
  const click = () => {
    setConfirm(!confirm);
    if (confirm) setTaskbar((cur) => withScreen(cur, picked, { zones: cur.zones }));
  };
  return (
    <button
      onClick={click}
      title={t("Ersetzt die Elemente dieser Leiste")}
      className="pressable pressable-fill flex min-h-9 items-center justify-center rounded-[12px] bg-fill-2 px-3 text-footnote font-medium text-label outline-label-2 focus-visible:outline-2 material:rounded-full"
    >
      {confirm ? t("Wirklich ersetzen?") : t("Vom Hauptbildschirm kopieren")}
    </button>
  );
}

const ROUND = "pressable pressable-fill flex size-7 shrink-0 items-center justify-center rounded-full bg-fill-2 text-label-2 disabled:pointer-events-none disabled:opacity-40";

/** The picked item: its place on the bar, its versions, its options, and the way off this bar or to another. */
function ItemPanel({ id }: { id: BarItem }) {
  const s = settings.use();
  const zones = clocks.use();
  const bar = useBarZones();
  const screen = barScreen.use();
  const monitors = useMonitors();
  const valid = normalizeZones(zones);
  const shown = shownZones(bar, TOOL_BUTTONS.map((tool) => ({ id: tool, enabled: true })));
  const zone = ZONES.find((z) => bar[z.value].includes(id))?.value;
  const fixed = id === "start" || id === "apps";
  const others = fixed || !zone ? [] : monitors.filter((m) => (m.primary ? screen !== null : m.name !== screen && screenOn(s.taskbar, m.name)) && !onBar(zonesFor(s.taskbar, m.primary ? null : m.name), id));
  const step = (by: -1 | 1) => setBarZones((cur) => stepAcross(cur, shown, id, by));
  const still = (by: -1 | 1) => stepAcross(bar, shown, id, by) === bar;
  const needs = isWidget(id) && widgetNeeds(s, valid.length > 0)[id];
  const hint = needs || (isTool(id) && !toolShown(toolOf(id), s.tools) ? t("In der Notch ausgeschaltet") : id === "sys:searchbox" ? t("Apps, Dateien, Rechnungen und Einstellungen, mit KI auf Wunsch") : id === "start" ? t("Start öffnet sich dort, wo Windows es hinsetzt, je nach Ausrichtung seiner Taskleiste") : undefined);
  return (
    <Group id={`settings-bar-item-${id}`}>
      <Row icon={symbolOf(id)} label={<span className="font-semibold">{itemName(id)}</span>} hint={hint}>
        {zone ? (
          <div className="flex items-center gap-1.5">
            <button aria-label={t("Nach links")} title={t("Nach links")} disabled={still(-1)} onClick={() => step(-1)} className={ROUND}>
              <CaretLeft size={13} weight="bold" />
            </button>
            <button aria-label={t("Nach rechts")} title={t("Nach rechts")} disabled={still(1)} onClick={() => step(1)} className={ROUND}>
              <CaretRight size={13} weight="bold" />
            </button>
            {/* The menu also reports its current zone when picked again, which would send the item to that zone's end. */}
            <Select
              width="w-32"
              value={zone}
              options={ZONES.map((z) => ({ value: z.value, label: t(z.label) }))}
              onChange={(to) => to !== zone && setBarZones((cur) => (fixed ? moveItem(cur, id, to) : addWidget(removeWidget(cur, id), id, to)))}
            />
          </div>
        ) : (
          !fixed && <Button onClick={() => setBarZones((cur) => addWidget(cur, id, "right"))}>{t("Zur Leiste hinzufügen")}</Button>
        )}
      </Row>
      {isWidget(id) && <Versions id={id} s={s} zones={valid} />}
      {isWidget(id) && <WidgetOptions id={id} />}
      {id === "clock" && variantOf(s.taskbar.variants, "clock") === "segment" && <ClockFaceOptions />}
      {id === "unread" && <UnreadPicks />}
      {id === "bluetooth" && <BatteryPicks />}
      {id === "sys:searchbox" && (
        <Row icon="auto_awesome" label={t("Farbige Pixel im Suchfeld")}>
          <Switch label={t("Farbige Pixel im Suchfeld")} checked={s.taskbar.searchGlow} onChange={(on) => setTaskbar({ searchGlow: on })} />
        </Row>
      )}
      {id === "start" && (
        <Row icon="grid_view" label={t("Menü Start")} hint={t("Menü, angeheftete Apps und Symbol der Start-Schaltfläche")}>
          <Button onClick={() => nav.set({ tabId: "settings", section: "taskbar-start" })}>{t("Öffnen")}</Button>
        </Row>
      )}
      {id === "apps" && <AppsPick />}
      {id === "status" && <StatusOptions />}
      {zone && !fixed && (
        <div className="flex flex-wrap justify-end gap-2 p-3">
          {others.map((m) => (
            <Button
              key={m.name}
              onClick={() => {
                const to = m.primary ? null : m.name;
                setTaskbar((cur) => withMoved(cur, id, screen, to));
                barScreen.set(to);
              }}
            >
              {t("Verschieben nach: {name}", { name: monitorName(monitors, m) })}
            </Button>
          ))}
          <Button onClick={() => setBarZones((cur) => removeWidget(cur, id))}>{t("Von dieser Leiste entfernen")}</Button>
        </div>
      )}
    </Group>
  );
}

/** All a bar can hold, each with how it looks: a click on one shows its versions, its plus puts it on the picked monitor's bar. */
function Gallery() {
  const s = settings.use();
  const zones = useBarZones();
  const surface = usePreviewSurface(s);
  const [only, setOnly] = useState<Category | null>(null);
  const offered = OFFERED.filter((id) => (!only || categoryOf(id) === only) && (!isTool(id) || toolShown(toolOf(id), s.tools) || onBar(zones, id)));
  const chip = (label: string, value: Category | null) => (
    <button
      key={value ?? "all"}
      aria-pressed={only === value}
      onClick={() => setOnly(value)}
      className={`pressable h-7 rounded-full px-3 text-footnote font-medium outline-label-2 focus-visible:outline-2 ${only === value ? "bg-primary text-on-primary" : "bg-fill-2 text-label"}`}
    >
      {label}
    </button>
  );
  return (
    <Group title={t("Zur Leiste hinzufügen")}>
      <div className="flex flex-col gap-3 p-3">
        <div className="flex flex-wrap gap-1.5">
          {chip(t("Alle"), null)}
          {CATEGORIES.map((c) => chip(t(c.label), c.id))}
        </div>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(148px,1fr))] gap-2">
          {offered.map((id) => {
            const on = onBar(zones, id);
            return (
              <div key={id} className="flex min-w-0 flex-col gap-1 rounded-[12px] bg-fill-1 p-2 material:rounded-[16px]">
                <button
                  onClick={() => barPick.set(id)}
                  className="pressable flex min-w-0 flex-1 flex-col gap-1.5 rounded-[10px] text-start outline-label-2 focus-visible:outline-2"
                >
                  <span aria-hidden dir="ltr" className="flex h-11 w-full items-center overflow-hidden rounded-[10px] px-2 text-label" style={surface}>
                    <ItemFace id={id} height={44} iconSize={28} widgetSize={100} />
                  </span>
                  <span className="px-1 text-footnote font-medium text-label">{itemName(id)}</span>
                </button>
                {on ? (
                  <span className="flex h-7 items-center px-1 text-caption text-label-3">{t("Schon auf der Leiste")}</span>
                ) : (
                  <button
                    aria-label={`${t("Hinzufügen")}: ${itemName(id)}`}
                    onClick={() => {
                      setBarZones((cur) => addWidget(cur, id, "right"));
                      barPick.set(id);
                    }}
                    className="pressable pressable-fill flex h-7 items-center justify-center gap-1.5 rounded-full bg-fill-2 text-footnote font-medium text-label outline-label-2 focus-visible:outline-2"
                  >
                    <Plus size={12} weight="bold" />
                    {t("Hinzufügen")}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </Group>
  );
}
