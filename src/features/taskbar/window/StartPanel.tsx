import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type KeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject } from "react";
import { AnimatePresence, motion } from "motion/react";
import { content } from "../../../design/motion";
import { ArrowsInSimple, ArrowsOutSimple, Calculator, CaretLeft, CaretRight, Check, Clock, File, Folder, FolderOpen, GearSix, Globe, MagnifyingGlass, SlidersHorizontal, Sparkle, User, type Icon } from "../../../ui/iconset";
import { locale, t } from "../../../i18n";
import { fileSearch, launcher, systemControls, taskbar, type FoundFile } from "../../../platform/services";
import { settings } from "../../../settings/store";
import { allZones } from "../../clocks/zones";
import { AppIcon } from "../../launcher/AppIcon";
import { toggleFavorite, type Favorite, type LauncherApp } from "../../launcher/apps";
import { launcherApps, launcherIcons, launcherLargeIcons, useIcons } from "../../launcher/store";
import { barEngine } from "../../overview/search";
import { FOLDER_NAME_MAX, dropOnBar, gridKey, keyOf, moveInFolder, nextName, placesOf, renameFolder, takeOut, ungroup, type Folder as AppFolder, type Pins } from "../folderModel";
import { insertPinned, type JumpList } from "../model";
import { closePanel, openPanel, panel, startDrag, startHasRecent } from "../panel";
import { answerHit } from "../search/answers";
import { fileHits, latestSearch } from "../search/files";
import { keepSelected, settingsSearchHit, webOrPathHit, type Hit, type HitIcon } from "../search/model";
import { runAction } from "../search/run";
import { CATEGORY_LABEL, START_CATEGORIES, byCategory, categoryOf, type StartCategory } from "../start/categories";
import { CENTER_PAD, FULL_TOP, START_GAP, START_PAD, changeLook, drawnLook, fitCols, fullGrid, startCell, startListCols, wantsLarge, type StartLayout, type StartLook } from "../start/look";
import { byLetter, findApps, indexApps, lastStarted, mostUsed, startLists } from "../start/model";
import { editPins, freshApps, startApp, startPins, startUses, useInstalled } from "../start/store";
import { barWindows, openBarSettings, setTaskbar } from "../store";
import { folderLabel } from "./FolderPanel";
import { zoomFolder } from "./folderZoom";
import { pressDragged } from "./press";
import { StartDragLayer, pressPin } from "./StartDrag";
import { StartIcon } from "./StartIcon";
import { PowerConfirm, PowerControl, type StartPower } from "./StartPower";

const GLYPHS: Record<Extract<HitIcon, { glyph: string }>["glyph"], Icon> = { calc: Calculator, clock: Clock, setting: SlidersHorizontal, sparkle: Sparkle, web: Globe, gear: GearSix, path: FolderOpen };
const FILES = 4;
/** The icons All apps asks for at once: the rows in sight come first, the shell draws each. */
const ICON_BATCH = 24;
const MENU_W = 220;
const MENU_ROW = 32;

type Entry = Pick<Favorite, "id" | "name">;
/** What a right click is on: an app, or a folder of the menu. */
type MenuFor = { app: Entry } | { folder: AppFolder };
type Fresh = { admin?: boolean; fresh?: boolean };

/**
 * Crest's Start menu, over the bar's Start button: the field, the pinned apps, what was opened last, and the PC's power. The field has the
 * keyboard from the start and any letter typed goes to it, so a program is a few letters and Enter: the apps are matched at each key from
 * a list read ahead (start/store.ts), and nothing slower (files, the web) ever takes the first row from them. Ctrl+Shift+Enter starts
 * the app as administrator, Shift+Enter or a middle click a new copy. A start closes the menu at once; one that fails is told to
 * `onFail`. The arrows go through whatever shows. `layout` is the menu, the centred panel or the whole screen (start/look.ts), in
 * `room` px.
 */
