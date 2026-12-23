import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { Calculator, CaretLeft, CaretRight, Check, Clock, File, Folder, FolderOpen, GearSix, Globe, MagnifyingGlass, SlidersHorizontal, Sparkle, User, type Icon } from "../../../ui/iconset";
import { locale, t } from "../../../i18n";
import { fileSearch, launcher, taskbar, type FoundFile } from "../../../platform/services";
import { settings } from "../../../settings/store";
import { allZones } from "../../clocks/zones";
import { AppIcon } from "../../launcher/AppIcon";
import { toggleFavorite, type Favorite, type LauncherApp } from "../../launcher/apps";
import { launcherApps, launcherIcons, useIcons } from "../../launcher/store";
import { PowerButton } from "../../overview/PowerButton";
import { powerButtonInfo } from "../../overview/powerButtonInfo";
import { barEngine } from "../../overview/search";
import { FOLDER_NAME_MAX, dropOnBar, gridKey, keyOf, moveInFolder, nextName, placesOf, renameFolder, takeOut, ungroup, type Folder as AppFolder, type Pins } from "../folderModel";
import { insertPinned, type JumpList } from "../model";
import { closePanel, startDrag, startHasRecent } from "../panel";
import { answerHit } from "../search/answers";
import { fileHits, latestSearch } from "../search/files";
import { keepSelected, settingsSearchHit, webOrPathHit, type Hit, type HitIcon } from "../search/model";
import { runAction } from "../search/run";
import { START_GAP, startCell, startListCols, startSize } from "../start/look";
import { byLetter, findApps, indexApps, lastStarted, startLists } from "../start/model";
import { editPins, freshApps, startApp, startPins, startUses, useInstalled } from "../start/store";
import { barWindows, openBarSettings, setTaskbar } from "../store";
import { folderLabel } from "./FolderPanel";
import { pressDragged } from "./press";
import { StartDragLayer, pressPin } from "./StartDrag";
import { StartIcon } from "./StartIcon";

const GLYPHS: Record<Extract<HitIcon, { glyph: string }>["glyph"], Icon> = { calc: Calculator, clock: Clock, setting: SlidersHorizontal, sparkle: Sparkle, web: Globe, gear: GearSix, path: FolderOpen };
const POWER = ["lock", "sleep", "restart", "shutdown"] as const;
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
 * `onFail`. The arrows go through whatever shows.
 */
