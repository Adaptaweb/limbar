import { useLayoutEffect, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { MagnifyingGlass, PushPin, X, type Icon } from "../../../ui/iconset";
import { t } from "../../../i18n";
import { clipboard, useClipboard, type ClipItem } from "../../../platform/clipboard";
import { clipLine, findClips, newestClip } from "../../clipboard/find";
import { CLIP_ICONS, clipKind, relative, useNow, useWholeText } from "../../clipboard/shared";
import { usePresenting } from "../../privacy/store";
import { closePanel } from "../panel";
import { SPOTLIGHT_PILL } from "../spotlight";

/**
 * The clipboard in the middle of the screen, which Win+V opens in place of Windows' history: a field over the copies, the pinned ones
 * first. Typing finds a copy by any of its text. Enter or a click pastes the selected one into the app that had the keyboard, Ctrl+Enter
 * only copies it, Ctrl+P pins it or lets go of it, Delete takes it away (a pinned one only by its button); Esc takes the text away first,
 * then the panel. Presentation mode shows what kind each copy is and nothing of it. `room` and `onRows` as in Spotlight.tsx.
 */
export function ClipPanel({ room, onRows, onFail }: { room: number; onRows: (h: number) => void; onFail: (text: string) => void }) {
  const all = useClipboard();
  const hidden = usePresenting();
  const now = useNow(30_000);
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const whole = useWholeText(hidden ? "" : query);
  const field = useRef<HTMLInputElement>(null);
  const rows = useRef<HTMLDivElement>(null);
  // Presentation mode finds nothing by its text: what is left over would tell what a hidden copy says.
  const items = hidden ? findClips(all, "", whole, clipKind) : findClips(all, query, whole, clipKind);
  const at = items.findIndex((i) => i.id === picked);
  const sel = at >= 0 ? at : newestClip(items);
  const pins = items.filter((i) => i.pinned).length;

  useLayoutEffect(() => field.current?.focus({ preventScroll: true }), []);
  useLayoutEffect(() => {
    const el = rows.current;
    if (!el) return;
    const measure = () => onRows(el.offsetHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [onRows]);
  const selected = items[sel]?.id;
  useEffect(() => {
    rows.current?.querySelector(`[data-row="${sel}"]`)?.scrollIntoView({ block: "nearest" });
  }, [sel, selected]);

  const type = (v: string) => {
    setQuery(v);
    setPicked(null);
    setError(null);
  };
  const take = (item: ClipItem | undefined, onlyCopy: boolean) => {
    if (!item) return;
    closePanel();
    (onlyCopy ? clipboard.copy(item.id) : clipboard.paste(item.id)).catch(() => onFail(t("Diese Kopie ist nicht mehr da")));
  };
  const pin = (item: ClipItem | undefined) => {
    if (!item) return;
    setPicked(item.id);
    setError(null);
    clipboard.pin(item.id, !item.pinned).catch((code) => {
      if (code === "full") setError(t("Höchstens 50 Kopien lassen sich anheften"));
      else if (code !== "gone") setError(t("Nicht gespeichert: Nach einem Neustart von Crest ist es wie vorher"));
    });
  };
  const remove = (item: ClipItem) => {
    // The next row takes the selection, so one Delete after another works down the list.
    if (item.id === selected) setPicked((items[sel + 1] ?? items[sel - 1])?.id ?? null);
    clipboard.remove(item.id);
  };

  const keys = (e: KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    const item = items[sel];
    if (e.key === "Escape") {
      if (!query) return;
      type("");
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      const next = items[Math.min(items.length - 1, Math.max(0, sel + (e.key === "ArrowDown" ? 1 : -1)))];
      if (next) setPicked(next.id);
    } else if (e.key === "Enter") take(item, e.ctrlKey);
    else if (e.ctrlKey && !e.altKey && e.key.toLowerCase() === "p") pin(item);
    else if (e.key === "Delete") {
      // Inside the text it is the field's own key.
      if (field.current && (field.current.selectionStart !== query.length || field.current.selectionEnd !== query.length)) return;
      if (item && !item.pinned) remove(item);
    } else if (e.key !== "Tab") return;
    e.preventDefault();
  };

  return (
    <div className="flex h-full flex-col" onKeyDownCapture={keys}>
      <label className="flex shrink-0 cursor-text items-center gap-3 ps-[18px] pe-3.5" style={{ height: SPOTLIGHT_PILL }}>
        <MagnifyingGlass size={24} weight="bold" className="shrink-0 text-label-2" />
        <input
          ref={field}
          type="text"
          value={query}
          spellCheck={false}
          autoComplete="off"
          onChange={(e) => type(e.target.value)}
          placeholder={t("Kopien durchsuchen")}
          aria-label={t("Kopien durchsuchen")}
          role="combobox"
          aria-expanded
          aria-controls="bar-clips"
          aria-autocomplete="list"
          aria-activedescendant={sel >= 0 ? `bar-clip-${sel}` : undefined}
          className="h-full min-w-0 flex-1 bg-transparent text-[22px] leading-[30px] tracking-[-0.01em] text-label outline-none placeholder:text-label-3"
        />
      </label>
      <div className="min-h-0 overflow-y-auto border-t border-separator [scrollbar-color:var(--color-fill-3)_transparent] [scrollbar-width:thin]" style={{ maxHeight: room }}>
        <div ref={rows} className="p-2">
          {error && <p role="alert" className="px-2 py-1.5 text-footnote text-red">{error}</p>}
          {!items.length && (
            <div className="flex flex-col items-center gap-0.5 py-8 text-center">
              <span className="text-body text-label-2">{all.length ? t("Keine Treffer") : t("Noch nichts kopiert")}</span>
              {!all.length && <span className="text-caption text-label-3">{t("Text, Links, Bilder und Dateien erscheinen hier")}</span>}
            </div>
          )}
          <div id="bar-clips" role="listbox" aria-label={t("Zwischenablage")}>
            {items.map((item, i) => (
              <div key={item.id} role="presentation">
                {pins > 0 && (i === 0 || i === pins) && <p className="px-2 pt-1.5 pb-1 text-caption font-medium text-label-3">{i < pins ? t("Angeheftete Kopien") : t("Zuletzt kopiert")}</p>}
                <ClipRow item={item} index={i} now={now} hidden={hidden} selected={i === sel} onHover={() => setPicked(item.id)} onPick={(e) => take(item, e.ctrlKey)} onPin={() => pin(item)} onRemove={() => remove(item)} />
              </div>
            ))}
          </div>
          {items.length > 0 && <p className="px-2 pt-2 pb-0.5 text-caption text-label-3">{t("Enter fügt ein · Strg+P heftet an · Entf löscht")}</p>}
        </div>
      </div>
    </div>
  );
}

function ClipRow({ item, index, now, hidden, selected, onHover, onPick, onPin, onRemove }: { item: ClipItem; index: number; now: number; hidden: boolean; selected: boolean; onHover: () => void; onPick: (e: { ctrlKey: boolean }) => void; onPin: () => void; onRemove: () => void }) {
  const Glyph = CLIP_ICONS[item.kind];
  const kind = clipKind(item.kind);
  const title = hidden ? t("Ausgeblendet") : clipLine(item) || kind;
  return (
    <div
      role="option"
      id={`bar-clip-${index}`}
      aria-selected={selected}
      data-row={index}
      // The field keeps the keyboard.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onPick}
      onPointerMove={() => selected || onHover()}
      className={`flex w-full cursor-default items-center gap-2.5 rounded-[8px] px-2 py-1.5 ${selected ? "bg-fill-2" : ""}`}
    >
      {item.thumbnail && !hidden ? (
        <img src={item.thumbnail} alt="" draggable={false} className="h-9 w-12 shrink-0 rounded-[5px] object-cover" />
      ) : (
        <span className="flex h-9 w-12 shrink-0 items-center justify-center rounded-[7px] bg-fill-2 text-label-2">
          <Glyph size={18} weight="bold" />
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span dir="auto" className="block truncate text-footnote text-label">{title}</span>
        <span className="block truncate text-caption text-label-3">{`${kind} · ${relative(item.copiedAt, now)}`}</span>
      </span>
      {(selected || item.pinned) && <RowButton label={item.pinned ? t("Nicht mehr anheften") : t("Anheften")} icon={PushPin} on={item.pinned} onClick={onPin} />}
      {selected && <RowButton label={t("Entfernen")} icon={X} onClick={onRemove} />}
    </div>
  );
}

function RowButton({ label, icon: I, on = false, onClick }: { label: string; icon: Icon; on?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      tabIndex={-1}
      aria-label={label}
      title={label}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className={`pressable flex size-7 shrink-0 items-center justify-center rounded-full hover:bg-fill-3 ${on ? "text-accent material:text-primary" : "text-label-2 hover:text-label"}`}
    >
      <I size={15} weight={on ? "fill" : "bold"} />
    </button>
  );
}
