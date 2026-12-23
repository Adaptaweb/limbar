import { type CSSProperties, type KeyboardEvent } from "react";
import { AnimatePresence } from "motion/react";
import { t } from "../../i18n";
import { fontEpoch } from "../../notch/row/measure";
import type { PartId } from "../../notch/row/parts";
import { settings, updateSettings, type Settings } from "../../settings/store";
import type { RowSymbol } from "../../ui/materialNames";
import { Segmented, Select } from "../../ui/controls";
import { liveSupport } from "../../notch/glass/live";
import { darkInk, useClosedInk } from "../themes/store";
import { effectiveBase } from "../convert/base";
import { BASES } from "../convert/rates";
import { barLook } from "./look";
import { RANGE_LABEL } from "./markets";
import { CRYPTO_COINS, MARKET_RANGES, variantOf, type SysId } from "./model";
import { SAMPLE_AT, SAMPLE_TIMER, sampleFeed } from "./sampleFeed";
import { statusPill } from "./statusModel";
import { setTaskbar } from "./store";
import { choiceLabel } from "./versionLabel";
import { StockField } from "./WidgetRows";
import { applyChoice, chosenChoice, pillWidget, previewInk, variantKey, widgetChoices, type WidgetChoice } from "./widgets";
import { widgetBody } from "./window/Widget";

/*
 * A widget as Settings → Taskbar → Screens shows it: how it looks on the bar, from sample data, and the versions to choose from. It only
 * saves, as the other Taskbar pages: the bar redraws on the settings.
 */

/** Each widget's row symbol under Material: the Material name of its partInfo icon, as the Content and Items lists draw it; the brand logos have none and keep a symbol of their own. */
export const SYMBOL: Record<PartId, RowSymbol> = {
  timer: "timer",
  discord: "record_voice_over",
  rings: "donut_large",
  title: "music_note",
  readings: "memory",
  equalizer: "graphic_eq",
  clock: "schedule",
  calendar: "calendar_today",
  script: "terminal",
  downloads: "download",
  weather: "partly_cloudy_day",
  disk: "storage",
  processes: "web_asset",
  battery: "battery_full",
  mic: "mic",
  stopwatch: "update",
  todo: "check_circle",
  note: "edit_square",
  progress: "speed",
  date: "looks_one",
  world: "public",
  currency: "swap_horiz",
  crypto: "show_chart",
  temps: "thermometer",
  bluetooth: "bluetooth",
  keepawake: "coffee",
  unread: "chat_bubble",
  screentime: "hourglass_top",
  timeline: "wb_twilight",
  wallpaper: "image",
};
/** Each Windows button's row symbol under Material: the Material glyph of its own icon (SysItems.tsx SYS_INFO). */
export const SYS_SYMBOL: Record<SysId, RowSymbol> = {
  search: "search",
  taskview: "content_copy",
  widgets: "grid_view",
  desktop: "desktop_windows",
  input: "translate",
  privacy: "mic",
  recycle: "delete",
  theme: "dark_mode",
  keyboard: "keyboard",
  notifications: "notifications",
  dnd: "notifications_off",
  recent: "file_copy",
  searchbox: "auto_awesome",
  deskicons: "apps",
  eject: "eject",
  hotspot: "wifi_tethering",
};

/**
 * A widget's previews: one alone, or its versions as a radio group, the saved one checked; the arrows move and pick. Downloads shows
 * itself during a download and with none, captioned (issue 72): between downloads the bar draws only its dimmed icon.
 */
export function Versions({ id, s, zones }: { id: PartId; s: Settings; zones: readonly string[] }) {
  fontEpoch.use();
  const choices = widgetChoices(id, zones.length > 0);
  const chosen = chosenChoice(id, s.taskbar.variants, s.taskbar.clock.date, zones.length > 0);
  if (choices.length === 1)
    return (
      <div className="flex flex-wrap gap-3 p-3">
        {id === "downloads" ? (
          [false, true].map((idle) => (
            <div key={String(idle)} className="flex flex-col items-center gap-1">
              <Preview id={id} choice={choices[0]} s={s} zones={zones} idle={idle} />
              <span className="px-1.5 pb-1 text-caption text-label-2">{t(idle ? "Kein Download" : "Während eines Downloads")}</span>
            </div>
          ))
        ) : (
          <Preview id={id} choice={choices[0]} s={s} zones={zones} />
        )}
      </div>
    );
  // Decision 17: a pick that changes nothing saved writes nothing; the version shown may differ from the saved one (applyChoice).
  const pick = (i: number) => {
    const p = applyChoice(settings.get().taskbar, id, choices[i]);
    if (Object.keys(p).length) setTaskbar(p);
  };
  const onKey = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const j = variantKey(e.key, i, choices.length, document.documentElement.dir === "rtl");
    if (j === undefined) return;
    e.preventDefault();
    (e.currentTarget.parentElement?.children[j] as HTMLElement | undefined)?.focus();
    pick(j);
  };
  const radios = (
    <div role="radiogroup" aria-label={t("Version")} className="flex flex-wrap gap-3 p-3">
      {choices.map((c, i) => (
        <button
          key={i}
          role="radio"
          aria-checked={i === chosen}
          tabIndex={i === chosen ? 0 : -1}
          onClick={() => pick(i)}
          onKeyDown={(e) => onKey(e, i)}
          // The ring marks the version chosen, an outline outside it the focus, which lands on that same version. Under Material a
          // radio card as StyleCards draws it: the chosen one tonal with a primary ring, the others lit by a state layer on hover.
          className={`flex flex-col items-center gap-1 rounded-[10px] outline-offset-2 outline-label-2 focus-visible:outline-2 material:rounded-[16px] material:p-1 ${
            i === chosen ? "ring-2 ring-accent material:bg-secondary-container material:ring-primary" : "material:hover:bg-fill-2"
          }`}
        >
          <Preview id={id} choice={c} s={s} zones={zones} />
          <span className={`px-1.5 pb-1 text-caption ${i === chosen ? "text-label material:text-on-secondary-container" : "text-label-2"}`}>{choiceLabel(c)}</span>
        </button>
      ))}
    </div>
  );
  return id === "crypto" ? (
    <>
      {radios}
      <MarketOptions s={s} />
    </>
  ) : (
    radios
  );
}