export default function StartPanel({ layout, room, onFail }: { layout: StartLayout; room: { w: number; h: number }; onFail: (text: string) => void }) {
  const s = settings.use();
  const { apps, failed } = launcherApps.use();
  const uses = startUses.use();
  const [query, setQuery] = useState("");
  const [all, setAll] = useState(false);
  const [folderId, showFolder] = useState<string | null>(null);
  const [sel, setSel] = useState(-1);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [files, setFiles] = useState<{ q: string; found: FoundFile[] }>({ q: "", found: [] });
  const [menu, setMenu] = useState<(MenuFor & { x: number; y: number }) | null>(null);
  const [power, setPower] = useState<StartPower>(null);
  const root = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);

  useEffect(() => {
    freshApps();
    field.current?.focus({ preventScroll: true });
  }, []);

  const pins: Pins = { pinned: startPins(apps), folders: s.taskbar.startFolders };
  const folder = pins.folders.find((f) => f.id === folderId);
  /** Opens a folder, or closes the open one, out of its icon and back into it. */
  const setFolder = (id: string | null) => {
    const on = id ? pins.folders.find((f) => f.id === id) : folder;
    if (on && id !== folderId) zoomFolder(root.current, keyOf(on), id !== null, () => showFolder(id));
    else showFolder(id);
  };
  const index = useMemo(() => indexApps(apps ?? []), [apps]);
  const zones = useMemo(() => allZones(), []);
  const searchFiles = useMemo(() => latestSearch((q) => fileSearch.find(q, FILES), (q, found) => setFiles({ q, found })), []);
  useEffect(() => {
    searchFiles(query);
  }, [query, searchFiles]);

  const text = query.trim();
  const hits = useMemo<Hit[]>(() => {
    if (!text) return [];
    const running = (id: string) => barWindows.get().groups.some((g) => g.windows.length > 0 && g.pins.some((p) => p.id === id));
    const found = findApps(index, text, uses, Date.now()).map(
      (a): Hit => ({ key: `app:${a.id}`, kind: "app", title: a.name, subtitle: t(running(a.id) ? "Wechseln zu" : "Öffnen"), icon: { app: a.id }, action: { do: "app", id: a.id } }),
    );
    return [
      ...found,
      answerHit(query, { now: new Date(), locale: locale(), h12: s.units.clock === "12", zones }),
      ...(files.q === query ? fileHits(files.found, query).slice(0, FILES) : []),
      settingsSearchHit(text, t),
      webOrPathHit(query, t),
    ].filter((h): h is Hit => h !== null);
  }, [text, query, index, uses, files, zones, s.units.clock]);

  // As in the search box: the best row, unless one was picked and is still there. The row in the state can be a key behind, so what Enter
  // runs is worked out from the rows on screen.
  const chosen = useRef<string | null>(null);
  const keys = hits.map((h) => h.key).join("\n");
  useEffect(() => setSel(keepSelected(chosen.current, hits)), [keys]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    root.current?.querySelector(`[data-row="${sel}"]`)?.scrollIntoView({ block: "nearest" });
  }, [sel]);
  const pick = (i: number) => {
    chosen.current = hits[i]?.key ?? null;
    setSel(i);
  };

  const type = (v: string) => {
    chosen.current = null;
    setQuery(v);
    setDone(null);
    setError(null);
  };

  const start = (app: Entry, how: Fresh = {}) => {
    closePanel();
    startApp(app.id, how).catch((code) => {
      if (code !== "cancelled") onFail(t(code === "not-found" ? "{name} ist nicht mehr installiert" : "{name} startet nicht", { name: app.name }));
    });
  };
  const run = async (hit: Hit | undefined, e: { ctrlKey: boolean; shiftKey: boolean }) => {
    if (!hit) return;
    if (hit.action.do === "app") return start({ id: hit.action.id, name: hit.title }, { admin: e.ctrlKey && e.shiftKey, fresh: e.shiftKey });
    const out = await runAction(e.ctrlKey && hit.alt ? hit.alt : hit.action, barEngine(s.productivity.search));
    if (out.close) return closePanel();
    setDone(out.done ?? null);
    setError(out.error ?? null);
  };

  const leavePower = () => {
    setPower(null);
    field.current?.focus({ preventScroll: true });
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    const inField = target === field.current;
    if (e.key === "Escape") {
      // Taken by the drag it ended (press.ts).
      if (e.defaultPrevented) return;
      // One step back at a time; from the menu's first page the panel's own Esc closes it.
      if (power) {
        e.preventDefault();
        return leavePower();
      }
      if (!menu && !query && !all && !folder) return;
      e.preventDefault();
      if (menu) setMenu(null);
      else if (query) type("");
      else if (all) setAll(false);
      else setFolder(null);
      return field.current?.focus({ preventScroll: true });
    }
    // A folder's name being typed keeps its keys.
    if (menu || power || (target instanceof HTMLInputElement && !inField)) return;
    if (inField && text) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        if (hits.length) pick(Math.min(hits.length - 1, Math.max(0, sel + (e.key === "ArrowDown" ? 1 : -1))));
      } else if (e.key === "Enter" && !e.nativeEvent.isComposing) {
        e.preventDefault();
        void run(hits[keepSelected(chosen.current, hits)], e);
      }
      return;
    }
    const grids = [...(root.current?.querySelectorAll<HTMLElement>("[data-grid]") ?? [])];
    const cellsOf = (grid: HTMLElement | undefined) => [...(grid?.querySelectorAll<HTMLElement>("[data-cell]") ?? [])];
    const focus = (el: HTMLElement | null | undefined) => {
      if (!el) return;
      e.preventDefault();
      el.focus({ preventScroll: true });
      el.scrollIntoView({ block: "nearest" });
    };
    if (inField) {
      if (e.key === "ArrowDown") focus(cellsOf(grids[0])[0]);
      return;
    }
    const at = grids.findIndex((g) => g.contains(target));
    const cells = cellsOf(grids[at]);
    const cell = cells.indexOf(target);
    const to = cell < 0 ? undefined : gridKey(e.key, cell, cells.length, Number(grids[at].dataset.grid), document.documentElement.dir === "rtl");
    if (to !== undefined) {
      if (to === cell && e.key === "ArrowUp") return focus(cellsOf(grids[at - 1]).at(-1) ?? field.current);
      if (to === cell && e.key === "ArrowDown") return focus(cellsOf(grids[at + 1])[0]);
      return focus(cells[to]);
    }
    // A letter typed anywhere goes on in the field: focused on the way down, the field gets the letter itself.
    if (e.key.length === 1 && e.key !== " " && !e.ctrlKey && !e.altKey && !e.metaKey) field.current?.focus({ preventScroll: true });
  };

  const openMenu = (on: Entry | AppFolder, e: ReactMouseEvent<HTMLElement>) => {
    e.preventDefault();
    const el = root.current;
    if (!el) return;
    const box = el.getBoundingClientRect();
    // The panel is drawn at Crest's scale: the pointer's place goes back to the panel's own px. Shift+F10 has no pointer: the cell's.
    const scale = box.width / el.offsetWidth || 1;
    const from = e.clientX || e.clientY ? { x: e.clientX, y: e.clientY } : e.currentTarget.getBoundingClientRect();
    setMenu({ ...("apps" in on ? { folder: on } : { app: on }), x: (from.x - box.x) / scale, y: (from.y - box.y) / scale });
  };

  const beside = useRef(false);
  /** The field, in the clothes of each layout: `box` its height, corners and fill, `letters` the size of what is typed. */
  const search = (box: string, letters: string, hint: string) => (
    <label className={`flex shrink-0 cursor-text items-center gap-2.5 ${box}`}>
      <MagnifyingGlass size={layout === "center" ? 20 : 16} weight="bold" className="shrink-0 text-label-2" />
      <input
        ref={field}
        type="text"
        value={query}
        spellCheck={false}
        autoComplete="off"
        onChange={(e) => type(e.target.value)}
        placeholder={hint}
        aria-label={t("Suchen")}
        role="combobox"
        aria-expanded={!!text}
        aria-controls="start-results"
        aria-autocomplete="list"
        aria-activedescendant={text && sel >= 0 ? `start-row-${sel}` : undefined}
        className={`min-w-0 flex-1 bg-transparent text-label outline-none placeholder:text-label-2 ${letters}`}
      />
    </label>
  );
  const results = <Results hits={hits} sel={sel} loading={!apps && !failed} onPick={(i, e) => void run(hits[i], e)} onHover={pick} onMenu={openMenu} />;
  const said = (done || error) && (
    <p role="status" className={`flex min-w-0 items-center gap-1.5 text-caption ${error ? "text-red" : "text-label-2"}`}>
      {done && <Check size={12} weight="bold" className="shrink-0" />}
      <span className="truncate">{error ?? done}</span>
    </p>
  );
  const over = (
    <>
      <StartDragLayer root={root} icon={(id) => <DraggedIcon id={id} pins={pins} />} />
      {menu && <AppMenu {...menu} box={root.current} pins={pins} onStart={start} onFail={onFail} onClose={() => (setMenu(null), field.current?.focus({ preventScroll: true }))} />}
      {power && power !== "list" && (
        <PowerConfirm
          action={power}
          onCancel={leavePower}
          onRun={() => {
            closePanel();
            systemControls.power(power).catch(() => onFail(t("Das hat nicht geklappt")));
          }}
        />
      )}
    </>
  );
  const large = { pins, apps, folder, onFolder: setFolder, onStart: start, onMenu: openMenu, room };
  const isBeside = (el: EventTarget) => !(el as Element).closest("button, label, input, [role=menu], [data-start-keep]");
  const closeMenuOutside = (e: ReactPointerEvent) => {
    const on = e.target as Element;
    if (menu && !on.closest("[role=menu]")) setMenu(null);
    if (power === "list" && !on.closest("[data-start-power]")) setPower(null);
  };

  if (layout === "center")
    return (
      <div ref={root} className="relative flex h-full flex-col" onKeyDown={onKey} onPointerDown={closeMenuOutside}>
        <div className="mx-7 flex shrink-0 items-center gap-1 border-b border-separator py-3">
          {search("h-11 flex-1", "text-title font-normal", t("Apps"))}
          {said}
          <LargeActions to="full" power={power} onPower={setPower} />
        </div>
        {text ? <div className="flex min-h-0 flex-1 flex-col px-5 pb-4">{results}</div> : <CenterApps {...large} />}
        {over}
      </div>
    );
  if (layout === "full")
    return (
      <div
        ref={root}
        className="relative h-full"
        onKeyDown={onKey}
        onPointerDown={(e) => {
          beside.current = !menu && !power && e.button === 0 && isBeside(e.target);
          closeMenuOutside(e);
        }}
        // As on a Mac: a click beside the apps closes it, one that was pressed there too, so no drag's end does.
        onClick={(e) => {
          if (!beside.current || !isBeside(e.target)) return;
          if (folder) return setFolder(null);
          closePanel();
          void taskbar.release();
        }}
      >
        <div className="pointer-events-none absolute inset-x-0 top-[62px] z-10 flex justify-center *:pointer-events-auto">{search("h-[46px] w-[360px] rounded-full bg-fill-2 px-4 ring-1 ring-separator", "text-body", t("Suchen"))}</div>
        <div className="absolute end-8 top-[62px] z-10 flex h-[46px] items-center gap-1">
          {said}
          <LargeActions to="center" power={power} onPower={setPower} />
        </div>
        {text ? (
          <div data-start-keep className="absolute top-[124px] bottom-6 left-1/2 flex w-[620px] max-w-[calc(100%-32px)] -translate-x-1/2 flex-col">
            {results}
          </div>
        ) : (
          <FullApps {...large} />
        )}
        {over}
      </div>
    );
  return (
    <div
      ref={root}
      className="relative flex h-full flex-col px-4 pt-4 pb-2.5"
      onKeyDown={onKey}
      onPointerDown={closeMenuOutside}
    >
      {search("h-10 rounded-full bg-fill-2 px-4 material:rounded-[12px]", "text-body", t("Apps, Dateien und das Web durchsuchen"))}

      {text ? (
        results
      ) : all ? (
        <AllApps apps={apps} failed={failed} cols={startListCols(room.w)} onBack={() => setAll(false)} onStart={start} onMenu={openMenu} />
      ) : (
        <Home pins={pins} folder={folder} onFolder={setFolder} onAll={() => setAll(true)} onStart={start} onMenu={openMenu} room={room} />
      )}

      <footer className="mt-2 flex shrink-0 items-center gap-2 border-t border-separator pt-2">
        <Account />
        <p role="status" className={`flex min-w-0 flex-1 items-center justify-end gap-1.5 text-caption ${error ? "text-red" : "text-label-2"}`}>
          {done && <Check size={12} weight="bold" className="shrink-0" />}
          <span className="truncate">{error ?? done}</span>
        </p>
        <div className="flex shrink-0 gap-1">
          <SettingsButton label={t("Startmenü anpassen")} page="taskbar-start" icon={SlidersHorizontal} />
          <SettingsButton label={t("Crest-Einstellungen …")} page="taskbar-items" icon={GearSix} />
          <PowerControl up power={power} onPower={setPower} />
        </div>
      </footer>
      {over}
    </div>
  );
}

