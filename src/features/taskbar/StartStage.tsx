import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { motion } from "motion/react";
import { content } from "../../design/motion";
import { t } from "../../i18n";
import { settings } from "../../settings/store";
import { Button } from "../../ui/controls";
import { AppWindow, ClipboardText, MagnifyingGlass, Power, SquaresFour, type Icon } from "../../ui/iconset";
import { CLIP_ICONS, clipKind } from "../clipboard/shared";
import { AppIcon } from "../launcher/AppIcon";
import { launcherApps, loadApps, useIcons } from "../launcher/store";
import { keycaps } from "../window/hotkeys";
import { keyText } from "../window/WindowSettings";
import { useWallPicture } from "./BarStage";
import { keyOf, placesOf } from "./folderModel";
import { PANEL_EDGE, fitPanel } from "./panelModel";
import { SPOTLIGHT_PILL, SPOTLIGHT_W } from "./spotlight";
import { CENTER_PAD, FULL_BOTTOM, FULL_TOP, START_GAP, START_PAD, centerSize, drawnLook, fitCols, fullGrid, startCell, startSize, type StartLook } from "./start/look";
import { startLists } from "./start/model";
import { startPins } from "./start/store";
import { START_PARTS, type StartPart } from "./startParts";
import { setTaskbar, startPart } from "./store";
import { GRID, ICONS, carouselBox, carouselFoot, gridLayout, gridPicture, iconsLayout, type SwitchWindow } from "./switcher";
import { usePreviewSurface } from "./WidgetsPage";
import { StartIcon } from "./window/StartIcon";
import { StartMark } from "./window/StartMark";

/*
 * On top of Settings → Start menu: the main monitor's wallpaper with what the chosen part opens drawn on it as it is set, over a small
 * bar, and under it the four parts to choose from. Only a picture: nothing in it can be clicked but the way to switch a part on.
 */

/** The stage's height, px; the pictures are scaled to it. */
const H = 380;
/** The sample bar's height, and its distance from the stage's edge unless it is docked. */
const BAR = 34, EDGE = 10;
/** An app on the sample bar with its gap, and the time's room. */
const STEP = 32, TIME = 62;
/** Between the bar and the menu over it, and from the menu to the stage's far edge. */
const AIR = 10;

/** Behind every drawn desktop: the wallpaper, or colours of its kind while there is none to show. */
export const wallStyle = (picture: string | null): CSSProperties =>
  picture ? { backgroundImage: `url("${picture}")`, backgroundSize: "cover", backgroundPosition: "center" } : { backgroundImage: "linear-gradient(165deg, #24407a 0%, #4a4f93 45%, #8d5c86 100%)" };

/** This monitor at the app's scale, less the panel's room at both sides: the panel as it opens on it, without the bar's own height, which only takes from the tallest. */
export function onScreen(look: StartLook, lists: number) {
  const zoom = settings.get().behavior.scale / 100, all = { w: screen.width / zoom, h: screen.height / zoom };
  const room = { w: screen.width - 2 * PANEL_EDGE, h: screen.height - 2 * PANEL_EDGE };
  if (look.layout === "full") return { size: all, all, cols: fullGrid(look, all).cols };
  const size = look.layout === "center" ? fitPanel(centerSize(look, all), room, zoom) : fitPanel(startSize(look, lists), { ...room, h: Infinity }, zoom);
  return { size, all, cols: fitCols(look, size.w - (look.layout === "center" ? 2 * CENTER_PAD : START_PAD)) };
}

/** The menu's first pins with their icons. */
export function usePins(count: number) {
  const { apps } = launcherApps.use();
  settings.use();
  const pins = startPins(apps).slice(0, count);
  return { pins, icons: useIcons(pins.map((p) => p.id)) };
}

/** A picture of `w` × `h` px drawn at `scale`, taking only the room it shows in. */
function Scaled({ w, h, scale, className = "", style, children }: { w: number; h: number; scale: number; className?: string; style?: CSSProperties; children: ReactNode }) {
  return (
    <div className="absolute" style={{ width: w * scale, height: h * scale, ...style }}>
      <div className={`absolute top-0 left-0 origin-top-left ${className}`} style={{ width: w, height: h, transform: `scale(${scale})` }}>
        {children}
      </div>
    </div>
  );
}

