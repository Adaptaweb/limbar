import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Calculator, Clock, File, Folder, FolderOpen, GearSix, Globe, SlidersHorizontal, Sparkle, type Icon } from "../../../ui/iconset";
import { english, locale, namesInEveryLanguage, t } from "../../../i18n";
import { fileSearch, launcher, type FoundFile } from "../../../platform/services";
import { useClipboard } from "../../../platform/clipboard";
import { fetchRates } from "../../../platform/portfolio";
import { settings } from "../../../settings/store";
import { PART_IDS, type PartId } from "../../../notch/row/parts";
import { partInfo } from "../../../notch/row/partInfo";
import { allZones } from "../../clocks/zones";
import { findClips } from "../../clipboard/find";
import { CLIP_ICONS, clipKind, useWholeText } from "../../clipboard/shared";
import { convertMoney } from "../../convert/fx";
import { AppIcon } from "../../launcher/AppIcon";
import type { LauncherApp } from "../../launcher/apps";
import { launcherApps } from "../../launcher/store";
import { barEngine } from "../../overview/search";
import { allThemes } from "../../themes/store";
import { usePresenting } from "../../privacy/store";
import { effectiveBase } from "../../trading/base";
import type { Rates } from "../../trading/portfolio";
import { closePanel } from "../panel";
import { answerHit, needsRates } from "../search/answers";
import { appHits, toolHits, toolLabel, widgetHits } from "../search/catalog";
import { fileHits, latestSearch } from "../search/files";
import { askIntent, askReadyNow } from "../search/askIntent";
import { GROUP_LIMIT, aiSetupHit, arrange, clipHits, keepSelected, settingsSearchHit, understandHit, webOrPathHit, type Hit, type HitIcon, type SearchAction } from "../search/model";
import { RECENT_KEY, readRecent, remember, type Recent } from "../search/recent";
import { runAction, type RunOutcome } from "../search/run";
import { COLOUR_KEYS, SETTINGS, settingHits } from "../search/settingsTable";
import { clipKeyWanted } from "../model";
import { zonesFor } from "../screens";
import { barScreen, barWindows } from "../store";
import { toolInfo } from "../toolInfo";
import { findApps, indexApps } from "../start/model";
import { freshApps, startUses } from "../start/store";

const GLYPHS: Record<Extract<HitIcon, { glyph: string }>["glyph"], Icon> = {
  calc: Calculator,
  clock: Clock,
  setting: SlidersHorizontal,
  sparkle: Sparkle,
  web: Globe,
  gear: GearSix,
  path: FolderOpen,
};

// The apps' icons, kept while the bar's window lives: every key reads them.
const appIcons = new Map<string, string | null>();

/** Files' pictures by path and size, the oldest dropped past THUMBS, so a long evening of searches keeps memory flat. */
const thumbs = new Map<string, string | null>();
const THUMBS = 100;
const ROW_THUMB = 64;
const PREVIEW = 320;
const thumbKey = (path: string, size: number) => `${size}:${path}`;

/** What was run lately, from the bar window's storage; none when it cannot be read (a private profile, cleared data). */
function loadRecent(): Recent[] {
  try {
    return readRecent(localStorage.getItem(RECENT_KEY));
  } catch {
    return [];
  }
}

const NO_APPS: LauncherApp[] = [];

/**
 * The search itself, for the panel over the search box (SearchPanel.tsx) and the one in the middle of the screen (Spotlight.tsx): what is
 * typed, its rows with the best first (search/model.ts arrange), the selected one, the keys that move it, and what running a row said
 * (search/run.ts). `list` goes on the element that holds the rows.
 */
