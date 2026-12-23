import { Check, Clock, Sparkle, X } from "../../../ui/iconset";
import { Button, TextField } from "../../../ui/controls";
import { t } from "../../../i18n";
import { noWinApis } from "../../../platform/native";
import { updateSettings } from "../../../settings/store";
import { SPOTLIGHT_KEY, label } from "../../window/hotkeys";
import { closePanel } from "../panel";
import { AI_SETTINGS } from "../search/model";
import { runAction } from "../search/run";
import { SearchGlow } from "./SearchGlow";
import { Row, useSearch } from "./useSearch";

/**
 * The search box's panel: the rows for the text over the field, the best first (search/model.ts arrange), Enter, Run or a click runs
 * the selected one (search/run.ts), Ctrl+Enter its second action. Fixed in size, so it never jumps while the text changes; with no
 * text, what was run lately and examples to try, as lumabar's. What a setting changed shows under the field, with Rückgängig.
 */
export function SearchPanel() {
  const { s, engine, query, type, hits, sel, hover, list, run, onKey, outcome, show, undo, thinking, askOn, recent, picture } = useSearch();
  const tries = ["12*8.5", "100 usd to eur", "time in tokyo", t("Wetter"), `${t("Lautstärke")} 30`, `${t("Höhe")} 44`];
  return (
    <div className="relative flex h-full flex-col gap-2 p-3" onKeyDownCapture={onKey}>
      <button
        type="button"
        aria-label={t("Schließen")}
        className="pressable absolute top-2.5 right-2.5 z-10 flex h-7 w-7 items-center justify-center rounded-full text-label-3 hover:bg-fill-2 hover:text-label"
        onMouseDown={(e) => e.preventDefault()}
        onClick={closePanel}
      >
        <X size={14} weight="bold" />
      </button>
      <div ref={list} id="bar-search-results" role="listbox" aria-label={t("Suchergebnisse")} className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1">
        {query.trim() ? (
          <>
            {picture && (
              <img src={picture} alt="" draggable={false} className="mb-2 h-36 w-full rounded-[10px] bg-fill-2 object-contain" />
            )}
            {hits.map((h, i) => (
              <Row
                key={h.key}
                hit={h}
                index={i}
                selected={i === sel}
                onPick={() => void run(i)}
                onHover={() => hover(i)}
              />
            ))}
          </>
        ) : (
          <div className="flex flex-col gap-2 p-1">
            {recent.length > 0 && (
              <>
                <p className="pe-8 text-caption text-label-3">{t("Zuletzt gefragt")}</p>
                <div className="-mx-1 mb-1 flex flex-col">
                  {recent.map((r) => (
                    <button
                      key={r.text}
                      type="button"
                      className="pressable flex items-center gap-2.5 rounded-[8px] px-2 py-1.5 text-left hover:bg-fill-2"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => type(r.text)}
                    >
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[7px] bg-fill-2 text-label-2">
                        <Clock size={14} weight="bold" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-footnote text-label">{r.text}</span>
                        {r.ai && <span className="block truncate text-caption text-label-3">{t("Mit KI")}</span>}
                      </span>
                    </button>
                  ))}
                </div>
              </>
            )}
            {!askOn && (
              // Capisci needs a provider set up in Ask: this takes to its page, where the API key goes.
              <button
                type="button"
                className="pressable mb-1 flex items-center gap-2.5 rounded-[10px] bg-fill-2 p-2.5 text-left"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => void runAction(AI_SETTINGS, engine).then(show)}
              >
                <Sparkle size={18} weight="fill" className="shrink-0 text-accent material:text-primary" />
                <span className="min-w-0 flex-1">
                  <span className="block text-footnote font-medium text-label">{t("KI einschalten")}</span>
                  <span className="block text-caption text-label-3">{t("Versteht Sätze in jeder Sprache: Anbieter und API-Schlüssel wählen")}</span>
                </span>
              </button>
            )}
            <p className="text-caption text-label-3">{t("Probier")}</p>
            <div className="flex flex-wrap gap-1.5">
              {tries.map((x) => (
                <button key={x} type="button" className="pressable rounded-full bg-fill-2 px-2.5 py-1 text-caption text-label-2" onMouseDown={(e) => e.preventDefault()} onClick={() => type(x)}>
                  {x}
                </button>
              ))}
            </div>
            {!noWinApis && <ShortcutLine keys={s.behavior.hotkeys.search} />}
          </div>
        )}
      </div>
      <div className="relative flex flex-col gap-2 overflow-clip rounded-[14px] bg-fill-2 p-2.5">
        {/* Under the field and the footer, which come after it and so draw above it. */}
        {s.taskbar.searchGlow && <SearchGlow />}
        <div className="relative flex items-center gap-2">
          <Sparkle size={14} weight="fill" className="shrink-0 text-accent material:text-primary" />
          <TextField
          value={query}
          onChange={type}
          placeholder={t("Apps, Dateien, Widgets, Rechnungen, oder sag Crest, was es tun soll")}
          width="flex-1"
          autoFocus
          invalid={!!outcome?.error}
          list={{ id: "bar-search-results", active: sel >= 0 ? `bar-search-row-${sel}` : undefined }}
        />
        </div>
        <div className="relative flex items-center gap-2 ps-[22px]">
          <span className="min-w-0 flex-1 truncate text-caption text-label-3">{t("In jeder Sprache schreiben")}</span>
          {/* The field keeps the keyboard when Run is clicked. */}
          <span onMouseDown={(e) => e.preventDefault()}>
            <Button primary disabled={sel < 0} onClick={() => void run(sel)}>
              {t("Ausführen")}
            </Button>
          </span>
        </div>
      </div>
      <p role="status" className={`flex h-4 min-w-0 items-center gap-1.5 text-caption ${outcome?.error ? "text-red" : "text-label-3"}`}>
        {outcome?.done && <Check size={12} weight="bold" className="shrink-0" />}
        {thinking && <Sparkle size={12} weight="bold" className="shrink-0" />}
        <span className="truncate">{thinking ? t("Ask denkt nach…") : (outcome?.error ?? outcome?.done ?? "")}</span>
        {outcome?.undo && (
          <button type="button" className="pressable ml-auto shrink-0 font-medium text-accent hover:underline material:text-primary" onMouseDown={(e) => e.preventDefault()} onClick={() => void undo()}>
            {t("Rückgängig")}
          </button>
        )}
      </p>
    </div>
  );
}

/** The search's own key: the one that opens it from any app, or the offer of the usual one. */
function ShortcutLine({ keys }: { keys: string }) {
  if (keys) return <p className="text-caption text-label-3">{t("{keys} öffnet diese Suche aus jeder App", { keys: label(keys) })}</p>;
  return (
    <div className="flex items-center gap-2">
      <p className="min-w-0 flex-1 text-caption text-label-3">{t("Öffne diese Suche aus jeder App mit {keys}", { keys: label(SPOTLIGHT_KEY) })}</p>
      <button
        type="button"
        className="pressable shrink-0 text-caption font-medium text-accent hover:underline material:text-primary"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => updateSettings((cur) => ({ behavior: { ...cur.behavior, hotkeys: { ...cur.behavior.hotkeys, search: SPOTLIGHT_KEY } } }))}
      >
        {t("Einschalten")}
      </button>
    </div>
  );
}