const LINE = "rounded-full bg-fill-2";

export function StartStage() {
  useEffect(() => void loadApps(), []);
  const { taskbar } = settings.use();
  const part = startPart.use();
  const picture = useWallPicture(null);
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    setW(el.clientWidth);
    const observer = new ResizeObserver(() => setW(el.clientWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const off: Partial<Record<StartPart, [string, () => void]>> = {
    ...(!taskbar.startMenu && { menu: ["Die Windows-Taste öffnet das Startmenü von Windows", () => setTaskbar({ startMenu: true })] }),
    ...(!taskbar.clipKey && { clipboard: ["Win+V öffnet den Verlauf von Windows", () => setTaskbar({ clipKey: true })] }),
    ...(!taskbar.altTab && { switcher: ["Alt+Tab öffnet die Ansicht von Windows", () => setTaskbar({ altTab: true })] }),
  };
  const windows = off[part];
  const look = drawnLook(taskbar.startLook);
  const over = part === "switcher" && taskbar.altTabLook === "carousel";
  const bar = sampleBar(w, taskbar.shape, taskbar.zones.left.includes("start"));
  return (
    <div ref={box} dir="ltr" className="relative shrink-0 overflow-hidden rounded-[16px] material:rounded-[24px]" style={{ height: H, ...wallStyle(picture) }}>
      {/* The bar stands over the whole screen's menu and under the carousel, as on the desktop. */}
      {w > 0 && (
        <motion.div key={`${part}-${windows ? "off" : "on"}`} aria-hidden={!windows} className={`absolute inset-0 ${over ? "z-10" : ""}`} initial={{ opacity: 0 }} animate={{ opacity: 1, transition: content.enter }}>
          {windows ? (
            <div className="flex h-full items-center justify-center p-6" style={taskbar.position === "top" ? { paddingTop: BAR + EDGE } : { paddingBottom: BAR + EDGE }}>
              <div dir="auto" className="flex max-w-full flex-wrap items-center justify-center gap-3 rounded-[14px] bg-elevated px-4 py-3 text-body text-label">
                {t(windows[0])}
                <Button onClick={windows[1]}>{t("Einschalten")}</Button>
              </div>
            </div>
          ) : part === "menu" ? (
            look.layout === "full" ? <FullScene look={look} w={w} /> : <MenuScene look={look} w={w} start={bar.start} top={taskbar.position === "top"} />
          ) : part === "search" ? (
            <SearchScene w={w} centred={taskbar.spotlight} top={taskbar.position === "top"} />
          ) : part === "clipboard" ? (
            <ClipScene w={w} />
          ) : (
            <SwitchScene w={w} />
          )}
        </motion.div>
      )}
      {w > 0 && <SampleBar bar={bar} />}
    </div>
  );
}

/** Where the small bar and its Start icon stand on a stage `w` wide, by the shape of the real one. */
function sampleBar(w: number, shape: string, atLeft: boolean) {
  const apps = Math.max(0, Math.min(5, Math.floor((w - 160) / STEP)));
  const line = (apps + 1) * STEP;
  const wide = shape === "capsule" ? line + TIME + 24 : shape === "docked" ? w : w - 2 * EDGE;
  const x = (w - wide) / 2;
  const from = shape === "capsule" ? 8 : atLeft ? 8 : (wide - line) / 2;
  return { apps, wide, x, from, start: x + from + STEP / 2, docked: shape === "docked", round: shape === "capsule" };
}

function SampleBar({ bar }: { bar: ReturnType<typeof sampleBar> }) {
  const s = settings.use();
  const surface = usePreviewSurface(s);
  const { startIcon, position, pinned } = s.taskbar;
  const own = (pinned ?? []).slice(0, bar.apps);
  const { pins } = usePins(bar.apps);
  const apps = own.length ? own : pins;
  const icons = useIcons(apps.map((a) => a.id));
  const edge = bar.docked ? 0 : EDGE;
  return (
    <div aria-hidden className={`absolute text-label ring-1 ring-separator ${bar.docked ? "" : bar.round ? "rounded-full" : "rounded-[12px]"}`} style={{ ...surface, left: bar.x, width: bar.wide, height: BAR, ...(position === "top" ? { top: edge } : { bottom: edge }) }}>
      <span className="absolute inset-y-0 flex items-center" style={{ left: bar.from }}>
        <span className="flex justify-center" style={{ width: STEP }}>
          <StartMark icon={startIcon} size={15} />
        </span>
        {apps.map((a) => (
          <span key={a.id} className="flex justify-center" style={{ width: STEP }}>
            <AppIcon src={icons[a.id]} size={20} />
          </span>
        ))}
      </span>
      <span className="tabular absolute inset-y-0 right-3 flex items-center text-footnote font-semibold">12:45</span>
    </div>
  );
}

/** The user's own pins and folders in the menu's cells. */
function Cells({ look, count, h }: { look: StartLook; count: number; h: number }) {
  const { pins, icons } = usePins(Infinity);
  const places = placesOf({ pinned: pins, folders: settings.use().taskbar.startFolders }).slice(0, count);
  const name = new Map(pins.map((p) => [p.id, p.name]));
  return places.map((p) => (
    <span key={typeof p === "string" ? p : keyOf(p)} className="flex min-w-0 flex-col items-center justify-center gap-1.5 px-1" style={{ height: h }}>
      {typeof p === "string" ? <StartIcon src={icons[p]} look={look} size={look.iconSize} /> : <StartIcon minis={p.apps.map((a) => icons[a])} look={look} size={look.iconSize} />}
      {look.names && <span className="w-full truncate text-center text-footnote text-label">{typeof p === "string" ? name.get(p) : p.name || t("Ordner")}</span>}
    </span>
  ));
}

/** The menu over the bar or the panel in the middle, whole and in its own measures, only smaller. */
function MenuScene({ look, w: room, start, top }: { look: StartLook; w: number; start: number; top: boolean }) {
  const s = settings.use();
  const surface = usePreviewSurface(s);
  const centred = look.layout === "center";
  const shown = startLists(s.taskbar);
  // In the centred panel the two stand over the grid, as rows of apps, and only with every app on.
  const recent = shown.recent && (!centred || s.taskbar.startAllApps), installed = shown.installed && (!centred || s.taskbar.startAllApps);
  const heads = centred ? [recent && t("Meistgenutzt"), installed && t("Kürzlich installiert")] : [installed && t("Kürzlich installiert"), recent && t("Zuletzt geöffnet")];
  const lists = heads.filter((x): x is string => !!x);
  const { size, cols } = onScreen(look, lists.length), { w, h } = size;
  const over = H - BAR - EDGE - 2 * AIR;
  const scale = Math.min(over / h, (room - 2 * EDGE) / w, 1);
  const cell = startCell(look);
  const left = centred || look.place === "center" ? (room - w * scale) / 2 : Math.min(room - EDGE - w * scale, Math.max(EDGE, start - (w * scale) / 2));
  const free = BAR + EDGE + AIR;
  // The panel stands in the middle of the room beside the bar, the menu against the bar.
  const y = centred ? (top ? free : AIR) + (over - h * scale) / 2 : top ? free : H - free - h * scale;
  const grid = { gap: START_GAP, gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` };
  return (
    <Scaled w={w} h={h} scale={scale} style={{ left, top: y }}>
      <div className={`flex size-full flex-col overflow-hidden text-label ring-1 ring-separator ${centred ? "rounded-[30px] px-7" : "rounded-[28px] px-4 pt-4 pb-2.5"}`} style={surface}>
        {centred ? (
          <>
            <span className="flex h-[68px] shrink-0 items-center gap-2.5 border-b border-separator text-title text-label-3">
              <MagnifyingGlass size={20} weight="bold" className="text-label-2" />
              {t("Suchen")}
            </span>
            <span className="flex shrink-0 gap-2 py-3">
              {[56, 96, 104, 120, 88].map((c, i) => (
                <span key={c} className={`h-8 rounded-[10px] ${i ? "bg-fill-1" : "bg-fill-3"}`} style={{ width: c }} />
              ))}
            </span>
            {lists.map((head) => (
              <span key={head} className="shrink-0 pb-2">
                <span className="flex h-7 items-center px-1 text-footnote font-semibold text-label-2">{head}</span>
                <span className="grid overflow-hidden" style={{ ...grid, height: cell.h }}>
                  <Cells look={look} count={cols} h={cell.h} />
                </span>
              </span>
            ))}
            <div className="grid min-h-0 flex-1 content-start overflow-hidden" style={grid}>
              <Cells look={look} count={cols * (look.panel ? Math.ceil(h / cell.h) : look.rows)} h={cell.h} />
            </div>
          </>
        ) : (
          <>
            <div className="flex h-10 shrink-0 items-center gap-2.5 rounded-full bg-fill-2 px-4 text-body text-label-3">
              <MagnifyingGlass size={16} weight="bold" className="text-label-2" />
              {t("Suchen")}
            </div>
            <div className="mt-3 flex h-7 shrink-0 items-center justify-between text-footnote font-semibold text-label-2">
              {t("Angeheftete Apps")}
              <span className={`h-6 w-24 ${LINE}`} />
            </div>
            <div className="mt-1 grid min-h-0 flex-1 content-start overflow-hidden" style={grid}>
              <Cells look={look} count={cols * look.rows} h={cell.h} />
            </div>
            {lists.map((head) => (
              <div key={head} className="flex h-[132px] shrink-0 flex-col justify-end gap-2 pb-2">
                <span className="text-footnote font-semibold text-label-2">{head}</span>
                <span className="grid grid-cols-2 gap-x-6 gap-y-3">
                  {[0, 1, 2, 3].map((i) => (
                    <span key={i} className="flex h-7 items-center gap-2.5">
                      <span className="size-7 rounded-[8px] bg-fill-3" />
                      <span className={`h-2.5 ${LINE}`} style={{ width: `${62 - i * 8}%` }} />
                    </span>
                  ))}
                </span>
              </div>
            ))}
            <div className="mt-2 flex shrink-0 items-center justify-between border-t border-separator pt-2">
              <span className="flex h-10 items-center gap-2.5">
                <span className="size-8 rounded-full bg-fill-3" />
                <span className={`h-3 w-20 ${LINE}`} />
              </span>
              <Power size={18} weight="bold" className="me-2 text-label-2" />
            </div>
          </>
        )}
      </div>
    </Scaled>
  );
}

/** The whole screen under the bar: one page of the pins, spread as on this monitor. */
function FullScene({ look, w: room }: { look: StartLook; w: number }) {
  const surface = usePreviewSurface(settings.use());
  const { all } = onScreen(look, 0);
  const { cols, rows, cellW, cellH } = fullGrid(look, all);
  const scale = Math.min(H / all.h, room / all.w);
  // The page keeps the monitor's measures in the middle of a stage of other proportions.
  const h = H / scale, y = (h - all.h) / 2;
  return (
    <>
      <div className="absolute inset-0 opacity-80 backdrop-blur-xl" style={{ background: surface.background }} />
      <Scaled w={all.w} h={h} scale={scale} className="text-label" style={{ left: (room - all.w * scale) / 2, top: 0 }}>
        <div className="size-full" style={{ ...surface, background: "none" }}>
          <span className="absolute left-1/2 flex h-[46px] w-[360px] -translate-x-1/2 items-center gap-2.5 rounded-full bg-fill-2 px-4 text-body text-label-3 ring-1 ring-separator" style={{ top: y + 62 }}>
            <MagnifyingGlass size={16} weight="bold" className="text-label-2" />
            {t("Suchen")}
          </span>
          <div className="absolute inset-x-0 grid content-center justify-center" style={{ top: y + FULL_TOP, height: all.h - FULL_TOP - FULL_BOTTOM, gridTemplateColumns: `repeat(${cols}, ${cellW}px)` }}>
            <Cells look={look} count={cols * rows} h={cellH} />
          </div>
        </div>
      </Scaled>
    </>
  );
}

/** The search with a first result chosen, in the middle or over the bar. */
function SearchScene({ w: room, centred, top }: { w: number; centred: boolean; top: boolean }) {
  const surface = usePreviewSurface(settings.use());
  const { pins, icons } = usePins(Infinity);
  const query = (pins[0]?.name ?? "").slice(0, 2);
  const hits = pins.filter((p) => query && p.name.toLowerCase().includes(query.toLowerCase())).slice(0, 4);
  const h = SPOTLIGHT_PILL + (hits.length ? hits.length * 48 + 17 : 0);
  const scale = Math.min(0.85, (room - 2 * EDGE) / SPOTLIGHT_W);
  const free = BAR + EDGE + AIR;
  return (
    <Scaled w={SPOTLIGHT_W} h={h} scale={scale} style={{ left: (room - SPOTLIGHT_W * scale) / 2, ...(centred ? { top: (top ? free : AIR) + (H - free - AIR - h * scale) / 2 } : top ? { top: free } : { bottom: free }) }}>
      <div className={`flex size-full flex-col overflow-hidden text-label ring-1 ring-separator ${hits.length ? "rounded-[24px]" : "rounded-full"}`} style={surface}>
        <span className="flex shrink-0 items-center gap-3 px-[18px] text-[22px] tracking-[-0.01em]" style={{ height: SPOTLIGHT_PILL }}>
          <MagnifyingGlass size={24} weight="bold" className="shrink-0 text-label-2" />
          {query || <span className="text-label-3">{t("Suchen")}</span>}
          {hits[0] && <span className="min-w-0 truncate rounded-[7px] bg-fill-2 px-2 py-0.5 text-title text-label-2">— {hits[0].name}</span>}
          {hits[0] && (
            <span className="ms-auto flex shrink-0">
              <AppIcon src={icons[hits[0].id]} size={32} />
            </span>
          )}
        </span>
        {hits.length > 0 && (
          <span className="flex flex-col border-t border-separator p-2">
            {hits.map((p, i) => (
              <span key={p.id} className={`flex h-12 items-center gap-3 rounded-[12px] px-3 ${i ? "" : "bg-fill-2"}`}>
                <AppIcon src={icons[p.id]} size={28} />
                <span className="truncate text-title">{p.name}</span>
              </span>
            ))}
          </span>
        )}
      </div>
    </Scaled>
  );
}

/** Crest's clipboard with one copy of each kind, the first pinned. */
function ClipScene({ w: room }: { w: number }) {
  const s = settings.use();
  const surface = usePreviewSurface(s);
  const top = s.taskbar.position === "top";
  const kinds = ["text", "link", "image", "files"] as const;
  const h = SPOTLIGHT_PILL + 17 + 2 * 28 + kinds.length * 52;
  const scale = Math.min(0.85, (room - 2 * EDGE) / SPOTLIGHT_W);
  const free = BAR + EDGE + AIR;
  return (
    <Scaled w={SPOTLIGHT_W} h={h} scale={scale} style={{ left: (room - SPOTLIGHT_W * scale) / 2, top: (top ? free : AIR) + (H - free - AIR - h * scale) / 2 }}>
      <div className="flex size-full flex-col overflow-hidden rounded-[24px] text-label ring-1 ring-separator" style={surface}>
        <span className="flex shrink-0 items-center gap-3 px-[18px] text-[22px] tracking-[-0.01em] text-label-3" style={{ height: SPOTLIGHT_PILL }}>
          <MagnifyingGlass size={24} weight="bold" className="shrink-0 text-label-2" />
          {t("Kopien durchsuchen")}
        </span>
        <span className="flex flex-col border-t border-separator p-2">
          {kinds.map((kind, i) => {
            const Glyph = CLIP_ICONS[kind];
            return (
              <span key={kind} className="flex flex-col">
                {i < 2 && <span className="flex h-7 items-center px-2 text-caption font-medium text-label-3">{t(i ? "Zuletzt kopiert" : "Angeheftete Kopien")}</span>}
                <span className={`flex h-[52px] items-center gap-3 rounded-[10px] px-2 ${i ? "" : "bg-fill-2"}`}>
                  {kind === "image" ? (
                    <span className="h-9 w-12 shrink-0 rounded-[7px]" style={wallStyle(null)} />
                  ) : (
                    <span className="flex h-9 w-12 shrink-0 items-center justify-center rounded-[7px] bg-fill-2 text-label-2">
                      <Glyph size={18} weight="bold" />
                    </span>
                  )}
                  <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <span className="h-2.5 rounded-full bg-fill-3" style={{ width: `${[64, 48, 36, 42][i]}%` }} />
                    <span className="text-caption text-label-3">{clipKind(kind)}</span>
                  </span>
                </span>
              </span>
            );
          })}
        </span>
      </div>
    </Scaled>
  );
}

/** The sample's windows: how wide each is over its height, and whose it is, by the place of its pin; the second is the chosen one. */
const SAMPLE = [[1.6, 0], [1.78, 1], [1.3, 1], [1.6, 2], [0.8, 3], [1.5, 4], [1.6, 5]] as const;

/** The chosen look of the window switcher, over the windows of the first pins. */
function SwitchScene({ w: room }: { w: number }) {
  const s = settings.use();
  const surface = usePreviewSurface(s);
  const look = s.taskbar.altTabLook;
  const { pins, icons } = usePins(6);
  const at = 1;
  const windows: SwitchWindow[] = SAMPLE.map(([ratio, app], id) => ({ id, title: pins[app]?.name ?? "", minimized: false, w: ratio * 1000, h: 1000, key: String(app), name: pins[app]?.name ?? "", pin: pins[app]?.id ?? null }));
  const icon = (w: SwitchWindow, size: number) => <AppIcon src={icons[w.pin ?? ""]} size={size} />;
  const face = (w: SwitchWindow, h: number) => (
    <span className="flex size-full flex-col overflow-hidden rounded-[8px] bg-elevated ring-1 ring-separator">
      <span className="flex shrink-0 items-center justify-end gap-1 bg-fill-2 px-2" style={{ height: Math.max(8, h * 0.09) }}>
        {[0, 1, 2].map((i) => (
          <span key={i} className="size-1.5 rounded-full bg-fill-3" />
        ))}
      </span>
      <span className="flex min-h-0 flex-1 items-center justify-center">{icon(w, Math.min(96, Math.round(h * 0.34)))}</span>
    </span>
  );
  const panel = "absolute rounded-[28px] ring-1 ring-separator";
  const put = (b: { x: number; y: number; w: number; h: number }) => ({ left: b.x, top: b.y, width: b.w, height: b.h });

  if (look === "carousel") {
    const k = H / 1080, wide = { w: room / k, h: 1080 };
    return (
      <>
        <div className="absolute inset-0 bg-black/55" />
        <Scaled w={wide.w} h={wide.h} scale={k} style={{ left: 0, top: 0 }}>
          {windows.map((w, i) => {
            const off = i - at > windows.length / 2 ? i - at - windows.length : i - at;
            const box = carouselBox(off, windows.length, w.w / w.h, { w: Math.max(wide.w, 1920), h: wide.h });
            return box && (
              <span key={w.id} className="absolute" style={{ ...put({ ...box, x: box.x - (Math.max(wide.w, 1920) - wide.w) / 2 }), opacity: box.alpha, zIndex: i === at ? 1 : 0 }}>
                {face(w, box.h)}
              </span>
            );
          })}
          <span className="absolute inset-x-0 flex items-center justify-center gap-4 text-[34px] font-semibold text-white" style={{ top: carouselFoot(wide) + 36 }}>
            {icon(windows[at], 44)}
            {windows[at].title}
          </span>
        </Scaled>
      </>
    );
  }
  const all = { w: 1920, h: 1080 };
  // Clear of the bar, which stands over them here.
  const top = s.taskbar.position === "top", free = BAR + EDGE + AIR, over = H - free - AIR;
  if (look === "icons") {
    const l = iconsLayout(windows, at, all), scale = Math.min(over / l.h, (room - 2 * EDGE) / l.w, 0.9);
    const apps = [...new Set(windows.map((w) => w.key))].slice(...l.range).map((key) => windows.find((w) => w.key === key)!);
    return (
      <Scaled w={l.w} h={l.h} scale={scale} className="text-label" style={{ left: (room - l.w * scale) / 2, top: (top ? free : AIR) + (over - l.h * scale) / 2 }}>
        <span className={panel} style={{ ...surface, ...put(l.icons) }}>
          <span className="absolute flex" style={{ left: ICONS.pad, top: ICONS.pad }}>
            {apps.map((w) => (
              <span key={w.key} className="flex flex-col items-center gap-1" style={{ width: l.cell }}>
                <span className={`flex items-center justify-center rounded-[20px] ${w.key === windows[at].key ? "bg-fill-3" : ""}`} style={{ width: l.icon, height: l.icon }}>
                  {icon(w, Math.round(l.icon * 0.7))}
                </span>
                <span className="w-full truncate px-1 text-center text-body">{w.key === windows[at].key ? w.name : ""}</span>
              </span>
            ))}
          </span>
        </span>
        <span className={panel} style={{ ...surface, ...put(l.windows) }}>
          {l.tiles.map(({ i, box, picture }) => (
            <span key={i}>
              <span className={`absolute rounded-[16px] ${i === at ? "bg-fill-3" : ""}`} style={put(box)} />
              <span className="absolute" style={put(picture)}>{face(windows[i], picture.h)}</span>
            </span>
          ))}
        </span>
      </Scaled>
    );
  }
  const l = gridLayout(windows, at, all), scale = Math.min(over / l.h, (room - 2 * EDGE) / l.w, 0.9);
  return (
    <Scaled w={l.w} h={l.h} scale={scale} className="text-label" style={{ left: (room - l.w * scale) / 2, top: (top ? free : AIR) + (over - l.h * scale) / 2 }}>
      <span className={`${panel} inset-0`} style={surface}>
        {windows.map((w, i) => {
          const box = l.tiles[i];
          return (
            <span key={w.id}>
              <span className={`absolute flex items-start gap-2 rounded-[16px] ${i === at ? "bg-fill-3 ring-2 ring-label" : ""}`} style={{ ...put(box), padding: GRID.tile }}>
                {icon(w, 22)}
                <span className="min-w-0 truncate text-body">{w.title}</span>
              </span>
              <span className="absolute" style={put(gridPicture(box, l.picture))}>{face(w, l.picture)}</span>
            </span>
          );
        })}
      </span>
    </Scaled>
  );
}

const PART: Record<StartPart, [Icon, string]> = {
  menu: [SquaresFour, "Menü Start"],
  search: [MagnifyingGlass, "Suche"],
  clipboard: [ClipboardText, "Zwischenablage"],
  switcher: [AppWindow, "Fenster wechseln"],
};

/** The four parts of the page, each with the key that opens it. */
export function StartPartCards() {
  const part = startPart.use();
  const { search } = settings.use().behavior.hotkeys;
  const keys: Record<StartPart, string> = {
    menu: "Win",
    search: search ? keycaps(search).map(keyText).join(" + ") : t("Nicht gesetzt"),
    clipboard: "Win + V",
    switcher: "Alt + Tab",
  };
  return (
    <div className="@container shrink-0">
      <div role="group" aria-label={t("Menü Start")} className="grid grid-cols-2 gap-2 @min-[720px]:grid-cols-4">
        {START_PARTS.map((id) => {
          const [I, name] = PART[id], on = id === part;
          return (
            <button
              key={id}
              aria-pressed={on}
              onClick={() => startPart.set(id)}
              className={`pressable flex min-w-0 items-center gap-3 rounded-[14px] p-3.5 text-start outline-offset-2 outline-label transition-colors duration-150 focus-visible:outline-2 material:rounded-[20px] ${
                on ? "bg-secondary-container text-on-secondary-container ring-2 ring-inset ring-label material:ring-primary" : "bg-fill-1 text-label hover:bg-fill-2 contours:bg-elevated"
              }`}
            >
              <span className="flex size-10 shrink-0 items-center justify-center rounded-[11px] bg-fill-2 material:rounded-[14px]">
                <I size={20} weight="bold" />
              </span>
              <span className="flex min-w-0 flex-col">
                <span className="text-body leading-tight font-semibold break-words">{t(name)}</span>
                <span dir="ltr" className="truncate text-footnote opacity-70 rtl:text-end">{keys[id]}</span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
