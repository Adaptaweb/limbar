import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { t } from "../../i18n";
import { filePreview, fileSearch } from "../../platform/services";
import { settings } from "../../settings/store";
import { Button, Switch } from "../../ui/controls";
import { CrestMark } from "../../ui/CrestMark";
import { BatteryGlyph, NetGlyph, SpeakerGlyph } from "../../ui/glyphs";
import { AppWindow, CaretUp } from "../../ui/iconset";
import { clocks } from "../clocks/store";
import { normalizeZones } from "../clocks/zones";
import { AppIcon } from "../launcher/AppIcon";
import { useIcons } from "../launcher/store";
import { liveOn } from "../wallpapers/model";
import { screenOf, thumbOf, useWallNow } from "../wallpapers/store";
import { itemName } from "./itemName";
import { fitIcon, TOOL_BUTTONS, type BarItem, type Zone } from "./model";
import { monitorName, useMonitors } from "./ScreenMap";
import { appsFor, screenOn, sizeFor, withScreenOn } from "./screens";
import { barPick, barScreen, demoBarOffered, setTaskbar, useBarZones } from "./store";
import { glyphSize, statusPill } from "./statusModel";
import { toolInfo } from "./toolInfo";
import { chosenChoice, isSys, isTool, isWidget, shownZones, sysOf, toolOf, widgetChoices, widgetScale } from "./widgets";
import { SampleFace, usePreviewSurface } from "./WidgetsPage";
import { StartMark } from "./window/StartMark";
import { StyledBattery, StyledNet, StyledSound } from "./window/StatusGlyphs";
import { SearchBoxFace, SYS_INFO } from "./window/SysItems";

/*
 * On top of Settings → Taskbar → Screens: the picked monitor's wallpaper with its bar, drawn from sample data. A click on an item picks it
 * for the panel below; the monitors to pick from stand over it.
 */

const ZONES: Zone[] = ["left", "center", "right"];
/** How many pinned apps the sample draws: the rest would only shrink it. */
const APPS = 8;
/** Between the bar's zones, and from its ends, CSS px. */
const GAP = 12;
const SAMPLE_POWER = { ac: false, battery: true, percent: 80, charging: false, saver: false };

/** An item as the bar draws it, at the size of a bar `height` tall. */
export function ItemFace({ id, height, iconSize, widgetSize }: { id: BarItem; height: number; iconSize: number; widgetSize: number }) {
  const s = settings.use();
  const zones = normalizeZones(clocks.use());
  const size = fitIcon(height, iconSize), glyph = Math.round(size * 0.7);
  const k = widgetScale(height, iconSize, widgetSize);
  if (isWidget(id)) {
    const choice = widgetChoices(id, zones.length > 0)[chosenChoice(id, s.taskbar.variants, s.taskbar.clock.date, zones.length > 0)];
    return (
      <span className="flex" style={{ zoom: k }}>
        <SampleFace id={id} choice={choice} s={s} zones={zones} />
      </span>
    );
  }
  if (id === "sys:searchbox") return <SearchBoxFace k={k} />;
  if (isTool(id) || isSys(id)) {
    const I = isTool(id) ? toolInfo[toolOf(id)].icon : SYS_INFO[sysOf(id)].icon;
    return <I size={glyph} weight="bold" className="shrink-0" />;
  }
  if (id === "start") return <StartMark icon={s.taskbar.startIcon} size={glyph} className="shrink-0" />;
  if (id === "apps") return <AppsFace size={size} />;
  if (id === "crest") return <CrestMark size={glyph} className="shrink-0" />;
  if (id === "tray") return <CaretUp size={Math.round(size * 0.5)} weight="bold" className="shrink-0" />;
  return <StatusFace height={height} size={size} />;
}

/** The pinned apps, the first few alone on a bar with only the open ones, whose windows this page does not know; faint with none. */
function AppsFace({ size }: { size: number }) {
  const { taskbar } = settings.use();
  const shown = appsFor(taskbar, barScreen.use());
  const pinned = (taskbar.pinned ?? []).slice(0, shown === "open" ? 3 : APPS);
  const icons = useIcons(pinned.map((f) => f.id));
  if (shown === "none" || !pinned.length) return <AppWindow size={Math.round(size * 0.7)} weight="bold" className={`shrink-0 ${shown === "none" ? "opacity-40" : ""}`} />;
  return (
    <span className="flex" style={{ gap: Math.round(size * 0.3) }}>
      {pinned.map((f) => (
        <AppIcon key={f.id} src={icons[f.id]} size={size} />
      ))}
    </span>
  );
}

