import { useEffect, useState } from "react";
import { t } from "../../i18n";
import { settings, updateSettings, type Settings } from "../../settings/store";
import { clocks } from "../clocks/store";
import { isZone } from "../clocks/zones";
import { SubSwitch, TextField } from "../../ui/controls";
import { setMusic } from "../now-playing/music";
import { shownIds } from "../usage/cards";
import type { PartId } from "../../notch/row/parts";
import { stockSymbol, variantOf } from "./model";
import { setTaskbar } from "./store";
import { clockHasSeconds, type Removable } from "./widgets";

/*
 * A widget's own options, under its versions in Settings → Taskbar → Screens (ScreensPage). Only the clock's switches are the bar's own;
 * the others are the closed notch's settings, as its parts page sets them.
 */

/** As on the closed notch's parts page: only these readings always show, so one of them stays on. */
const MAIN_READINGS = ["cpu", "ram", "gpu", "net"] as const;

/** What a widget shows nothing without, in the words of the notch's settings; false when it has it. `zoned`: Clocks has a zone. */
export const widgetNeeds = (s: Settings, zoned: boolean): Partial<Record<Removable, string | false>> => ({
  github: !s.github.user.trim() && t("Braucht deinen GitHub-Namen"),
  leetcode: !s.leetcode.user.trim() && t("Braucht deinen LeetCode-Namen"),
  script: !(s.notices.enabled && s.notices.cli) && t("Braucht Live-Mitteilungen und crest-notify"),
  calendar: !s.calendar.sources.length && t("Kein Kalender verbunden"),
  rings: !shownIds(s.aiUsage.order, s.usage).length && t("Keine Anbieter aktiv"),
  discord: !s.discord.clientId.trim() && t("Client-ID und Secret fehlen"),
  world: !zoned && t("Braucht eine Zeitzone in Uhren"),
  unread: !(s.notices.enabled && s.notices.windows) ? t("Braucht Live-Mitteilungen von Windows") : !s.taskbar.unread.length && t("Keine App gewählt"),
  screentime: !s.screenTime.on && t("Bildschirmzeit ist aus"),
  cloudflare: !s.cloudflare.zone && t("Braucht eine Zone in Verbindungen"),
});

/**
 * A widget's switches, nothing for one without. The clock's date is picked with its versions; its seconds only where the version drawn
 * has them (not Analog or Two time zones).
 */
export function WidgetOptions({ id }: { id: PartId }) {
  const s = settings.use();
  const readingsOn = MAIN_READINGS.filter((k) => s.closed.readings[k]).length;
  const zoned = isZone(clocks.use()[0]);
  const crypto = variantOf(s.taskbar.variants, "crypto");
  const switches =
    id === "clock" ? (
      clockHasSeconds(s.taskbar.variants, zoned) && <SubSwitch label={t("Sekunden")} checked={s.taskbar.clock.seconds} onChange={(seconds) => setTaskbar((cur) => ({ clock: { ...cur.clock, seconds } }))} />
    ) : id === "readings" ? (
      MAIN_READINGS.map((k) => (
        <SubSwitch
          key={k}
          label={k.toUpperCase()}
          checked={s.closed.readings[k]}
          onChange={(v) => (v || readingsOn > 1) && updateSettings((cur) => ({ closed: { ...cur.closed, readings: { ...cur.closed.readings, [k]: v } } }))}
        />
      ))
    ) : id === "title" ? (
      <>
        {/* Only the scrolling line sings: the other versions show title and artist. */}
        {variantOf(s.taskbar.variants, "title") === "text" && <SubSwitch label={t("Songtext")} checked={s.music.titleLyrics} onChange={(titleLyrics) => setMusic({ titleLyrics })} />}
        <SubSwitch label={t("Endlos scrollen")} checked={s.music.titleLoop} onChange={(titleLoop) => setMusic({ titleLoop })} />
      </>
    ) : null;
  const caption =
    id === "readings" || id === "title"
      ? t("Gilt auch für die Notch")
      : id === "crypto" && crypto !== "coin" && t(crypto === "stock" ? "Symbol wie bei Yahoo Finance, etwa VWCE.DE" : "Aus dem Depot");
  if (!switches && !caption) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2">
      {switches}
      {caption && <span className="ms-auto text-caption text-label-3">{caption}</span>}
    </div>
  );
}

/** The stock's Yahoo Finance symbol, saved once it is one (stockSymbol) at Enter or on leaving the field; red while it is not, and back to
 *  the saved one when left so. */
export function StockField({ value }: { value: string }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const symbol = stockSymbol(text);
  const save = () => (symbol ? setTaskbar({ stock: symbol }) : setText(value));
  return <TextField value={text} onChange={setText} onSubmit={save} onBlur={save} invalid={!symbol} placeholder="AAPL" width="w-28" />;
}
