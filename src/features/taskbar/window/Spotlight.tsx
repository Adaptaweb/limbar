import { useLayoutEffect, useRef, type KeyboardEvent } from "react";
import { Check, MagnifyingGlass, Sparkle } from "../../../ui/iconset";
import { t } from "../../../i18n";
import { taskbar } from "../../../platform/services";
import { closePanel } from "../panel";
import { startApp } from "../start/store";
import { SPOTLIGHT_PILL } from "../spotlight";
import { Row, RowIcon, useSearch } from "./useSearch";

/**
 * The search in the middle of the screen, as a Mac's Spotlight: a pill with nothing round it, and under it, once something is typed, the rows
 * of the bar's search (useSearch.tsx). The best one is written on after the text, with its icon at the end. Enter runs the selected row and
 * closes the search at once, Ctrl+Enter its second action, Shift+Enter starts a new copy of an app and Ctrl+Shift+Enter starts it as
 * administrator; Esc takes the text away first, then the search. `onRows` tells its frame (BarPanel.tsx) how tall the rows are, and
 * `room` how much of them shows.
 */
export function Spotlight({ room, onRows, onFail }: { room: number; onRows: (h: number) => void; onFail: (text: string) => void }) {
  const { query, type, hits, sel, hover, list, run, onKey, outcome, undo, thinking } = useSearch();
  const field = useRef<HTMLInputElement>(null);
  const rows = useRef<HTMLDivElement>(null);
  const text = query.trim(), hit = hits[sel];
  const says = thinking ? t("Ask denkt nach…") : (outcome?.error ?? outcome?.done);

  useLayoutEffect(() => field.current?.focus({ preventScroll: true }), []);
  useLayoutEffect(() => {
    const el = rows.current;
    if (!el) return onRows(0);
    const measure = () => onRows(el.offsetHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [!text, onRows]); // eslint-disable-line react-hooks/exhaustive-deps

  const go = (i: number, e: { ctrlKey: boolean; shiftKey: boolean }) => {
    const h = hits[i];
    if (h?.action.do !== "app") return void run(i, e.ctrlKey);
    closePanel();
    startApp(h.action.id, { admin: e.ctrlKey && e.shiftKey, fresh: e.shiftKey }).catch((code) => {
      if (code !== "cancelled") onFail(t(code === "not-found" ? "{name} ist nicht mehr installiert" : "{name} startet nicht", { name: h.title }));
    });
  };
  const keys = (e: KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Escape") {
      if (!query) return;
      e.preventDefault();
      return type("");
    }
    if (e.key === "Tab") return e.preventDefault();
    if (e.key !== "Enter" || !(e.target instanceof HTMLInputElement)) return e.key !== "Enter" && onKey(e);
    e.preventDefault();
    if (sel >= 0) go(sel, e);
  };

  return (
    <div className="flex h-full flex-col" onKeyDownCapture={keys}>
      <label className="flex shrink-0 cursor-text items-center gap-3 ps-[18px] pe-3.5" style={{ height: SPOTLIGHT_PILL }}>
        <MagnifyingGlass size={24} weight="bold" className="shrink-0 text-label-2" />
        <span className="relative h-full min-w-0 flex-1 overflow-hidden text-[22px] leading-[30px] tracking-[-0.01em]">
          <input
            ref={field}
            type="text"
            value={query}
            spellCheck={false}
            autoComplete="off"
            onChange={(e) => type(e.target.value)}
            placeholder={t("Suchen")}
            aria-label={t("Suchen")}
            role="combobox"
            aria-expanded={!!text}
            aria-controls="bar-search-results"
            aria-autocomplete="list"
            aria-activedescendant={sel >= 0 ? `bar-search-row-${sel}` : undefined}
            className="h-full w-full bg-transparent text-label outline-none placeholder:text-label-3"
          />
          {/* Right after the text, which an unseen copy of it measures: gone past the field's end once the text fills it. */}
          {hit && (
            <span aria-hidden className="pointer-events-none absolute inset-0 flex items-center whitespace-pre">
              <span className="invisible shrink-0">{query}</span>
              <span className="ms-1.5 min-w-0 truncate rounded-[7px] bg-fill-2 px-2 py-0.5 text-title text-label-2">— {hit.title}</span>
            </span>
          )}
        </span>
        {hit && <RowIcon icon={hit.icon} size={32} />}
      </label>
      {text && (
        <div className="min-h-0 overflow-y-auto border-t border-separator [scrollbar-color:var(--color-fill-3)_transparent] [scrollbar-width:thin]" style={{ maxHeight: room }}>
          <div ref={rows} className="p-2">
            <div ref={list} id="bar-search-results" role="listbox" aria-label={t("Suchergebnisse")}>
              {hits.map((h, i) => (
                <Row key={h.key} hit={h} index={i} selected={i === sel} onPick={(e) => go(i, e)} onHover={() => hover(i)} />
              ))}
            </div>
            {says && (
              <p role="status" className={`flex min-w-0 items-center gap-1.5 px-2 py-1.5 text-footnote ${outcome?.error ? "text-red" : "text-label-2"}`}>
                {outcome?.done && <Check size={13} weight="bold" className="shrink-0" />}
                {thinking && <Sparkle size={13} weight="bold" className="shrink-0" />}
                <span className="truncate">{says}</span>
                {outcome?.undo && (
                  <button type="button" className="pressable ms-auto shrink-0 font-medium text-accent hover:underline material:text-primary" onMouseDown={(e) => e.preventDefault()} onClick={() => void undo()}>
                    {t("Rückgängig")}
                  </button>
                )}
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/** Closes the search and gives the keyboard back to the app that had it. */
export function leaveSpotlight(): void {
  closePanel();
  void taskbar.release();
}