/** Stato with each glyph in its chosen style, on its pill. */
function StatusFace({ height, size: icon }: { height: number; size: number }) {
  const { statusIcons: style, batteryPercent } = settings.use().taskbar;
  const size = glyphSize(icon), pill = statusPill(height);
  return (
    <span className="flex items-center gap-2 rounded-full bg-fill-2" style={{ height: pill.height, paddingInline: pill.pad }}>
      {style.net === "apple" ? <NetGlyph glyph="wifi-3" size={size} /> : <StyledNet style={style.net} glyph="wifi-3" size={size} />}
      {style.sound === "apple" ? <SpeakerGlyph glyph="mid" size={size} /> : <StyledSound style={style.sound} glyph="mid" size={size} />}
      <span className="flex items-center gap-1">
        {style.battery === "apple" ? (
          <BatteryGlyph percent={SAMPLE_POWER.percent} charging={false} tint={null} size={size} />
        ) : (
          <StyledBattery style={style.battery} power={SAMPLE_POWER} tint={null} size={size} />
        )}
        {batteryPercent && <span className="tabular text-footnote font-medium">{SAMPLE_POWER.percent}%</span>}
      </span>
    </span>
  );
}

/** The picked monitor's wallpaper as a small picture: the collection's thumbnail, else the file's, or its video's. */
export function useWallPicture(monitor: string | null): string | null {
  const { live } = settings.use().wallpapers;
  const now = useWallNow();
  const screen = now?.screens.find((s) => (monitor === null ? s.primary : s.monitor === monitor)) ?? screenOf(now, null);
  const video = liveOn(live, screen?.id ?? "");
  const thumb = video ? null : thumbOf(now, screen);
  const path = video || (thumb ? "" : (screen?.path ?? ""));
  const [read, setRead] = useState<{ path: string; url: string | null } | null>(null);
  useEffect(() => {
    if (!path) return;
    let alive = true;
    void (video ? fileSearch.thumb(path, 512) : filePreview(path)).then((url) => alive && setRead({ path, url }), () => {});
    return () => void (alive = false);
  }, [path, video]);
  return thumb ?? (read && read.path === path ? read.url : null);
}

/** The monitors, by name, with two or more: each picks whose bar the page works on. */
function Screens() {
  const picked = barScreen.use();
  const demo = demoBarOffered.use();
  const monitors = useMonitors();
  // The page goes back to the main bar with the picked monitor unplugged or made the main one.
  const gone = picked !== null && monitors.length > 0 && !monitors.some((m) => m.name === picked && !m.primary);
  useEffect(() => {
    if (gone) barScreen.set(null);
  }, [gone]);
  if (demo || monitors.length < 2) return null;
  // As they stand on the desk, left to right.
  const shown = [...monitors].sort((a, b) => a.area.x - b.area.x || a.area.y - b.area.y);
  return (
    <div role="radiogroup" aria-label={t("Bildschirme")} dir="ltr" className="flex flex-wrap gap-1.5">
      {shown.map((m) => {
        const on = m.primary ? picked === null : picked === m.name;
        return (
          <button
            key={m.name}
            role="radio"
            aria-checked={on}
            onClick={() => barScreen.set(m.primary ? null : m.name)}
            className={`pressable flex h-8 items-center rounded-[10px] px-3 text-footnote font-semibold outline-offset-1 outline-label focus-visible:outline-2 material:rounded-full ${
              on ? "bg-primary text-on-primary" : "bg-elevated text-label"
            }`}
          >
            {monitorName(monitors, m)}
          </button>
        );
      })}
    </div>
  );
}

/** Whether the picked monitor other than the main one has a bar; the main one's is the Crest taskbar's own switch, under All bars. */
function ScreenSwitch() {
  const { taskbar } = settings.use();
  const picked = barScreen.use();
  const monitors = useMonitors();
  if (picked === null) return null;
  const others = monitors.filter((m) => !m.primary).map((m) => m.name);
  return (
    <label className="ms-auto flex h-8 items-center gap-2 rounded-[10px] bg-elevated px-3 text-footnote font-semibold text-label material:rounded-full">
      {t("Leiste auf diesem Bildschirm")}
      <Switch label={t("Leiste auf diesem Bildschirm")} checked={screenOn(taskbar, picked)} onChange={(on) => setTaskbar((cur) => withScreenOn(cur, picked, on, others))} />
    </label>
  );
}