/**
 * Under the crypto widget's versions: the coin of the Coin version with the currency it is priced in, or the stock of the Stock version (both
 * also in its row in Items), and the range every version's line and change span.
 */
function MarketOptions({ s }: { s: Settings }) {
  const v = variantOf(s.taskbar.variants, "crypto");
  return (
    <div className="flex flex-wrap items-center gap-3 px-3 pb-3">
      {v === "coin" && <Select value={s.taskbar.coin} options={CRYPTO_COINS.map((c) => ({ value: c, label: c }))} onChange={(coin) => setTaskbar({ coin })} width="w-24" />}
      {v === "coin" && (
        <label className="flex items-center gap-2 text-caption text-label-2">
          {t("Basiswährung")}
          <Select value={effectiveBase(s.trading.base)} options={BASES.map((b) => ({ value: b, label: b }))} onChange={(base) => updateSettings({ trading: { base } })} width="w-24" />
        </label>
      )}
      {v === "stock" && <StockField value={s.taskbar.stock} />}
      <Segmented
        id="market-range"
        label={t("Zeitspanne")}
        size="sm"
        value={s.taskbar.marketRange}
        onChange={(marketRange) => setTaskbar({ marketRange })}
        options={MARKET_RANGES.map((r) => ({ value: r, label: t(RANGE_LABEL[r]) }))}
      />
    </div>
  );
}

/**
 * One version on the bar's surface, as the bar draws it (decision 16): the bar's ink (previewInk: Dark's under Liquid Glass +, the
 * closed notch's with Background Notch, the theme's otherwise) on the surface's colour; 44 px tall, at scale 1, on the pill where the bar has one. Sample data only: the equalizer rests (paused),
 * the timer is SAMPLE_TIMER and the clocks show SAMPLE_AT, so the page never starts the audio capture, reads the real timer or ticks.
 * `idle` takes the downloads out of the sample, so Downloads draws its dimmed icon as the bar does with none.
 */
/** A preview's ground: the bar's colour read through the ink's own tokens, Dark's surface under Liquid Glass +, so white text stays on dark. */
export function usePreviewSurface({ taskbar }: Settings): CSSProperties {
  const closed = useClosedInk(undefined);
  const supported = liveSupport.use()?.supported === true;
  const ink = previewInk(barLook(taskbar, supported), taskbar.surface, closed, darkInk());
  return { ...ink, background: taskbar.surface === "notch" ? "var(--notch-closed)" : "var(--color-notch)" };
}

type Sample = { id: PartId; choice: WidgetChoice; s: Settings; zones: readonly string[]; idle?: boolean };

function Preview(props: Sample) {
  return (
    // Hidden from screen readers: a radio is named by its version, not by the sample's figures. Left to right, as the bar's ink is.
    <span aria-hidden dir="ltr" className="flex h-11 items-center rounded-[10px] px-2 material:rounded-[12px]" style={usePreviewSurface(props.s)}>
      <SampleFace {...props} />
    </span>
  );
}

/** The version alone, without the surface under it: the sample bar (BarStage) has its own. */
export function SampleFace({ id, choice, s, zones, idle }: Sample) {
  const { taskbar, units, music } = s;
  // The network's line draws download and upload, so its sample has them with NET off for the notch too.
  const feed = sampleFeed(choice.variant === "net" ? { ...s.closed.readings, net: true } : s.closed.readings);
  const { node, width } = widgetBody(id, {
    feed: idle ? { ...feed, downloads: [] } : feed,
    paused: true,
    hovered: false,
    clock: { ...taskbar.clock, date: choice.date ?? taskbar.clock.date },
    clockFace: taskbar.clockFace,
    h12: units.clock === "12",
    titleLoop: music.titleLoop,
    timerRunning: true,
    timerDuration: SAMPLE_TIMER.duration,
    variants: choice.variant ? { [id]: choice.variant } : {},
    zones,
    at: SAMPLE_AT,
    sample: true,
  });
  const pill = pillWidget(id, taskbar.shape === "tiles") ? statusPill(44) : null;
  return (
    <span className={pill ? "flex items-center rounded-full bg-fill-2" : "flex"} style={pill ? { height: pill.height, paddingInline: pill.pad } : undefined}>
      <span className="grid h-[30px] overflow-clip" style={{ width }}>
        <AnimatePresence initial={false}>{node}</AnimatePresence>
      </span>
    </span>
  );
}
