import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { animate, useReducedMotion } from "motion/react";
import { createStore } from "../../../lib/store";
import { t } from "../../../i18n";
import { taskbar } from "../../../platform/services";
import { settings } from "../../../settings/store";
import { X } from "../../../ui/iconset";
import { AppIcon } from "../../launcher/AppIcon";
import { useIcons } from "../../launcher/store";
import type { SwitchLook } from "../model";
import { groupIcons } from "../store";
import { GRID, ICONS, appsOf, around, carouselBox, carouselFoot, closeAt, firstAt, gridLayout, gridPicture, iconsLayout, moveAt, ratioOf, stepAt, windowed, type Room, type SwitchBox, type SwitchEvent, type SwitchWindow } from "../switcher";
import type { HitRect } from "./BarMenu";
import { panelGlass, type PanelSurface } from "./BarPanel";

/** The open switcher: its windows, the chosen one, and whether it is drawn yet. */
export const switching = createStore<{ windows: SwitchWindow[]; at: number; shown: boolean } | null>(null);

/** Alt+Tab let go sooner than this switches with nothing drawn, so a quick tap never flashes the screen. */
const SHOW_MS = 70;
let timer = 0;

/** Closes the switcher and takes its pictures away; `tell` when the page did it by itself, as Rust knows of its own keys. */
export function endSwitch(tell = true) {
  window.clearTimeout(timer);
  const open = switching.get();
  if (!open) return;
  switching.set(null);
  if (open.shown) void taskbar.preview([]).catch(() => {});
  if (tell) void taskbar.switchEnd().catch(() => {});
}

function pick(w: SwitchWindow | undefined, tell: boolean, refused: (name: string) => void) {
  endSwitch(tell);
  if (w) void taskbar.window(w.id, "activate").catch((code: unknown) => code === "refused" && refused(w.name));
}

function closeWindow(at: number) {
  const open = switching.get(), w = open?.windows[at];
  if (!open || !w) return;
  void taskbar.window(w.id, "close").catch(() => {});
  const { altTabLook } = settings.get().taskbar;
  // Another window than the chosen one leaves the choice where it is.
  const rest = at === open.at ? closeAt(open.windows, at, altTabLook) : { windows: open.windows.filter((_, i) => i !== at), at: open.at - Number(at < open.at) };
  if (rest) switching.set({ ...open, ...rest });
  else endSwitch();
}

/** The page's room at Crest's scale. */
const roomNow = (): Room => {
  const zoom = settings.get().behavior.scale / 100;
  return { w: innerWidth / zoom, h: innerHeight / zoom };
};

/** One key from Rust. `refused`: Windows kept the picked app's window back. */
export function onSwitchKey(e: SwitchEvent, refused: (name: string) => void): void {
  const look = settings.get().taskbar.altTabLook;
  if (e.kind === "open") {
    window.clearTimeout(timer);
    if (!e.windows.length) return endSwitch();
    const own = groupIcons.get(), keys = [...new Set(e.windows.filter((w) => !w.pin && !(w.key in own)).map((w) => w.key))];
    if (keys.length) void taskbar.icons(keys).then((icons) => groupIcons.set((s) => ({ ...s, ...icons })), () => {});
    switching.set({ windows: e.windows, at: firstAt(e.windows, e.front, e.back, look), shown: false });
    timer = window.setTimeout(() => switching.set((s) => s && { ...s, shown: true }), SHOW_MS);
    return;
  }
  const open = switching.get();
  if (!open) return;
  if (e.kind === "commit") return pick(open.windows[open.at], false, refused);
  if (e.kind === "cancel") return endSwitch(false);
  if (e.kind === "close") return closeWindow(open.at);
  const at = e.kind === "step" ? stepAt(open.windows, open.at, e.back, look) : moveAt(open.windows, open.at, e.dir, look, roomNow());
  switching.set({ ...open, at });
}

interface Slot extends SwitchBox {
  id: number;
  alpha?: number;
}

/**
 * The windows' live pictures in `slots` (the window's px), which Rust draws over the page (preview.rs). One call at a time and the newest
 * set next, so a turning carousel never queues up old places. The windows with no picture come back: they show their icon.
 */
