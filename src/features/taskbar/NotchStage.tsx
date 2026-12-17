import { t } from "../../i18n";
import { nav } from "../../notch/nav";
import { noWinApis } from "../../platform/native";
import { settings } from "../../settings/store";
import { Group, Row, Switch } from "../../ui/controls";
import { Check, MusicNote } from "../../ui/iconset";
import { updateBehavior } from "../window/store";
import { useWallPicture } from "./BarStage";
import { monitorName, useMonitors } from "./ScreenMap";

/*
 * Settings → Taskbar → Notch, on top: the notch on the picked monitor, as the bar's page draws the bar. Its switch turns the notch on and
 * off (behavior.island, which needs the bar: without the bar the notch is all there is). On, the stage draws it where it hangs, a click
 * leading to its shape, and the page shows its look under it; off, it offers the notices the notch can still show.
 */

/** Opens one of the notch's pages at its section; the view switches to the notch's scope (SettingsView, nav subscription). */
const open = (section: string) => nav.set({ ...nav.get(), section });

/** The monitor the notch stands on (null: the main one), and how the stage names it: by name, or how it moves between monitors. */
function useWhere(): { monitor: string | null; label: string | null } {
  const d = settings.use().display;
  const monitors = useMonitors();
  if (d.monitorMode === "follow") return { monitor: null, label: t("Folgt dem Mauszeiger") };
  if (d.monitorMode === "all") return { monitor: null, label: t("Auf jedem Bildschirm") };
  const m = monitors.find((x) => x.name === d.monitor) ?? monitors.find((x) => x.primary);
  return { monitor: m && !m.primary ? m.name : null, label: m && monitors.length > 1 ? monitorName(monitors, m) : null };
}

export function NotchStage() {
  const s = settings.use();
  const where = useWhere();
  const picture = useWallPicture(where.monitor);
  // Without the bar, or off Windows, the notch cannot be turned off: it is the only way in.
  const switchable = !noWinApis && s.taskbar.enabled;
  const on = !switchable || s.behavior.island;
  // The controls stand at the edge the notch does not hang from, so they never cover it.
  const below = s.dock.edge !== "bottom" || s.display.idleStyle === "capsule";

  return (
    <section id="settings-taskbar-notch" className="flex flex-col gap-3">
      <div
        className={`relative flex h-[150px] shrink-0 overflow-hidden ${below ? "flex-col-reverse" : "flex-col"} rounded-[16px] bg-fill-2 bg-cover bg-center contours:bg-elevated material:rounded-[24px]`}
        style={picture ? { backgroundImage: `url("${picture}")` } : undefined}
      >
        <div className="relative z-10 flex flex-wrap items-center gap-1.5 p-3">
          <span className="flex h-8 items-center rounded-[10px] bg-elevated px-3 text-footnote font-semibold text-label material:rounded-full">{t("Notch")}</span>
          {on && where.label && (
            <span className="flex h-8 items-center gap-1.5 rounded-[10px] bg-elevated px-3 text-footnote text-label-2 material:rounded-full">
              <Check size={13} weight="bold" />
              {where.label}
            </span>
          )}
          {switchable && (
            <label className="ms-auto flex h-8 items-center gap-2 rounded-[10px] bg-elevated px-3 text-footnote font-semibold text-label material:rounded-full">
              {t("Notch zeigen")}
              <Switch label={t("Notch zeigen")} checked={s.behavior.island} onChange={(island) => updateBehavior(() => ({ island }))} />
            </label>
          )}
        </div>
        {on ? (
          <SampleNotch onOpen={() => open("notch-shape")} />
        ) : (
          <div className="m-auto rounded-[12px] bg-elevated px-4 py-2 text-footnote text-label">{t("Die Notch ist aus: nur die Leiste und ihr Bereich")}</div>
        )}
      </div>
      {!on && (
        <Group>
          <Row icon="notifications" label={t("Hinweise trotzdem zeigen")} hint={t("Lautstärke, Helligkeit, Mitteilungen und Erinnerungen erscheinen kurz in der Notch")}>
            <Switch label={t("Hinweise trotzdem zeigen")} checked={s.behavior.islandAlerts} onChange={(islandAlerts) => updateBehavior(() => ({ islandAlerts }))} />
          </Row>
        </Group>
      )}
    </section>
  );
}

/** The closed notch in its style, at the edge it hangs from, with a song and the time as samples; a click opens its look. */
function SampleNotch({ onOpen }: { onOpen: () => void }) {
  const { display, dock } = settings.use();
  const style = display.idleStyle;
  const edge = dock.edge;
  const side = edge === "left" || edge === "right";
  const place =
    style === "capsule"
      ? "top-12 left-1/2 -translate-x-1/2 rounded-full"
      : edge === "bottom"
        ? "bottom-0 left-1/2 -translate-x-1/2 rounded-t-[14px]"
        : edge === "left"
          ? "left-0 top-1/2 -translate-y-1/2 rounded-e-[14px]"
          : edge === "right"
            ? "right-0 top-1/2 -translate-y-1/2 rounded-s-[14px]"
            : "top-0 left-1/2 -translate-x-1/2 rounded-b-[14px]";
  if (style === "line")
    return (
      <button
        onClick={onOpen}
        aria-label={t("Form und Größe")}
        className={`absolute bg-white/90 outline-offset-4 outline-label focus-visible:outline-2 ${side ? "h-16 w-1" : "h-1 w-28"} ${place.replace(/rounded-\S+/, "rounded-full")}`}
      />
    );
  return (
    <button
      onClick={onOpen}
      aria-label={t("Form und Größe")}
      className={`absolute flex items-center gap-3 bg-black px-3.5 text-[11px] font-semibold text-white outline-offset-2 outline-label hover:ring-2 hover:ring-accent focus-visible:outline-2 ${side ? "h-24 w-8 flex-col justify-center px-0" : "h-8 w-48 justify-between"} ${place}`}
    >
      <MusicNote size={13} weight="fill" />
      <span className="tabular">{side ? "12" : "12:40"}</span>
    </button>
  );
}
