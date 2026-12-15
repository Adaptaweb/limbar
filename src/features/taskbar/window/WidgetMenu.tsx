import { t } from "../../../i18n";
import type { PartId } from "../../../notch/row/parts";
import { MAX_LAPS, idle } from "../../timer/stopwatch";
import { stopwatch, stopwatchActions, timerTab } from "../../timer/store";
import { nextTask } from "../../todos/model";
import { todoActions, todos } from "../../todos/store";
import { settings } from "../../../settings/store";
import { clocks } from "../../clocks/store";
import { normalizeZones } from "../../clocks/zones";
import { itemName } from "../itemName";
import { monitorName, useMonitors } from "../ScreenMap";
import { screenOn, withMoved } from "../screens";
import { barScreen, openBarSettings, setBarZones, setTaskbar } from "../store";
import { choiceLabel } from "../versionLabel";
import { applyChoice, chosenChoice, isWidget, removeWidget, widgetChoices, type Removable } from "../widgets";
import { Line, Row } from "./BarMenu";
import { AwakeRows } from "./ProductivityFaces";
import { UnreadRows } from "./UnreadFaces";
import { WallpaperRows } from "./WallpaperFace";

/** Where a widget's settings are, when that is not its own panel on the bar's page: the section that has its account, its place or its sources. */
const SECTION: Partial<Record<Removable, string>> = {
  timer: "timer", stopwatch: "timer", discord: "discord", rings: "usage", github: "github", leetcode: "leetcode", calendar: "calendar", weather: "weather",
  todo: "todos", revenue: "stripe", cloudflare: "cloudflare", wallpaper: "taskbar-wallpapers",
};

/**
 * The rows every item's menu ends with: its versions and its options, then the other monitors' bars to move it to, and off this bar.
 * `versions` turns the menu into the list of them (VersionMenu).
 */
export function ItemRows({ id, close, versions }: { id: Removable; close: () => void; versions: () => void }) {
  const cur = settings.use().taskbar;
  const screen = barScreen.use();
  const monitors = useMonitors();
  const zoned = normalizeZones(clocks.use()).length > 0;
  const others = monitors.filter((m) => (m.primary ? screen !== null : m.name !== screen && screenOn(cur, m.name)));
  const several = isWidget(id) && widgetChoices(id, zoned).length > 1;
  const optioned = isWidget(id) || id === "status";
  return (
    <>
      {several && <Row label={t("Version ändern …")} onClick={versions} />}
      {optioned && (
        <Row
          label={t("Optionen von {name} …", { name: itemName(id) })}
          onClick={() => {
            close();
            void openBarSettings(SECTION[id] ?? `taskbar-item-${id}`).catch(() => {});
          }}
        />
      )}
      {(several || optioned) && <Line />}
      {others.map((m) => (
        <Row
          key={m.name}
          label={t("Verschieben nach: {name}", { name: monitorName(monitors, m) })}
          onClick={() => {
            close();
            setTaskbar((now) => withMoved(now, id, screen, m.primary ? null : m.name));
          }}
        />
      ))}
      <Row
        label={t("Von dieser Leiste entfernen")}
        onClick={() => {
          close();
          setBarZones((zones) => removeWidget(zones, id));
        }}
      />
    </>
  );
}

/** A widget's versions, the one the bars draw checked; a click picks one and leaves the menu open, so the bar shows it at once. */
export function VersionMenu({ id }: { id: PartId }) {
  const cur = settings.use().taskbar;
  const zoned = normalizeZones(clocks.use()).length > 0;
  const chosen = chosenChoice(id, cur.variants, cur.clock.date, zoned);
  return widgetChoices(id, zoned).map((c, i) => <Row key={i} label={choiceLabel(c)} checked={i === chosen} onClick={() => setTaskbar((now) => applyChoice(now, id, c))} />);
}

/**
 * The right-click menu of an item of the bar: a widget's own rows, if it has any, a line, then those of every item (ItemRows). The
 * song title's row opens Now Playing, which its round version, whose whole face plays and pauses, has no other click for; on the main
 * bar the clock's Time and weather and the date's week open Weather, the keyboard's way to what a click on their weather opens. Keep
 * awake, Unread and the wallpaper bring rows of their own.
 */
export function ItemMenu({ id, close, openTool, versions }: { id: Removable; close: () => void; openTool: (tool: string) => void; versions: () => void }) {
  const opens = id === "title" ? { tool: "media", name: t("Wiedergabe") } : id === "clock" || id === "date" ? { tool: "weather", name: t("Wetter") } : null;
  return (
    <>
      {opens && (
        <>
          <Row
            label={t("{name} öffnen", { name: opens.name })}
            onClick={() => {
              close();
              openTool(opens.tool);
            }}
          />
          <div className="h-px bg-separator my-1" />
        </>
      )}
      {id === "stopwatch" && <StopwatchRows close={close} openTool={openTool} />}
      {id === "todo" && <TodoRow close={close} />}
      {id === "keepawake" && <AwakeRows close={close} openTool={openTool} />}
      {id === "unread" && <UnreadRows close={close} openTool={openTool} />}
      {id === "wallpaper" && <WallpaperRows close={close} openTool={openTool} />}
      <ItemRows id={id} close={close} versions={versions} />
    </>
  );
}

/** Lap while it runs, Reset once it has counted, and Show laps, which opens the Timer's stopwatch over the widget. */
function StopwatchRows({ close, openTool }: { close: () => void; openTool: (tool: string) => void }) {
  const s = stopwatch.use();
  const run = (action: () => void) => () => {
    close();
    action();
  };
  return (
    <>
      <Row label={t("Runde")} disabled={s.startedAt === null || s.laps.length >= MAX_LAPS} onClick={run(stopwatchActions.lap)} />
      <Row label={t("Zurücksetzen")} disabled={idle(s)} onClick={run(stopwatchActions.reset)} />
      <Row
        label={t("Runden anzeigen")}
        onClick={run(() => {
          timerTab.set("stopwatch");
          openTool("timer");
        })}
      />
      <div className="h-px bg-separator my-1" />
    </>
  );
}

/** Done for the task the widget shows, the open project's next one. */
function TodoRow({ close }: { close: () => void }) {
  const { tasks, active } = todos.use();
  const next = nextTask(tasks, active);
  return (
    <>
      <Row
        label={t("Erledigt")}
        disabled={!next}
        onClick={() => {
          close();
          if (next) todoActions.done(next.id);
        }}
      />
      <div className="h-px bg-separator my-1" />
    </>
  );
}