/** What is dragged, as its cell draws it. */
function DraggedIcon({ id, pins }: { id: string; pins: Pins }) {
  const look = drawnLook(settings.use().taskbar.startLook);
  const icons = { ...launcherIcons.use(), ...launcherLargeIcons.use() };
  const folder = pins.folders.find((f) => keyOf(f) === id);
  return <StartIcon src={icons[id]} minis={folder?.apps.map((a) => icons[a])} look={look} size={look.iconSize} />;
}

/** The click a drag's release makes, which does nothing; Enter and Space have no press before them. */
const afterDrag = (e: ReactMouseEvent) => e.detail > 0 && pressDragged();

const HEAD = "flex h-7 shrink-0 items-center justify-between";

const CELL = "pressable flex min-w-0 flex-col items-center justify-center gap-1.5 rounded-[14px] px-1 outline-none hover:bg-fill-2 focus-visible:bg-fill-3";

/** The pinned apps and their folders, or the apps of the open `folder` in their place, and under them the apps installed last and what was opened last. */
function Home({
  pins,
  folder,
  onFolder,
  onAll,
  onStart,
  onMenu,
  room,
}: {
  room: { w: number; h: number };
  pins: Pins;
  folder: AppFolder | undefined;
  onFolder: (id: string | null) => void;
  onAll: () => void;
  onStart: (a: Entry, how?: Fresh) => void;
  onMenu: (on: Entry | AppFolder, e: ReactMouseEvent<HTMLElement>) => void;
}) {
  const { taskbar: bar } = settings.use();
  const look = bar.startLook, cols = fitCols(look, room.w - START_PAD), listCols = startListCols(room.w);
  const back = useRef<HTMLButtonElement>(null);
  // The cell that had the keyboard is gone with the grid it was in.
  useEffect(() => {
    if (folder && document.activeElement === document.body) back.current?.focus({ preventScroll: true });
  }, [folder?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <div className={`${HEAD} mt-3`}>
        {folder ? (
          <FolderHead key={folder.id} folder={folder} back={back} onBack={() => onFolder(null)} />
        ) : (
          <h2 className="px-1 text-footnote font-semibold text-label">{t("Angeheftete Apps")}</h2>
        )}
        <button type="button" onClick={onAll} className="pressable flex h-7 items-center gap-1 rounded-full bg-fill-2 ps-3 pe-2 text-footnote text-label hover:bg-fill-3">
          {t("Alle Apps")}
          <CaretRight size={11} weight="bold" className="rtl:-scale-x-100" />
        </button>
      </div>
      <div key={folder?.id} data-folder-view data-grid={cols} className="mt-1 grid min-h-0 flex-1 content-start overflow-y-auto [scrollbar-color:var(--color-fill-3)_transparent] [scrollbar-width:thin]" style={{ gap: START_GAP, gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
        <PinCells pins={pins} folder={folder} onFolder={onFolder} onStart={onStart} onMenu={onMenu} />
      </div>
      <Installed cols={listCols} onStart={onStart} onMenu={onMenu} />
      {startLists(bar).recent && <Recent cols={listCols} onStart={onStart} onMenu={onMenu} />}
    </>
  );
}

/** The open folder's name with the way back; an app dropped on it leaves the folder. */
function FolderHead({ folder, back, onBack }: { folder: AppFolder; back?: RefObject<HTMLButtonElement | null>; onBack: () => void }) {
  return (
    <div data-start-out className="flex min-w-0 items-center gap-1">
      <button
        ref={back}
        type="button"
        aria-label={t("Angeheftete Apps")}
        title={t("Angeheftete Apps")}
        onClick={onBack}
        className="pressable flex size-7 shrink-0 items-center justify-center rounded-full text-label outline-none hover:bg-fill-2 focus-visible:bg-fill-3"
      >
        <CaretLeft size={11} weight="bold" className="rtl:-scale-x-100" />
      </button>
      <FolderName folder={folder} />
    </div>
  );
}

/** The pinned apps and folders, or the open folder's apps, as cells of a [data-grid]; `places` for some of them only (a page), `height` in place of the look's. */
function PinCells({ pins, folder, places, height, onFolder, onStart, onMenu }: { pins: Pins; folder: AppFolder | undefined; places?: ReturnType<typeof placesOf>; height?: number; onFolder: (id: string | null) => void; onStart: (a: Entry, how?: Fresh) => void; onMenu: (on: Entry | AppFolder, e: ReactMouseEvent<HTMLElement>) => void }) {
  const look = drawnLook(settings.use().taskbar.startLook);
  // Only what is dragged: the pointer's moves would draw the whole grid again.
  const dragged = useSyncExternalStore(startDrag.subscribe, () => startDrag.get()?.id ?? null);
  const icons = useLookIcons(pins.pinned.map((p) => p.id), look);
  const byId = new Map(pins.pinned.map((p) => [p.id, p]));
  const cell = (key: string) => ({ height: height ?? startCell(look).h, opacity: key === dragged ? 0.2 : 1 });
  return (folder ? folder.apps : (places ?? placesOf(pins))).map((place) => {
    if (typeof place !== "string") {
      const name = place.name || t("Ordner");
      return (
        <button key={keyOf(place)} type="button" data-cell={keyOf(place)} title={name} aria-label={`${name}, ${t(place.apps.length === 1 ? "Ordner, 1 App" : "Ordner, {n} Apps", { n: place.apps.length })}`} onPointerDown={(e) => pressPin(e, keyOf(place), undefined)} onClick={(e) => !afterDrag(e) && onFolder(place.id)} onContextMenu={(e) => onMenu(place, e)} className={CELL} style={cell(keyOf(place))}>
          <StartIcon minis={place.apps.map((a) => icons[a])} look={look} size={look.iconSize} />
          {look.names && <CellName>{name}</CellName>}
        </button>
      );
    }
    const p = byId.get(place);
    return !p ? null : <AppCell key={p.id} app={p} icon={icons[p.id]} look={look} style={cell(p.id)} onPress={(e) => pressPin(e, p.id, folder)} onStart={onStart} onMenu={onMenu} />;
  });
}

const CellName = ({ children }: { children: ReactNode }) => <span className="w-full truncate text-center text-footnote text-label">{children}</span>;

/** An app as a cell of a [data-grid]; without `onPress` it is loose: no pin, so nothing drags it and the pins do not make way over it (StartDrag.tsx). */
function AppCell({ app, icon, look, style, onPress, onStart, onMenu }: { app: Entry; icon: string | null | undefined; look: StartLook; style: CSSProperties; onPress?: (e: ReactPointerEvent<HTMLElement>) => void } & ListProps) {
  return (
    <button
      type="button"
      data-cell={app.id}
      data-loose={onPress ? undefined : ""}
      title={app.name}
      aria-label={app.name}
      onClick={(e) => !(onPress && afterDrag(e)) && onStart(app, { fresh: e.shiftKey })}
      onAuxClick={(e) => e.button === 1 && onStart(app, { fresh: true })}
      // The middle button would start WebView2's autoscroll circle.
      onPointerDown={(e) => (e.button === 1 ? e.preventDefault() : onPress?.(e))}
      onContextMenu={(e) => onMenu(app, e)}
      className={CELL}
      style={style}
    >
      <StartIcon src={icon} look={look} size={look.iconSize} />
      {look.names && <CellName>{app.name}</CellName>}
    </button>
  );
}

/** The icons at the size the look draws them: past the usual one the large ones, and the usual one while a large one is on its way. */
function useLookIcons(ids: string[], look?: StartLook) {
  const scale = settings.use().behavior.scale;
  const large = !!look && wantsLarge(look, (devicePixelRatio * scale) / 100);
  const usual = useIcons(ids), big = useIcons(large ? ids : [], true);
  return useMemo(() => (large ? { ...usual, ...Object.fromEntries(Object.entries(big).filter(([, src]) => src)) } : usual), [large, usual, big]);
}

/** The icons of a long list, a batch at a time from the top. */
function useIconsInTurn(ids: string[], look?: StartLook) {
  const got = launcherIcons.use();
  const missing = ids.findIndex((id) => !(id in got));
  return useLookIcons(ids.slice(0, (missing < 0 ? ids.length : missing) + ICON_BATCH), look);
}

type LargeProps = { room: { w: number; h: number };  pins: Pins; apps: LauncherApp[] | null; folder: AppFolder | undefined; onFolder: (id: string | null) => void; onStart: (a: Entry, how?: Fresh) => void; onMenu: (on: Entry | AppFolder, e: ReactMouseEvent<HTMLElement>) => void };

/** Said where the pins would be; a t() key. */
const NO_PINS = "Noch nichts angeheftet: Suche eine App und hefte sie mit einem Rechtsklick an";

const SCROLLS = "overflow-y-auto [scrollbar-color:var(--color-fill-3)_transparent] [scrollbar-width:thin]";

/**
 * The centred panel under its field: the chips, then the pins with their folders, or the pinned apps of one category (start/categories.ts),
 * those in folders too. With every app on (`startAllApps`), every app by name under the ones used most and installed last, the pins, or one
 * category of them all.
 */
function CenterApps({ pins, apps, folder, onFolder, onStart, onMenu, room }: LargeProps) {
  const { taskbar: bar } = settings.use();
  const drawn = drawnLook(bar.startLook), lists = startLists(bar);
  const look = { ...drawn, cols: fitCols(drawn, room.w - 2 * CENTER_PAD) };
  const uses = startUses.use();
  const [chip, setChip] = useState<"all" | "pins" | StartCategory>("all");
  const every = bar.startAllApps;
  const groups = useMemo(() => byCategory<Entry>(every ? (apps ?? []) : pins.pinned, bar.startCategories), [every, apps, pins.pinned, bar.startCategories]);
  // A category whose last app went elsewhere has no chip any more.
  const at = groups.some((g) => g.id === chip) || (every && chip === "pins") ? chip : every ? "all" : "pins";
  const most = useMemo(() => (lists.recent ? mostUsed(apps ?? [], uses, pins.pinned, Date.now(), look.cols) : []), [lists.recent, apps, uses, pins.pinned, look.cols]);
  const fresh = useInstalled(look.cols);
  const shown = at === "all" ? (apps ?? []) : (groups.find((g) => g.id === at)?.apps ?? []);
  const icons = useIconsInTurn([...new Set([...most, ...fresh, ...shown].map((a) => a.id))], look);
  const height = startCell(look).h;
  const grid = { gap: START_GAP, gridTemplateColumns: `repeat(${look.cols}, minmax(0, 1fr))` };
  const cells = (list: readonly Entry[]) => list.map((a) => <AppCell key={a.id} app={a} icon={icons[a.id]} look={look} style={{ height }} onStart={onStart} onMenu={onMenu} />);
  const row = (label: string, list: readonly Entry[]) =>
    list.length > 0 && (
      <section aria-label={label} className="mb-3 border-b border-separator pb-3">
        <h3 className="flex h-7 items-center px-1 text-footnote font-semibold text-label-2">{label}</h3>
        <div data-grid={look.cols} className="grid" style={grid}>
          {cells(list)}
        </div>
      </section>
    );
  const chips = [...(every ? [["all", t("Alle")], ["pins", t("Angeheftete Apps")]] : [["pins", t("Alle")]]), ...groups.map((g) => [g.id, t(CATEGORY_LABEL[g.id])])] as [typeof chip, string][];
  return (
    <>
      <div role="group" aria-label={t("Kategorien")} className="flex shrink-0 gap-2 overflow-x-auto px-7 py-3 [scrollbar-width:none]">
        {chips.map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={id === at}
            onClick={(e) => {
              setChip(id);
              onFolder(null);
              e.currentTarget.scrollIntoView({ block: "nearest", inline: "nearest" });
            }}
            className={`pressable h-8 shrink-0 rounded-[10px] px-3 text-footnote font-medium outline-none focus-visible:ring-2 focus-visible:ring-accent ${id === at ? "bg-label text-notch" : "bg-fill-2 text-label hover:bg-fill-3"}`}
          >
            {label}
          </button>
        ))}
      </div>
      {at === "pins" ? (
        <>
          {folder && (
            <div className="mx-7 mb-1 flex h-7 shrink-0">
              <FolderHead folder={folder} onBack={() => onFolder(null)} />
            </div>
          )}
          {/* The grid itself scrolls: a drag near its edges does it (StartDrag.tsx). */}
          <div key={folder?.id} data-folder-view data-grid={look.cols} className={`grid min-h-0 flex-1 content-start px-7 pb-6 ${SCROLLS}`} style={grid}>
            <PinCells pins={pins} folder={folder} onFolder={onFolder} onStart={onStart} onMenu={onMenu} />
          </div>
          {pins.pinned.length === 0 && <div className="absolute inset-x-0 top-32 text-center"><Line>{t(apps ? NO_PINS : "Wird geladen …")}</Line></div>}
        </>
      ) : (
        <div key={at} className={`min-h-0 flex-1 px-7 pb-6 ${SCROLLS}`}>
          {every && !apps && <Line>{t("Wird geladen …")}</Line>}
          {at === "all" && row(t("Meistgenutzt"), most)}
          {at === "all" && row(t("Kürzlich installiert"), fresh)}
          <div data-grid={look.cols} className="grid" style={grid}>
            {cells(shown)}
          </div>
        </div>
      )}
    </>
  );
}

/** The whole screen: pages of the pins and their folders, then with every app on (`startAllApps`) all the others by name; a folder opens over them. */
function FullApps({ pins, apps, folder, onFolder, onStart, onMenu, room }: LargeProps) {
  const { startLook, startAllApps } = settings.use().taskbar;
  const look = drawnLook(startLook);
  const { cols, rows, cellW, cellH } = fullGrid(look, room);
  const folderCols = fitCols({ ...look, cols: Math.min(5, Math.max(3, folder?.apps.length ?? 0)) }, room.w * 0.8);
  const places = useMemo(() => placesOf(pins), [pins.pinned, pins.folders]); // eslint-disable-line react-hooks/exhaustive-deps
  const rest = useMemo(() => {
    if (!startAllApps) return [];
    const pinned = new Set(pins.pinned.map((p) => p.id));
    return (apps ?? []).filter((a) => !pinned.has(a.id));
  }, [startAllApps, apps, pins.pinned]);
  const per = cols * rows, count = Math.max(1, Math.ceil((places.length + rest.length) / per));
  const [asked, setPage] = useState(0);
  const page = Math.min(asked, count - 1), from = page * per;
  const here = places.slice(from, from + per), loose = rest.slice(Math.max(0, from - places.length), Math.max(0, from + per - places.length));
  // This page first, so its icons never wait for the others'.
  const icons = useIconsInTurn([...loose, ...rest].map((a) => a.id), look);
  const next = places[from + per];
  const grid = useRef<HTMLDivElement>(null);
  const turned = useRef(0);
  const to = useRef<"first" | "last" | null>(null);
  const turn = (by: number, focus: typeof to.current = null) => {
    const p = Math.min(count - 1, Math.max(0, page + by));
    if (p === page) return;
    to.current = focus;
    setPage(p);
  };
  useEffect(() => {
    if (!to.current) return;
    const cells = grid.current?.querySelectorAll<HTMLElement>("[data-cell]") ?? [];
    cells[to.current === "first" ? 0 : cells.length - 1]?.focus({ preventScroll: true });
    to.current = null;
  }, [page]);
  // Page Up and Page Down from anywhere, the field too, and the arrows past the page's ends. Before the panel's own keys.
  const keys = useRef<(e: globalThis.KeyboardEvent) => void>(() => {});
  keys.current = (e) => {
    if (folder || document.querySelector("[role=menu], [role=alertdialog]")) return;
    const by = e.key === "PageDown" ? 1 : e.key === "PageUp" ? -1 : 0;
    const cells = [...(grid.current?.querySelectorAll<HTMLElement>("[data-cell]") ?? [])], at = cells.indexOf(e.target as HTMLElement);
    const rtl = document.documentElement.dir === "rtl", on = rtl ? "ArrowLeft" : "ArrowRight", off = rtl ? "ArrowRight" : "ArrowLeft";
    if (by) turn(by, at < 0 ? null : "first");
    else if (e.key === on && at >= 0 && at === cells.length - 1 && page < count - 1) turn(1, "first");
    else if (e.key === off && at === 0 && page > 0) turn(-1, "last");
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => keys.current(e);
    addEventListener("keydown", onKey, true);
    return () => removeEventListener("keydown", onKey, true);
  }, []);
  return (
    <div
      className="absolute inset-0"
      // A page a turn of the wheel: a touchpad sends many small ones.
      onWheel={(e) => {
        const by = Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
        if (folder || Math.abs(by) < 8 || e.timeStamp - turned.current < 350) return;
        turned.current = e.timeStamp;
        turn(by > 0 ? 1 : -1);
      }}
    >
      {places.length + rest.length === 0 && <div className="absolute inset-x-0 text-center" style={{ top: FULL_TOP }}><Line>{t(apps ? NO_PINS : "Wird geladen …")}</Line></div>}
      {/* A turned page fades in; the first one comes with the whole. */}
      <AnimatePresence initial={false}>
      <motion.div
        key={page}
        ref={grid}
        data-grid={cols}
        data-next={next === undefined ? undefined : keyOf(next)}
        className="absolute left-1/2 grid content-start"
        style={{ top: FULL_TOP, width: cols * cellW, marginLeft: -(cols * cellW) / 2, gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1, transition: content.enter }}
      >
        <PinCells pins={pins} folder={undefined} places={here} height={cellH} onFolder={onFolder} onStart={onStart} onMenu={onMenu} />
        {loose.map((a) => (
          <AppCell key={a.id} app={a} icon={icons[a.id]} look={look} style={{ height: cellH }} onStart={onStart} onMenu={onMenu} />
        ))}
      </motion.div>
      </AnimatePresence>
      {count > 1 && (
        <div className="absolute inset-x-0 bottom-1 flex justify-center">
          {Array.from({ length: count }, (_, i) => (
            <button key={i} type="button" aria-label={t("Seite {n}", { n: i + 1 })} aria-current={i === page ? "page" : undefined} onClick={() => setPage(i)} className="flex h-10 w-7 items-center justify-center rounded-full outline-none focus-visible:bg-fill-2">
              <span className={`size-2 rounded-full bg-label ${i === page ? "" : "opacity-40"}`} />
            </button>
          ))}
        </div>
      )}
      {folder && (
        <div data-folder-view className="absolute inset-0 z-20 flex items-center justify-center bg-black/35">
          <section data-folder-box data-start-keep aria-label={folder.name || t("Ordner")} className="max-h-[70%] rounded-[30px] bg-elevated p-6 shadow-[0_16px_48px_rgb(0_0_0/0.45)] ring-1 ring-separator">
            <div className="mb-3 flex h-7">
              <FolderHead folder={folder} onBack={() => onFolder(null)} />
            </div>
            <div data-grid={folderCols} className={`grid max-h-[50vh] ${SCROLLS}`} style={{ gridTemplateColumns: `repeat(${folderCols}, ${startCell(look).w}px)` }}>
              <PinCells pins={pins} folder={folder} onFolder={onFolder} onStart={onStart} onMenu={onMenu} />
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

/** The buttons of the two large layouts: over to the other one, the settings, and the PC's power. */
function LargeActions({ to, power, onPower }: { to: Exclude<StartLayout, "menu">; power: StartPower; onPower: (p: StartPower) => void }) {
  const label = t(to === "full" ? "Im Vollbild zeigen" : "Als Fenster in der Mitte zeigen");
  const I = to === "full" ? ArrowsOutSimple : ArrowsInSimple;
  return (
    <div data-start-keep className="flex shrink-0 gap-1">
      <button type="button" aria-label={label} title={label} onClick={() => switchLayout(to)} className={ACTION}>
        <I size={15} weight="bold" />
      </button>
      <SettingsButton label={t("Startmenü anpassen")} page="taskbar-start" icon={SlidersHorizontal} />
      <SettingsButton label={t("Crest-Einstellungen …")} page="taskbar-items" icon={GearSix} />
      <PowerControl power={power} onPower={onPower} />
    </div>
  );
}

/** Closes the menu and opens it again in another layout, a moment later so each reports its zone in turn. */
function switchLayout(layout: StartLayout): void {
  const open = panel.get();
  closePanel();
  setTaskbar((cur) => ({ startLook: changeLook(cur.startLook, { layout }) }));
  if (open) window.setTimeout(() => panel.get() ?? openPanel(open.content, open.anchor), 80);
}

/** The open folder's name, changed where it stands: Enter or leaving it keeps what is typed, Esc goes back to the pins without it. */
function FolderName({ folder }: { folder: AppFolder }) {
  const name = folder.name || t("Ordner");
  const [text, setText] = useState(name);
  const keep = () => {
    const typed = text.trim();
    if (typed === name) return;
    editPins((p) => ({ ...p, folders: renameFolder(p.folders, folder.id, typed || nextName(p.folders.filter((f) => f.id !== folder.id), folderLabel)) }));
    if (!typed) setText(name);
  };
  return (
    <input
      type="text"
      value={text}
      maxLength={FOLDER_NAME_MAX}
      spellCheck={false}
      autoComplete="off"
      aria-label={t("Ordnername")}
      title={t("Umbenennen")}
      onChange={(e) => setText(e.target.value)}
      onBlur={keep}
      onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && e.currentTarget.blur()}
      className="h-7 w-52 min-w-0 truncate rounded-[8px] bg-transparent px-2 text-footnote font-semibold text-label outline-none hover:bg-fill-2 focus:bg-fill-2"
    />
  );
}

type ListProps = { onStart: (a: Entry, how?: Fresh) => void; onMenu: (a: Entry, e: ReactMouseEvent<HTMLElement>) => void };

/** The apps installed in the last weeks, newest first; nothing without any. */
function Installed({ cols, onStart, onMenu }: ListProps & { cols: number }) {
  const apps = useInstalled(2 * cols);
  const icons = useIcons(apps.map((a) => a.id));
  if (!apps.length) return null;
  return (
    <List title={t("Kürzlich installiert")} cols={cols}>
      {apps.map((a) => (
        <RecentCell key={a.id} name={a.name} icon={icons[a.id]} onClick={() => onStart(a)} onMenu={(e) => onMenu(a, e)} />
      ))}
    </List>
  );
}

/** A list under the pins, two rows tall. */
function List({ title, cols, children }: { title: string; cols: number; children: ReactNode }) {
  return (
    <>
      <div className={`${HEAD} mt-2`}>
        <h2 className="px-1 text-footnote font-semibold text-label">{title}</h2>
      </div>
      <div data-grid={cols} className="mt-1 grid h-[92px] shrink-0 content-start gap-1" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
        {children}
      </div>
    </>
  );
}

/** The files Windows recorded as opened last; where it keeps no such list, the apps started last from here. Nothing at all without either. */
function Recent({ cols, onStart, onMenu }: ListProps & { cols: number }) {
  const [list, setList] = useState<JumpList | "none" | null>(null);
  const { apps } = launcherApps.use();
  const uses = startUses.use();
  useEffect(() => {
    let live = true;
    taskbar.recent().then(
      (l) => live && setList(l),
      () => live && setList("none"),
    );
    return () => {
      live = false;
    };
  }, []);
  const files = list && list !== "none" ? list.groups.flatMap((g) => g.items).filter((i) => !i.separator).slice(0, 2 * cols) : [];
  const last = list !== null && !files.length ? lastStarted(apps ?? [], uses, 2 * cols) : [];
  const icons = useIcons(last.map((a) => a.id));
  const count = files.length + last.length;
  // The panel keeps the size it had until both are read, so it changes once at most.
  useEffect(() => {
    if (list !== null && apps !== null) startHasRecent.set(count > 0);
  }, [list, apps, count]);
  if (!count) return null;
  const token = list && list !== "none" ? list.token : 0;
  return (
    <List title={t("Zuletzt geöffnet")} cols={cols}>
        {files.map((f) => (
          <RecentCell
            key={f.id}
            name={f.title}
            icon={f.icon}
            onClick={() => {
              closePanel();
              // A file deleted since opens nothing; Windows says nothing either.
              void taskbar.jumpOpen(token, f.id).catch(() => {});
            }}
          />
        ))}
        {last.map((a) => (
          <RecentCell key={a.id} name={a.name} icon={icons[a.id]} onClick={() => onStart(a)} onMenu={(e) => onMenu(a, e)} />
        ))}
    </List>
  );
}

function RecentCell({ name, icon, onClick, onMenu }: { name: string; icon: string | null | undefined; onClick: () => void; onMenu?: (e: ReactMouseEvent<HTMLElement>) => void }) {
  return (
    <button type="button" data-cell title={name} onClick={onClick} onContextMenu={onMenu} className="pressable flex h-11 min-w-0 items-center gap-2.5 rounded-[12px] px-2.5 text-start outline-none hover:bg-fill-2 focus-visible:bg-fill-3">
      <AppIcon src={icon} size={26} />
      <span className="min-w-0 flex-1 truncate text-footnote text-label">{name}</span>
    </button>
  );
}

/** Every app of the Start list under its letter; their icons come a batch at a time, from the top. */
function AllApps({ apps, failed, cols, onBack, onStart, onMenu }: { cols: number;  apps: LauncherApp[] | null; failed: boolean; onBack: () => void; onStart: (a: Entry, how?: Fresh) => void; onMenu: (a: Entry, e: ReactMouseEvent<HTMLElement>) => void }) {
  const groups = useMemo(() => byLetter(apps ?? []), [apps]);
  const ids = useMemo(() => groups.flatMap((g) => g.apps.map((a) => a.id)), [groups]);
  const icons = useIconsInTurn(ids);
  return (
    <>
      <div className={`${HEAD} mt-3`}>
        <h2 className="px-1 text-footnote font-semibold text-label">{t("Alle Apps")}</h2>
        <button type="button" onClick={onBack} className="pressable flex h-7 items-center gap-1 rounded-full bg-fill-2 ps-2 pe-3 text-footnote text-label hover:bg-fill-3">
          <CaretLeft size={11} weight="bold" className="rtl:-scale-x-100" />
          {t("Angeheftete Apps")}
        </button>
      </div>
      <div className="mt-1 min-h-0 flex-1 overflow-y-auto [scrollbar-color:var(--color-fill-3)_transparent] [scrollbar-width:thin]">
        {!apps && <Line>{t(failed ? "Die App-Liste ist nicht lesbar" : "Wird geladen …")}</Line>}
        {groups.map((g) => (
          <section key={g.letter} aria-label={g.letter}>
            <h3 className="flex h-7 items-center px-2.5 text-caption font-semibold text-label-2">{g.letter}</h3>
            <div data-grid={cols} className="grid gap-x-1" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
              {g.apps.map((a) => (
                <RecentCell key={a.id} name={a.name} icon={icons[a.id]} onClick={() => onStart(a)} onMenu={(e) => onMenu(a, e)} />
              ))}
            </div>
          </section>
        ))}
      </div>
    </>
  );
}

const Line = ({ children }: { children: ReactNode }) => <p className="px-2.5 py-3 text-footnote text-label-2">{children}</p>;

/** The rows for the text, the first one ready for Enter. */
function Results({ hits, sel, loading, onPick, onHover, onMenu }: { hits: Hit[]; sel: number; loading: boolean; onPick: (i: number, e: ReactMouseEvent) => void; onHover: (i: number) => void; onMenu: (a: Entry, e: ReactMouseEvent<HTMLElement>) => void }) {
  const icons = useIcons(hits.flatMap((h) => ("app" in h.icon ? [h.icon.app] : [])));
  return (
    <div id="start-results" role="listbox" aria-label={t("Suchergebnisse")} className="mt-3 min-h-0 flex-1 overflow-y-auto [scrollbar-color:var(--color-fill-3)_transparent] [scrollbar-width:thin]">
      {loading && <Line>{t("Wird geladen …")}</Line>}
      {hits.map((h, i) => {
        const app = "app" in h.icon ? { id: h.icon.app, name: h.title } : null;
        return (
          <button
            key={h.key}
            type="button"
            role="option"
            id={`start-row-${i}`}
            data-row={i}
            aria-selected={i === sel}
            tabIndex={-1}
            // The field keeps the keyboard.
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => onPick(i, e)}
            onPointerMove={() => i !== sel && onHover(i)}
            onContextMenu={app ? (e) => onMenu(app, e) : undefined}
            className={`flex h-11 w-full items-center gap-3 rounded-[12px] px-2.5 text-start ${i === sel ? "bg-fill-3" : ""}`}
          >
            <RowIcon icon={h.icon} src={app ? icons[app.id] : null} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-body text-label">{h.title}</span>
              {h.subtitle && !app && <span className="block truncate text-caption text-label-2">{h.subtitle}</span>}
            </span>
            {app && i === sel && <span className="shrink-0 text-caption text-label-2">{h.subtitle}</span>}
          </button>
        );
      })}
    </div>
  );
}

function RowIcon({ icon, src }: { icon: HitIcon; src: string | null | undefined }) {
  if ("app" in icon) return <AppIcon src={src} size={28} />;
  const Glyph = "glyph" in icon ? GLYPHS[icon.glyph] : "folder" in icon && icon.folder ? Folder : File;
  return (
    <span className="flex size-7 shrink-0 items-center justify-center rounded-[8px] bg-fill-2 text-label-2">
      <Glyph size={15} weight="bold" />
    </span>
  );
}

const ACTION = "pressable flex size-8 shrink-0 items-center justify-center rounded-full text-label-2 hover:bg-fill-2 hover:text-label";

/** To a page of Crest's settings: the menu's own, with its size, its icons and the rest of its look, or the bar's. */
function SettingsButton({ label, page, icon: I }: { label: string; page: Parameters<typeof openBarSettings>[0]; icon: Icon }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={() => {
        closePanel();
        void openBarSettings(page).catch(() => {});
      }}
      className={ACTION}
    >
      <I size={15} weight="bold" />
    </button>
  );
}

/** Who is signed in, once read for the bar's window; a click opens Windows' page about the account. */
let person: string | null = null;
function Account() {
  const [name, setName] = useState(person);
  useEffect(() => {
    if (person !== null) return;
    void taskbar.user().then(
      (n) => setName((person = n)),
      () => {},
    );
  }, []);
  return (
    <button
      type="button"
      onClick={() => {
        closePanel();
        void taskbar.shell("account").catch(() => {});
      }}
      className="pressable flex h-10 max-w-[260px] min-w-0 items-center gap-2.5 rounded-full ps-1 pe-3.5 text-footnote font-medium text-label hover:bg-fill-2"
    >
      <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-fill-3">
        <User size={16} weight="fill" />
      </span>
      <span className="truncate">{name || t("Konto")}</span>
    </button>
  );
}

/** The right-click menu of an app or a folder, inside the panel: the window lets the pointer through outside it. */
function AppMenu({ x, y, box, pins, onStart, onFail, onClose, ...on }: MenuFor & { onFail: (text: string) => void; x: number; y: number; box: HTMLElement | null; pins: Pins; onStart: (a: Entry, how?: Fresh) => void; onClose: () => void }) {
  const { pinned, startLook, startCategories } = settings.use().taskbar;
  const [sorting, setSorting] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => list.current?.querySelector("button")?.focus({ preventScroll: true }), []);
  const app = "app" in on ? on.app : null;
  // What Windows offers for this app; its rows come under the others once Windows has said.
  const [own, setOwn] = useState<string[]>([]);
  const [sure, setSure] = useState(false);
  const appId = app?.id;
  useEffect(() => {
    let live = true;
    setOwn([]);
    setSure(false);
    if (appId) launcher.actions(appId).then((a) => live && setOwn(a), () => {});
    return () => {
      live = false;
    };
  }, [appId]);
  // Moved among the places it stands with: those of its folder, else the grid's, where a folder is one place.
  const inside = app && pins.folders.find((f) => f.apps.includes(app.id));
  const key = app ? app.id : keyOf((on as { folder: AppFolder }).folder);
  const places = inside ? inside.apps : placesOf(pins).map(keyOf);
  const at = places.indexOf(key);
  const move = (by: -1 | 1) => () => {
    const to = by < 0 ? at - 1 : at + 2;
    editPins((p) => (inside ? moveInFolder(p, key, to) : dropOnBar(p, key, places[to] ?? null)));
  };
  /** The third keeps the menu open: the first click on Uninstall only asks. */
  type Row = [string, () => void, boolean?];
  const moves: Row[] = [...(at > 0 ? [[t("Nach vorn"), move(-1)] as Row] : []), ...(at >= 0 && at < places.length - 1 ? [[t("Nach hinten"), move(1)] as Row] : [])];
  const act = (app: Entry, what: "location" | "uninstall") => {
    closePanel();
    launcher.action(app.id, what).catch(() => onFail(t("Das hat nicht geklappt")));
  };
  const appRows = (app: Entry): Row[] => {
    const onBar = (pinned ?? []).some((p) => p.id === app.id);
    return [
      [t("Neue Instanz"), () => onStart(app, { fresh: true })],
      [t("Als Administrator ausführen"), () => onStart(app, { admin: true })],
      [t(at >= 0 ? "Vom Startmenü lösen" : "An Startmenü anheften"), () => editPins((p) => ({ ...p, pinned: toggleFavorite(p.pinned, app) }))],
      ...(inside ? [[t("Aus Ordner nehmen"), () => editPins((p) => takeOut(p, app.id))] as Row] : []),
      ...moves,
      [
        t(onBar ? "Von der Taskleiste lösen" : "An Taskleiste anheften"),
        () => setTaskbar((cur) => ({ pinned: onBar ? (cur.pinned ?? []).filter((p) => p.id !== app.id) : insertPinned(cur.pinned ?? [], [{ id: app.id, name: app.name }], null) })),
      ],
      ...(startLook.layout === "center" ? [[t("Kategorie ändern"), () => setSorting(true), true] as Row] : []),
      ...(own.includes("location") ? [[t("Dateipfad öffnen"), () => act(app, "location")] as Row] : []),
      ...(own.includes("uninstall") ? [(sure ? [t("Wirklich deinstallieren?"), () => act(app, "uninstall")] : [t("Deinstallieren"), () => setSure(true), true]) as Row] : []),
    ];
  };
  const sort = (app: Entry): Row[] => {
    const now = categoryOf(app, startCategories);
    return START_CATEGORIES.map((c): Row => [`${c === now ? "✓ " : ""}${t(CATEGORY_LABEL[c])}`, () => setTaskbar((cur) => ({ startCategories: { ...cur.startCategories, [app.id]: c } }))]);
  };
  const rows: Row[] = "app" in on ? (sorting ? sort(on.app) : appRows(on.app)) : [...moves, [t("Ordner auflösen"), () => editPins((p) => ungroup(p, on.folder.id))]];
  // Room for Windows' two from the start, so the menu does not move as they come.
  const h = (rows.length + (app && !sorting ? 2 - own.length : 0)) * MENU_ROW + 8;
  const clamp = (v: number, size: number, room: number) => Math.max(8, Math.min(v, room - size - 8));
  return (
    <div
      ref={list}
      role="menu"
      aria-label={"app" in on ? on.app.name : on.folder.name || t("Ordner")}
      className="absolute z-20 rounded-[12px] bg-elevated p-1 shadow-[0_8px_24px_rgb(0_0_0/0.45)] ring-1 ring-separator"
      style={{ left: clamp(x, MENU_W, box?.offsetWidth ?? 0), top: clamp(y, h, box?.offsetHeight ?? 0), width: MENU_W }}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        const all = [...e.currentTarget.querySelectorAll<HTMLElement>("button")];
        const to = gridKey(e.key, all.indexOf(e.target as HTMLElement), all.length, 1, false);
        if (to === undefined) return;
        e.preventDefault();
        all[to].focus({ preventScroll: true });
      }}
    >
      {rows.map(([label, run, stays], i) => (
        <button
          key={i}
          type="button"
          role="menuitem"
          onClick={() => {
            if (!stays) onClose();
            run();
          }}
          className="flex h-8 w-full items-center rounded-[8px] px-2.5 text-start text-footnote text-label outline-none hover:bg-fill-2 focus-visible:bg-fill-2"
        >
          <span className={`truncate ${app && sure && !sorting && i === rows.length - 1 ? "text-red" : ""}`}>{label}</span>
        </button>
      ))}
    </div>
  );
}