export function BarStage({ selected }: { selected: BarItem | null }) {
  const s = settings.use();
  const { taskbar } = s;
  const screen = barScreen.use();
  const picture = useWallPicture(screen);
  const on = taskbar.enabled && (screen === null || screenOn(taskbar, screen));
  const top = taskbar.position === "top";
  return (
    <div
      className={`relative flex h-[184px] shrink-0 justify-between overflow-hidden rounded-[16px] bg-fill-2 bg-cover bg-center contours:bg-elevated material:rounded-[24px] ${top ? "flex-col-reverse" : "flex-col"}`}
      style={picture ? { backgroundImage: `url("${picture}")` } : undefined}
    >
      <div className="flex flex-wrap items-center gap-1.5 p-3">
        <Screens />
        <ScreenSwitch />
      </div>
      {on ? (
        <SampleBar selected={selected} />
      ) : (
        <div className="m-3 flex items-center gap-3 self-center rounded-[12px] bg-elevated px-4 py-2 text-footnote text-label">
          {taskbar.enabled ? t("Keine Leiste auf diesem Bildschirm") : t("Die Crest-Taskleiste ist ausgeschaltet")}
          {!taskbar.enabled && <Button onClick={() => setTaskbar({ enabled: true })}>{t("Einschalten")}</Button>}
        </div>
      )}
    </div>
  );
}

/** The bar in its shape with the items it shows, shrunk where they are wider than the picture. */
function SampleBar({ selected }: { selected: BarItem | null }) {
  const s = settings.use();
  const { taskbar } = s;
  const { shape } = taskbar;
  const { height, iconSize, widgetSize } = sizeFor(taskbar, barScreen.use());
  const zones = shownZones(useBarZones(), TOOL_BUTTONS.map((id) => ({ id, enabled: true })));
  const surface = usePreviewSurface(s);
  const box = useRef<HTMLDivElement>(null), bar = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState({ width: 0, need: 0 });
  useLayoutEffect(() => {
    const el = box.current, line = bar.current;
    if (!el || !line) return;
    const measure = () => {
      const need = [...line.children].reduce((sum, zone) => sum + (zone as HTMLElement).offsetWidth, 4 * GAP);
      setRoom((cur) => (cur.width === el.clientWidth && cur.need === need ? cur : { width: el.clientWidth, need }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    for (const node of [el, ...line.children]) observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const k = room.need ? Math.min(1, room.width / room.need) : 1;
  const tiles = shape === "tiles", top = taskbar.position === "top";
  const radius = shape === "docked" || tiles ? "" : shape === "capsule" ? "rounded-full" : "rounded-[14px]";
  return (
    <div className={shape === "docked" ? "" : "p-3"}>
      <div ref={box} className="relative" style={{ height: height * k }}>
        <div
          ref={bar}
          role="group"
          aria-label={t("Inhalt der Leiste")}
          dir="ltr"
          className={`absolute left-1/2 flex items-center justify-between text-label ${top ? "top-0" : "bottom-0"} ${radius}`}
          style={{
            ...surface,
            ...(tiles && { background: "transparent" }),
            height,
            gap: GAP,
            paddingInline: GAP,
            width: shape === "capsule" ? "max-content" : room.width / k || "100%",
            transform: `translateX(-50%) scale(${k})`,
            transformOrigin: top ? "50% 0" : "50% 100%",
          }}
        >
          {ZONES.map((zone) => (
            <div key={zone} className="flex h-full flex-none items-center gap-0.5">
              {zones[zone].map((id) => (
                <button
                  key={id}
                  aria-label={itemName(id)}
                  title={itemName(id)}
                  aria-pressed={id === selected}
                  onClick={() => barPick.set(id)}
                  className={`flex h-[calc(100%-6px)] min-w-7 shrink-0 items-center justify-center rounded-[10px] px-1.5 outline-label focus-visible:outline-2 ${
                    id === selected ? "bg-fill-2 ring-2 ring-accent ring-inset material:ring-primary" : "hover:bg-fill-2"
                  }`}
                  style={tiles && id !== selected ? { background: surface.background } : undefined}
                >
                  <span aria-hidden className="pointer-events-none flex">
                    <ItemFace id={id} height={height} iconSize={iconSize} widgetSize={widgetSize} />
                  </span>
                </button>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