export function useSearch() {
  const s = settings.use();
  const engine = barEngine(s.productivity.search);
  const [query, setQuery] = useState("");
  const apps = launcherApps.use().apps ?? NO_APPS;
  const index = useMemo(() => indexApps(apps), [apps]);
  const [rates, setRates] = useState<Rates | null>(null);
  const [, setIconsIn] = useState(0);
  const [files, setFiles] = useState<{ q: string; found: FoundFile[] }>({ q: "", found: [] });
  const [sel, setSel] = useState(-1);
  const [outcome, setOutcome] = useState<RunOutcome | null>(null);
  const [askOn, setAskOn] = useState(false);
  const [thinking, setThinking] = useState(false);
  const [recent, setRecent] = useState(loadRecent);
  // The names the search reads in every one of Crest's languages; English alone until they are in.
  const [everyLanguage, setEveryLanguage] = useState<Map<string, string[]> | null>(null);
  const asking = useRef<AbortController | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const uses = startUses.use();

  // The copies, from the second letter; none in presentation mode, nor while Crest keeps no clipboard of its own.
  const presenting = usePresenting();
  const clips = useClipboard();
  const clipQuery = !presenting && query.trim().length > 1 && (clipKeyWanted(s.taskbar) || s.tools.some((x) => x.id === "clipboard" && x.enabled)) ? query : "";
  const whole = useWholeText(clipQuery);

  // Capisci only with Ask set up; a question still out stops when the panel closes.
  useEffect(() => {
    let live = true;
    void askReadyNow().then((on) => live && setAskOn(on));
    return () => {
      live = false;
      asking.current?.abort();
    };
  }, []);

  // The list the Start menu reads ahead (start/store.ts), so the first letter typed finds its app; read again behind it once it is old.
  useEffect(freshApps, []);

  // The rates only once the text names a currency, as Calc loads them (CalcView.tsx).
  const wantRates = needsRates(query);
  const base = effectiveBase(s.trading.base);
  useEffect(() => {
    if (!wantRates || rates) return;
    let live = true;
    fetchRates(base, [], ["EUR", "USD"]).then(
      (r) => live && setRates(r),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [wantRates, rates, base]);

  // Files from the index, for the last text only and once the typing pauses (search/files.ts).
  const searchFiles = useMemo(() => latestSearch((q) => fileSearch.find(q), (q, found) => setFiles({ q, found })), []);
  useEffect(() => {
    searchFiles(query);
  }, [query, searchFiles]);

  // Once a panel: the names of the settings, their options, the colours, the tools and the widgets, in every language.
  useEffect(() => {
    let live = true;
    const keys = [
      ...SETTINGS.flatMap((x) => [...x.names, ...(x.kind === "choice" ? x.options.map((o) => o.label) : [])]),
      ...COLOUR_KEYS,
      ...s.tools.flatMap((x) => toolLabel(x.id, toolInfo) ?? []),
      ...PART_IDS.map((id) => partInfo[id].label),
    ];
    void namesInEveryLanguage(keys).then((m) => live && setEveryLanguage(m));
    return () => {
      live = false;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const zones = useMemo(() => allZones(), []);
  const hits = useMemo(() => {
    if (!query.trim()) return [];
    const names = { tr: t, others: (key: string) => everyLanguage?.get(key) ?? [english(t(key))] };
    const running = (id: string) => barWindows.get().groups.some((g) => g.windows.length > 0 && g.pins.some((p) => p.id === id));
    const money = rates ? (amount: number, from: string, to: string) => convertMoney(amount, from, to, rates) : undefined;
    const tools = s.tools.filter((x) => x.enabled).flatMap((x) => {
      const label = toolLabel(x.id, toolInfo);
      return label ? [{ id: x.id, label }] : [];
    });
    const widgets = PART_IDS.map((id) => ({ id, label: partInfo[id].label }));
    const themes = allThemes().map((th) => ({ id: th.id, name: th.name }));
    return arrange(
      [
        answerHit(query, { now: new Date(), locale: locale(), h12: s.units.clock === "12", zones, money }),
        ...appHits(findApps(index, query, uses, Date.now(), GROUP_LIMIT.app), running, t),
        ...toolHits(query, tools, names),
        ...settingHits(query, { ...names, themes }),
        ...widgetHits(query, widgets, zonesFor(s.taskbar, barScreen.get()), names),
        ...(files.q === query ? fileHits(files.found, query) : []),
        ...(clipQuery.trim() ? clipHits(findClips(clips, clipQuery, whole, clipKind), clipKind, t) : []),
        askOn ? understandHit(query.trim(), t) : aiSetupHit(query.trim(), t),
        settingsSearchHit(query.trim(), t),
        webOrPathHit(query, t),
      ].filter((h): h is Hit => h !== null),
    );
  }, [query, index, uses, rates, s, engine, zones, files, askOn, everyLanguage, clips, clipQuery, whole]);

  // A new list starts on its best row, unless a row was picked with the arrows or the pointer and is still there (files arrive
  // late: Enter must run what was picked). The selected row stays in view.
  const chosen = useRef<string | null>(null);
  const keys = hits.map((h) => h.key).join("\n");
  useEffect(() => setSel(keepSelected(chosen.current, hits)), [keys]); // eslint-disable-line react-hooks/exhaustive-deps
  // In braces: Chromium's scrollIntoView now returns a Promise, which React would keep as the effect's clean-up and then call.
  useEffect(() => {
    list.current?.querySelector(`[data-row="${sel}"]`)?.scrollIntoView({ block: "nearest" });
  }, [sel]);

  // The icons of the apps in the list, once each.
  useEffect(() => {
    const need = hits.flatMap((h) => ("app" in h.icon && !appIcons.has(h.icon.app) ? [h.icon.app] : []));
    if (!need.length) return;
    for (const id of need) appIcons.set(id, null);
    launcher.icons(need).then(
      (got) => {
        for (const [id, src] of Object.entries(got)) appIcons.set(id, src);
        setIconsIn((n) => n + 1);
      },
      () => {},
    );
  }, [keys]); // eslint-disable-line react-hooks/exhaustive-deps

  // The files' pictures: small for the rows, large for the selected one, each asked once.
  const picked = hits[sel];
  const preview = picked && "file" in picked.icon && !picked.icon.folder ? picked.icon.file : null;
  useEffect(() => {
    const want: [string, number][] = hits.flatMap((h) => ("file" in h.icon ? [[h.icon.file, ROW_THUMB] as [string, number]] : []));
    if (preview) want.push([preview, PREVIEW]);
    for (const [path, size] of want) {
      const key = thumbKey(path, size);
      if (thumbs.has(key)) continue;
      thumbs.set(key, null);
      if (thumbs.size > THUMBS) thumbs.delete(thumbs.keys().next().value as string);
      void fileSearch.thumb(path, size).then((src) => {
        thumbs.set(key, src);
        if (src) setIconsIn((n) => n + 1);
      });
    }
  }, [keys, preview]); // eslint-disable-line react-hooks/exhaustive-deps

  const show = (out: RunOutcome) => (out.close ? closePanel() : setOutcome(out.done || out.error ? out : null));
  const run = async (i: number, alt = false) => {
    const action = alt ? hits[i]?.alt : hits[i]?.action;
    if (!action) return;
    keepRecent({ text: query, ai: action.do === "understand" });
    if (action.do === "understand") return understand(action);
    show(await runAction(action, engine));
  };
  // Capisci: Ask says what the sentence means, and it runs as if its row had been picked, with the same limits and Rückgängig.
  const understand = async (action: Extract<SearchAction, { do: "understand" }>) => {
    asking.current?.abort();
    const stop = new AbortController();
    asking.current = stop;
    setOutcome(null);
    setThinking(true);
    const answer = await askIntent(action.text, apps, stop.signal);
    if (stop.signal.aborted) return;
    setThinking(false);
    if ("error" in answer) return setOutcome({ error: answer.error });
    if (!answer.action) return setOutcome({ error: t("Das habe ich nicht verstanden") });
    show(await runAction(answer.action, engine));
  };
  const keepRecent = (r: Recent) => {
    const next = remember(recent, r);
    setRecent(next);
    try {
      localStorage.setItem(RECENT_KEY, JSON.stringify(next));
    } catch {
      // Not saved: the list still shows until the panel closes.
    }
  };
  const undo = async () => {
    if (!outcome?.undo) return;
    const out = await runAction(outcome.undo, engine);
    setOutcome(out.error ? out : { done: out.done });
  };

  // The keys the field does not use itself: the list's, and Enter for the selected row.
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!hits.length) return;
      const by = e.key === "ArrowDown" ? 1 : -1;
      const next = Math.min(hits.length - 1, Math.max(0, sel + by));
      chosen.current = hits[next]?.key ?? null;
      setSel(next);
    } else if (e.key === "Enter") {
      e.preventDefault();
      e.stopPropagation();
      if (sel >= 0) void run(sel, e.ctrlKey);
    }
  };

  const type = (v: string) => {
    setQuery(v);
    setOutcome(null);
    chosen.current = null;
    // New text: a question still out to Ask no longer fits it.
    asking.current?.abort();
    setThinking(false);
  };
  const hover = (i: number) => {
    chosen.current = hits[i]?.key ?? null;
    setSel(i);
  };
  const picture = preview ? (thumbs.get(thumbKey(preview, PREVIEW)) ?? null) : null;
  return { s, engine, query, type, hits, sel, hover, list, run, onKey, outcome, show, undo, thinking, askOn, recent, picture };
}

export function Row({ hit, index, selected, onPick, onHover }: { hit: Hit; index: number; selected: boolean; onPick: (e: { ctrlKey: boolean; shiftKey: boolean }) => void; onHover: () => void }) {
  return (
    <button
      type="button"
      role="option"
      id={`bar-search-row-${index}`}
      aria-selected={selected}
      data-row={index}
      tabIndex={-1}
      // The field keeps the keyboard.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onPick}
      onPointerMove={onHover}
      className={`flex w-full items-center gap-2.5 rounded-[8px] px-2 py-1.5 text-left ${selected ? "bg-fill-2" : ""}`}
    >
      <RowIcon icon={hit.icon} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-footnote text-label">{hit.title}</span>
        {hit.subtitle && <span className="block truncate text-caption text-label-3">{hit.subtitle}</span>}
      </span>
    </button>
  );
}

export function RowIcon({ icon, size = 24 }: { icon: HitIcon; size?: number }) {
  if ("app" in icon) return <AppIcon src={appIcons.get(icon.app)} size={size} />;
  if ("clip" in icon && icon.src) return <img src={icon.src} alt="" draggable={false} className="shrink-0 rounded-[5px] object-cover" style={{ width: size, height: size }} />;
  const picture = "file" in icon ? thumbs.get(thumbKey(icon.file, ROW_THUMB)) : null;
  if (picture) return <img src={picture} alt="" draggable={false} className="shrink-0 rounded-[5px] object-cover" style={{ width: size, height: size }} />;
  const Glyph: Icon | undefined =
    "tool" in icon ? (toolInfo[icon.tool]?.icon ?? partInfo[icon.tool as PartId]?.icon) : "part" in icon ? partInfo[icon.part]?.icon : "glyph" in icon ? GLYPHS[icon.glyph] : "clip" in icon ? CLIP_ICONS[icon.clip] : icon.folder ? Folder : File;
  return <span className="flex shrink-0 items-center justify-center rounded-[7px] bg-fill-2 text-label-2" style={{ width: size, height: size }}>{Glyph && <Glyph size={Math.round(size * 0.58)} weight="bold" />}</span>;
}