export default function StartPanel({ onFail }: { onFail: (text: string) => void }) {
  const s = settings.use();
  const { apps, failed } = launcherApps.use();
  const uses = startUses.use();
  const [query, setQuery] = useState("");
  const [all, setAll] = useState(false);
  const [folderId, setFolder] = useState<string | null>(null);
  const [sel, setSel] = useState(-1);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [files, setFiles] = useState<{ q: string; found: FoundFile[] }>({ q: "", found: [] });
  const [menu, setMenu] = useState<(MenuFor & { x: number; y: number }) | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);

  useEffect(() => {
    freshApps();
    field.current?.focus({ preventScroll: true });
  }, []);

  const pins: Pins = { pinned: startPins(apps), folders: s.taskbar.startFolders };
  const folder = pins.folders.find((f) => f.id === folderId);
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

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    const inField = target === field.current;
    if (e.key === "Escape") {
      // Taken by the drag it ended (press.ts).
      if (e.defaultPrevented) return;
      // One step back at a time; from the menu's first page the panel's own Esc closes it.
      if (!menu && !query && !all && !folder) return;
      e.preventDefault();
      if (menu) setMenu(null);
      else if (query) type("");
      else if (all) setAll(false);
      else setFolder(null);
      return field.current?.focus({ preventScroll: true });
    }
    // A folder's name being typed keeps its keys.
    if (menu || (target instanceof HTMLInputElement && !inField)) return;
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

  return (
    <div
      ref={root}
      className="relative flex h-full flex-col px-4 pt-4 pb-2.5"
      onKeyDown={onKey}
      onPointerDown={(e) => menu && !(e.target as Element).closest("[role=menu]") && setMenu(null)}
    >
      <label className="flex h-10 shrink-0 cursor-text items-center gap-2.5 rounded-full bg-fill-2 px-4 material:rounded-[12px]">
        <MagnifyingGlass size={16} weight="bold" className="shrink-0 text-label-2" />
        <input
          ref={field}
          type="text"
          value={query}
          spellCheck={false}
          autoComplete="off"
          onChange={(e) => type(e.target.value)}
          placeholder={t("Apps, Dateien und das Web durchsuchen")}
          aria-label={t("Suchen")}
          role="combobox"
          aria-expanded={!!text}
          aria-controls="start-results"
          aria-autocomplete="list"
          aria-activedescendant={text && sel >= 0 ? `start-row-${sel}` : undefined}
          className="min-w-0 flex-1 bg-transparent text-body text-label outline-none placeholder:text-label-2"
        />
      </label>

      {text ? (
        <Results hits={hits} sel={sel} loading={!apps && !failed} onPick={(i, e) => void run(hits[i], e)} onHover={pick} onMenu={openMenu} />
      ) : all ? (
        <AllApps apps={apps} failed={failed} onBack={() => setAll(false)} onStart={start} onMenu={openMenu} />
      ) : (
        <Home key={folder?.id} pins={pins} folder={folder} onFolder={setFolder} onAll={() => setAll(true)} onStart={start} onMenu={openMenu} />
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
          {POWER.map((id) => (
            <PowerButton key={id} action={id} {...powerButtonInfo(id)} onError={() => setError(t("Das hat nicht geklappt"))} />
          ))}
        </div>
      </footer>
      <StartDragLayer root={root} icon={(id) => <DraggedIcon id={id} pins={pins} />} />
      {menu && <AppMenu {...menu} box={root.current} pins={pins} onStart={start} onFail={onFail} onClose={() => (setMenu(null), field.current?.focus({ preventScroll: true }))} />}
    </div>
  );
}

/** What is dragged, as its cell draws it. */
function DraggedIcon({ id, pins }: { id: string; pins: Pins }) {
  const { startLook: look } = settings.use().taskbar;
  const icons = launcherIcons.use();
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
}: {
  pins: Pins;
  folder: AppFolder | undefined;
  onFolder: (id: string | null) => void;
  onAll: () => void;
  onStart: (a: Entry, how?: Fresh) => void;
  onMenu: (on: Entry | AppFolder, e: ReactMouseEvent<HTMLElement>) => void;
}) {
  const { taskbar: bar } = settings.use();
  const look = bar.startLook;
  // Only what is dragged: the pointer's moves would draw the whole grid again.
  const dragged = useSyncExternalStore(startDrag.subscribe, () => startDrag.get()?.id ?? null);
  const cell = (key: string) => ({ height: startCell(look).h, opacity: key === dragged ? 0.2 : 1 });
  const icons = useIcons(pins.pinned.map((p) => p.id));
  const byId = new Map(pins.pinned.map((p) => [p.id, p]));
  const back = useRef<HTMLButtonElement>(null);
  // The cell that had the keyboard is gone with the grid it was in.
  useEffect(() => {
    if (folder && document.activeElement === document.body) back.current?.focus({ preventScroll: true });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <div className={`${HEAD} mt-3`}>
        {folder ? (
          <div data-start-out className="flex min-w-0 items-center gap-1">
            <button
              ref={back}
              type="button"
              aria-label={t("Angeheftete Apps")}
              title={t("Angeheftete Apps")}
              onClick={() => onFolder(null)}
              className="pressable flex size-7 shrink-0 items-center justify-center rounded-full text-label outline-none hover:bg-fill-2 focus-visible:bg-fill-3"
            >
              <CaretLeft size={11} weight="bold" className="rtl:-scale-x-100" />
            </button>
            <FolderName folder={folder} />
          </div>
        ) : (
          <h2 className="px-1 text-footnote font-semibold text-label">{t("Angeheftete Apps")}</h2>
        )}
        <button type="button" onClick={onAll} className="pressable flex h-7 items-center gap-1 rounded-full bg-fill-2 ps-3 pe-2 text-footnote text-label hover:bg-fill-3">
          {t("Alle Apps")}
          <CaretRight size={11} weight="bold" className="rtl:-scale-x-100" />
        </button>
      </div>
      <div data-grid={look.cols} className="mt-1 grid min-h-0 flex-1 content-start overflow-y-auto [scrollbar-color:var(--color-fill-3)_transparent] [scrollbar-width:thin]" style={{ gap: START_GAP, gridTemplateColumns: `repeat(${look.cols}, minmax(0, 1fr))` }}>
        {(folder ? folder.apps : placesOf(pins)).map((place) => {
          if (typeof place !== "string") {
            const name = place.name || t("Ordner");
            return (
              <button key={keyOf(place)} type="button" data-cell={keyOf(place)} title={name} aria-label={`${name}, ${t(place.apps.length === 1 ? "Ordner, 1 App" : "Ordner, {n} Apps", { n: place.apps.length })}`} onPointerDown={(e) => pressPin(e, keyOf(place), undefined)} onClick={(e) => !afterDrag(e) && onFolder(place.id)} onContextMenu={(e) => onMenu(place, e)} className={CELL} style={cell(keyOf(place))}>
                <StartIcon minis={place.apps.map((a) => icons[a])} look={look} size={look.iconSize} />
                {look.names && <span className="w-full truncate text-center text-footnote text-label">{name}</span>}
              </button>
            );
          }
          const p = byId.get(place);
          return !p ? null : (
          <button
            key={p.id}
            type="button"
            data-cell={p.id}
            title={p.name}
            aria-label={p.name}
            onClick={(e) => !afterDrag(e) && onStart(p, { fresh: e.shiftKey })}
            onAuxClick={(e) => e.button === 1 && onStart(p, { fresh: true })}
            // The middle button would start WebView2's autoscroll circle.
            onPointerDown={(e) => (e.button === 1 ? e.preventDefault() : pressPin(e, p.id, folder))}
            onContextMenu={(e) => onMenu(p, e)}
            className={CELL}
            style={cell(p.id)}
          >
            <StartIcon src={icons[p.id]} look={look} size={look.iconSize} />
            {look.names && <span className="w-full truncate text-center text-footnote text-label">{p.name}</span>}
          </button>
          );
        })}
      </div>
      <Installed onStart={onStart} onMenu={onMenu} />
      {startLists(bar).recent && <Recent onStart={onStart} onMenu={onMenu} />}
    </>
  );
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

/** The columns of the lists in a menu this wide. */
const useListCols = (): number => startListCols(startSize(settings.use().taskbar.startLook, 0).w);

type ListProps = { onStart: (a: Entry, how?: Fresh) => void; onMenu: (a: Entry, e: ReactMouseEvent<HTMLElement>) => void };

/** The apps installed in the last weeks, newest first; nothing without any. */
function Installed({ onStart, onMenu }: ListProps) {
  const cols = useListCols();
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
function Recent({ onStart, onMenu }: ListProps) {
  const [list, setList] = useState<JumpList | "none" | null>(null);
  const { apps } = launcherApps.use();
  const uses = startUses.use();
  const cols = useListCols();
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
function AllApps({ apps, failed, onBack, onStart, onMenu }: { apps: LauncherApp[] | null; failed: boolean; onBack: () => void; onStart: (a: Entry, how?: Fresh) => void; onMenu: (a: Entry, e: ReactMouseEvent<HTMLElement>) => void }) {
  const groups = useMemo(() => byLetter(apps ?? []), [apps]);
  const ids = useMemo(() => groups.flatMap((g) => g.apps.map((a) => a.id)), [groups]);
  const got = launcherIcons.use();
  const missing = ids.findIndex((id) => !(id in got));
  const known = missing < 0 ? ids.length : missing;
  const icons = useIcons(ids.slice(0, known + ICON_BATCH));
  const cols = useListCols();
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
      className="pressable flex size-8 shrink-0 items-center justify-center rounded-full text-label-2 hover:bg-fill-2 hover:text-label"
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
  const { pinned } = settings.use().taskbar;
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
      ...(own.includes("location") ? [[t("Dateipfad öffnen"), () => act(app, "location")] as Row] : []),
      ...(own.includes("uninstall") ? [(sure ? [t("Wirklich deinstallieren?"), () => act(app, "uninstall")] : [t("Deinstallieren"), () => setSure(true), true]) as Row] : []),
    ];
  };
  const rows: Row[] = "app" in on ? appRows(on.app) : [...moves, [t("Ordner auflösen"), () => editPins((p) => ungroup(p, on.folder.id))]];
  // Room for Windows' two from the start, so the menu does not move as they come.
  const h = (rows.length + (app ? 2 - own.length : 0)) * MENU_ROW + 8;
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
          <span className={`truncate ${app && sure && i === rows.length - 1 ? "text-red" : ""}`}>{label}</span>
        </button>
      ))}
    </div>
  );
}