function usePictures(slots: Slot[]): ReadonlySet<number> {
  const [none, setNone] = useState<ReadonlySet<number>>(new Set());
  const next = useRef<Slot[] | null>(null), busy = useRef(false);
  const key = JSON.stringify(slots);
  useLayoutEffect(() => {
    const send = () => {
      const set = next.current;
      if (busy.current || !set || !switching.get()) return;
      next.current = null;
      busy.current = true;
      taskbar
        .preview(set)
        .then(
          (answers) =>
            setNone((old) => {
              const now = new Set(old);
              set.forEach((s, i) => (answers[i] ? now.delete(s.id) : now.add(s.id)));
              return now.size === old.size && [...now].every((id) => old.has(id)) ? old : now;
            }),
          () => {},
        )
        .finally(() => {
          busy.current = false;
          send();
        });
    };
    next.current = slots;
    send();
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return none;
}

type IconOf = (w: SwitchWindow) => string | null | undefined;

/** What every look gets: `zoom` Crest's scale, `room` the page's at that scale, and its clicks. */
interface LookProps {
  windows: SwitchWindow[];
  at: number;
  room: Room;
  zoom: number;
  icon: IconOf;
  surface: PanelSurface;
  onPick: (i: number) => void;
}

/** Crest's Alt+Tab in the middle of the monitor in front, in one of its three looks. It comes and goes at once: it is used all day. */
export function Switcher({ onPlace, surface = {}, onRefused }: { onPlace: (box: HitRect | null) => void; surface?: PanelSurface; onRefused: (name: string) => void }) {
  const open = switching.use();
  const { behavior, taskbar: { altTabLook } } = settings.use();
  const zoom = behavior.scale / 100;
  const [view, setView] = useState({ w: innerWidth, h: innerHeight });
  useEffect(() => {
    const onResize = () => setView({ w: innerWidth, h: innerHeight });
    addEventListener("resize", onResize);
    return () => removeEventListener("resize", onResize);
  }, []);
  // The whole window takes the pointer: a press beside the switcher closes it.
  useLayoutEffect(() => {
    onPlace({ x: 0, y: 0, w: view.w, h: view.h });
    return () => onPlace(null);
  }, [onPlace, view]);
  const windows = open?.windows ?? [];
  const pinned = useIcons([...new Set(windows.flatMap((w) => w.pin ?? []))], true), own = groupIcons.use();
  if (!open) return null;
  const Look = LOOKS[altTabLook];
  return (
    <div role="dialog" aria-label={t("Fenster wechseln")} data-notch-hit dir="ltr" className="fixed inset-0" onPointerDown={(e) => e.target === e.currentTarget && endSwitch()}>
      <Look
        windows={windows}
        at={open.at}
        room={{ w: view.w / zoom, h: view.h / zoom }}
        zoom={zoom}
        icon={(w) => (w.pin ? pinned[w.pin] : own[w.key])}
        surface={surface}
        onPick={(i) => pick(open.windows[i], true, onRefused)}
      />
    </div>
  );
}

/** A panel in the bar's surface at `box`, CSS px at 100 % of Crest's scale. */
function Glass({ box, radius, surface, innerRef, children }: { box: SwitchBox; radius: number; surface: PanelSurface; innerRef?: RefObject<HTMLDivElement | null>; children: ReactNode }) {
  return (
    <div ref={innerRef} className="absolute" style={{ left: box.x, top: box.y, width: box.w, height: box.h, borderRadius: radius }} onPointerDown={(e) => e.stopPropagation()}>
      <div className="absolute inset-0 overflow-clip" style={{ borderRadius: radius, background: surface.mica ?? surface.fill ?? "var(--color-notch)", boxShadow: radius ? "var(--shadow-panel)" : undefined }}>
        {children}
      </div>
      {surface.rim && radius > 0 && <div aria-hidden className="pointer-events-none absolute inset-0" style={{ borderRadius: radius, ...surface.rim }} />}
    </div>
  );
}

/** Everything in `box` drawn at Crest's scale and in the surface's ink; `box` is in the page's px at that scale. */
function Scaled({ zoom, surface, box, children }: { zoom: number; surface: PanelSurface; box: SwitchBox; children: ReactNode }) {
  return (
    <div
      data-theme-ink={surface.ink ? "" : undefined}
      className="pointer-events-none absolute text-label [&>*]:pointer-events-auto"
      style={{ zoom, left: box.x, top: box.y, width: box.w, height: box.h, ...(surface.ink && { ...surface.ink, color: "var(--color-label)" }) }}
    >
      {children}
    </div>
  );
}

/** Tells the bar's glass (BarGlass.tsx) where the panels are, in the window's px, until they go. */
function useGlass(box: SwitchBox, zoom: number, radius: number, first: RefObject<HTMLElement | null>, second?: RefObject<HTMLElement | null>, whole = false) {
  const x = box.x * zoom, y = box.y * zoom, w = box.w * zoom, h = box.h * zoom;
  useLayoutEffect(() => {
    if (first.current) panelGlass.set({ box: { x, y, w, h }, el: first.current, also: second?.current ?? undefined, radius: radius * zoom, whole });
  }, [x, y, w, h, zoom, radius, first, second, whole]);
  useEffect(() => {
    const el = first.current;
    return () => panelGlass.set((g) => (g && g.el === el ? null : g));
  }, [first]);
}

/** `box` in the window's whole px, from a look's own corner. */
const slotAt = (id: number, box: SwitchBox, from: { x: number; y: number }, zoom: number): Slot => ({
  id,
  x: Math.round((from.x + box.x) * zoom),
  y: Math.round((from.y + box.y) * zoom),
  w: Math.round(box.w * zoom),
  h: Math.round(box.h * zoom),
});

const middle = (room: Room, size: Room): SwitchBox => ({ x: Math.round((room.w - size.w) / 2), y: Math.round((room.h - size.h) / 2), w: size.w, h: size.h });
const place = (b: SwitchBox): CSSProperties => ({ left: b.x, top: b.y, width: b.w, height: b.h });

/** The place of a window's picture; its icon where it has none, as a minimized one. */
function Picture({ w, box, src, bare, style }: { w: SwitchWindow; box: SwitchBox; src: string | null | undefined; bare: boolean; style?: CSSProperties }) {
  return (
    <span aria-hidden className="pointer-events-none absolute flex items-center justify-center rounded-[8px] bg-fill-1" style={{ ...place(box), ...style }}>
      {(bare || w.minimized) && <AppIcon src={src} size={Math.round(Math.min(56, box.h * 0.5))} />}
    </span>
  );
}

/** Closes window `i`; over the tile's own button, never in it. */
function CloseButton({ i, name, style }: { i: number; name: string; style?: CSSProperties }) {
  return (
    <button tabIndex={-1} aria-label={t("Fenster schließen") + `: ${name}`} className="pressable absolute flex size-6 items-center justify-center rounded-full bg-fill-2 text-label-2 hover:bg-red hover:text-notch" style={style} onClick={() => closeWindow(i)}>
      <X size={12} weight="bold" />
    </button>
  );
}

/** The keys that work while Alt is held. */
function Hints({ style }: { style: CSSProperties }) {
  const keys: [string, string][] = [
    ["Tab", t("Weiter")],
    [t("Pfeiltasten"), t("Bewegen")],
    [t("Entf"), t("Fenster schließen")],
    ["Esc", t("Abbrechen")],
  ];
  return (
    <div className="absolute inset-x-0 flex items-center justify-center gap-5 text-caption text-label-2" style={style}>
      {keys.map(([key, does]) => (
        <span key={key} className="flex items-center gap-1.5 whitespace-nowrap">
          <kbd className="rounded-[5px] bg-fill-2 px-1.5 py-0.5 font-sans text-label">{key}</kbd>
          {does}
        </span>
      ))}
    </div>
  );
}

const CHOSEN = "bg-fill-3 ring-2 ring-label";

/** A window's button: its app's icon and its title over the picture. */
function Tile({ w, i, box, chosen, src, onPick }: { w: SwitchWindow; i: number; box: SwitchBox; chosen: boolean; src: string | null | undefined; onPick: (i: number) => void }) {
  const name = w.title || w.name;
  return (
    <>
      <button tabIndex={-1} aria-label={name} aria-current={chosen || undefined} onClick={() => onPick(i)} className={`absolute rounded-[14px] text-start ${chosen ? CHOSEN : "hover:bg-fill-1"}`} style={place(box)}>
        <span className="absolute inset-x-2.5 top-2.5 flex h-[30px] items-center gap-2" style={{ paddingInlineEnd: chosen ? 28 : 0 }}>
          <AppIcon src={src} size={26} />
          <span dir="auto" className="min-w-0 flex-1 truncate text-footnote">{name}</span>
        </span>
      </button>
      {chosen && <CloseButton i={i} name={name} style={{ left: box.x + box.w - 34, top: box.y + 13 }} />}
    </>
  );
}

/** Every window at once, each a tile as wide as the window's shape asks. */
function GridLook({ windows, at, room, zoom, icon, surface, onPick }: LookProps) {
  const layout = gridLayout(windows, at, room), box = middle(room, layout);
  const ref = useRef<HTMLDivElement>(null);
  useGlass(box, zoom, 32, ref);
  const drawn = [...layout.shown];
  const none = usePictures(drawn.map((i) => slotAt(windows[i].id, gridPicture(layout.tiles[i], layout.picture), box, zoom)));
  return (
    <Scaled zoom={zoom} surface={surface} box={box}>
      <Glass box={{ ...box, x: 0, y: 0 }} radius={32} surface={surface} innerRef={ref}>
        {drawn.map((i) => (
          <Tile key={windows[i].id} w={windows[i]} i={i} box={layout.tiles[i]} chosen={i === at} src={icon(windows[i])} onPick={onPick} />
        ))}
        {drawn.map((i) => (
          <Picture key={windows[i].id} w={windows[i]} box={gridPicture(layout.tiles[i], layout.picture)} src={icon(windows[i])} bare={none.has(windows[i].id)} />
        ))}
        <Hints style={{ bottom: GRID.pad - 10, height: GRID.hints - 12 }} />
      </Glass>
    </Scaled>
  );
}

/** One icon per app, and under them the chosen app's windows. */
function IconsLook({ windows, at, room, zoom, icon, surface, onPick }: LookProps) {
  const l = iconsLayout(windows, at, room), box = middle(room, l), apps = appsOf(windows);
  const top = useRef<HTMLDivElement>(null), below = useRef<HTMLDivElement>(null);
  useGlass(box, zoom, 32, top, below);
  const from = { x: box.x + l.windows.x, y: box.y + l.windows.y };
  const none = usePictures(l.tiles.map((s) => slotAt(windows[s.i].id, s.picture, from, zoom)));
  return (
    <Scaled zoom={zoom} surface={surface} box={box}>
      <Glass box={l.icons} radius={32} surface={surface} innerRef={top}>
        {apps.slice(...l.range).map((own, n) => {
          const w = windows[own[0]], chosen = own.includes(at);
          return (
            <button
              key={w.key}
              tabIndex={-1}
              aria-label={w.name}
              aria-current={chosen || undefined}
              onClick={() => onPick(chosen ? at : own[0])}
              className={`absolute flex flex-col items-center rounded-[20px] ${chosen ? "bg-fill-3" : "hover:bg-fill-1"}`}
              style={{ left: ICONS.pad + n * l.cell, top: ICONS.pad - 8, width: l.cell, height: l.icons.h - 2 * ICONS.pad + 16, paddingTop: 8 }}
            >
              <span className="relative">
                <AppIcon src={icon(w)} size={l.icon} />
                {own.length > 1 && <span className="absolute -end-2 -top-1 min-w-6 rounded-full bg-label px-1.5 py-0.5 text-center text-caption font-semibold tabular-nums text-notch">{own.length}</span>}
              </span>
              <span dir="auto" className={`mt-1.5 w-full truncate px-2 text-center text-footnote ${chosen ? "text-label" : "text-label-2"}`}>{w.name}</span>
            </button>
          );
        })}
      </Glass>
      <Glass box={l.windows} radius={26} surface={surface} innerRef={below}>
        {l.tiles.map(({ i, box: tile }) => (
          <Tile key={windows[i].id} w={windows[i]} i={i} box={tile} chosen={i === at} src={icon(windows[i])} onPick={onPick} />
        ))}
        {l.tiles.map(({ i, picture }) => (
          <Picture key={windows[i].id} w={windows[i]} box={picture} src={icon(windows[i])} bare={none.has(windows[i].id)} />
        ))}
      </Glass>
    </Scaled>
  );
}

/** Where the carousel stands: turning towards `at` the shorter way round, and at once with reduced motion or another set of windows. */
function useTurn(at: number, windows: SwitchWindow[]): number {
  const still = useReducedMotion() === true;
  const [pos, setPos] = useState(at);
  const now = useRef({ pos: at, goal: at, n: windows.length });
  useLayoutEffect(() => {
    const s = now.current;
    const move = (v: number) => {
      s.pos = v;
      setPos(v);
    };
    if (still || s.n !== windows.length) {
      Object.assign(s, { goal: at, n: windows.length });
      return move(at);
    }
    s.goal += around(at - s.goal, s.n);
    if (s.goal === s.pos) return;
    const c = animate(s.pos, s.goal, { duration: 0.22, ease: [0.23, 1, 0.32, 1], onUpdate: move });
    return () => c.stop();
  }, [at, windows.length, still]);
  return pos;
}

/** The chosen window large in the middle of the whole screen, its neighbours smaller at its sides. */
function CarouselLook({ windows, at, room, zoom, icon, surface, onPick }: LookProps) {
  const pos = useTurn(at, windows);
  const ref = useRef<HTMLDivElement>(null);
  const screen = { x: 0, y: 0, ...room };
  useGlass(screen, zoom, 0, ref, undefined, true);
  const drawn = windows.flatMap((w, i) => {
    const box = carouselBox(around(i - pos, windows.length), windows.length, ratioOf(w), room);
    return box ? [{ w, i, box }] : [];
  });
  const none = usePictures(drawn.map(({ w, box }) => ({ ...slotAt(w.id, box, screen, zoom), alpha: box.alpha })));
  const chosen = windows[at], foot = carouselFoot(room) + 28;
  const cell = 60, [from, to] = windowed(windows.length, at, Math.floor((room.w * 0.8) / cell));
  return (
    <Scaled zoom={zoom} surface={surface} box={screen}>
      <Glass box={screen} radius={0} surface={surface} innerRef={ref}>
        <div className="absolute inset-0" onPointerDown={() => endSwitch()} />
        {drawn.map(({ w, i, box }) => (
          <button key={w.id} tabIndex={-1} aria-label={w.title || w.name} aria-current={i === at || undefined} onClick={() => onPick(i)} className="absolute" style={place(box)}>
            <Picture w={w} box={{ ...box, x: 0, y: 0 }} src={icon(w)} bare={none.has(w.id)} style={{ opacity: box.alpha }} />
          </button>
        ))}
        <div className="pointer-events-none absolute inset-x-0 flex items-center justify-center gap-4 px-16" style={{ top: foot }}>
          <AppIcon src={icon(chosen)} size={48} />
          <div className="min-w-0 max-w-[720px]">
            <p dir="auto" className="truncate text-[24px] font-semibold leading-tight">{chosen.title || chosen.name}</p>
            <p dir="auto" className="truncate text-body text-label-2">{chosen.name}</p>
          </div>
          <span className="pointer-events-auto relative size-6 shrink-0">
            <CloseButton i={at} name={chosen.title || chosen.name} />
          </span>
        </div>
        <div className="absolute flex justify-center" style={{ top: foot + 84, left: (room.w - (to - from) * cell) / 2 }}>
          {windows.slice(from, to).map((w, n) => (
            <button
              key={w.id}
              tabIndex={-1}
              aria-label={w.title || w.name}
              onClick={() => onPick(from + n)}
              className={`flex items-center justify-center rounded-[14px] ${from + n === at ? "bg-fill-3" : "opacity-60 hover:opacity-100"}`}
              style={{ width: cell, height: cell }}
            >
              <AppIcon src={icon(w)} size={44} />
            </button>
          ))}
        </div>
        <Hints style={{ top: foot + 84 + cell + 20 }} />
      </Glass>
    </Scaled>
  );
}

const LOOKS: Record<SwitchLook, (p: LookProps) => ReactNode> = { grid: GridLook, icons: IconsLook, carousel: CarouselLook };
