import { APP_NAME } from "../../lib/brand";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { WarningCircle } from "../../ui/iconset";
import { design } from "../../design/design";
import { t } from "../../i18n";
import { update } from "../../lib/update";
import { liveSupport } from "../../notch/glass/live";
import { nav } from "../../notch/nav";
import { isNative } from "../../platform/native";
import { taskbar, type KeysStatus } from "../../platform/services";
import { settings } from "../../settings/store";
import { Button, Group, Row, Segmented, Select, Slider, Switch } from "../../ui/controls";
import type { RowSymbol } from "../../ui/materialNames";
import { HotkeyRow } from "../window/WindowSettings";
import { FavoriteList } from "../launcher/FavoriteList";
import { normalizeFavorites } from "../launcher/apps";
import { activeTheme, darkInk } from "../themes/store";
import { GlassFps, GlassSlider, WindowsBlockNote, useWindowsBlock } from "../themes/ThemeSettings";
import { ColorPicker } from "../themes/ColorPicker";
import { parseColor, toHex, WHITE } from "../themes/color";
import { barLook, barVeil, themeVeils } from "./look";
import { normalizeFolders } from "./folderModel";
import { fitIcon, HEIGHT, ICON, START_ICONS, TRANSPARENCY, WIDGET_SIZE, STATUS_STYLES, type BarSize, type AppsOn, type BarEdge, type BarShape, type Combine, type EmptyDouble, type MarkStyle, type MarkColor, type BarBorder, type BarShadow, type BarSpacing, type StartIcon, type StatusIcons, type StatusStyle } from "./model";
import { ownSize, sizeFor, withScreen, withSize } from "./screens";
import { barScreen, demoBarOffered, setTaskbar, startPart } from "./store";
import { PictureCards } from "./PictureCards";
import { StartLookSettings, StartLayoutSettings, StartPlaceRow } from "./StartLookSettings";
import { START_PARTS, type StartPart } from "./startParts";
import { StartPartCards, StartStage } from "./StartStage";
import { SwitcherSettings } from "./SwitcherSettings";
import { StartMark } from "./window/StartMark";

/*
 * Settings → Taskbar: the pages of Crest's bar, behind the settings window's Notch | Taskbar switch (SettingsView lists them). They
 * only save: the notch applies the bar's settings to Rust (store.ts) and the bar redraws on them.
 */

/** Whether the Taskbar settings show here: in the app always, in the browser only in the site's full-screen demo, which offers a bar of its own (src/dev/demoBar.tsx). */
export function useTaskbarShown(): boolean {
  const demo = demoBarOffered.use();
  return isNative || demo;
}

const SHAPE_LABEL: Record<BarShape, string> = { docked: "Angedockt", floating: "Schwebend", capsule: "Kapsel", tiles: "Kacheln" };
const COMBINE_LABEL: Record<Combine, string> = { always: "Immer", full: "Wenn die Taskleiste voll ist", never: "Nie" };
const EMPTY_DOUBLE_LABEL: Record<EmptyDouble, string> = { none: "Nichts", desktop: "Desktop anzeigen", taskmgr: "Task-Manager" };
const STATUS_STYLE_LABEL: Record<StatusStyle, string> = { apple: "iPhone und Mac", windows: "Windows 11", icons: "Crest-Symbole", cells: "Zellen" };
/** Stato's three glyphs in Taskbar → General, each with its own style. */
const STATUS_ICON_ROWS: [keyof StatusIcons, RowSymbol, string][] = [["net", "wifi", "WLAN"], ["sound", "volume_up", "Lautstärke"], ["battery", "battery_full", "Akku"]];
const APPS_ON_LABEL: Record<AppsOn, string> = { all: "Allen Taskleisten", main: "Haupttaskleiste und Taskleiste mit dem Fenster", own: "Taskleiste mit dem Fenster" };

/** The bar on or off, in Taskbar → General and in the first-run setup. */
export function TaskbarSwitch() {
  const enabled = settings.use().taskbar.enabled;
  // A Store package runs nothing as it is uninstalled, so nothing gives Windows' taskbar back then (taskbar/explorer.rs).
  const store = update.use().store;
  return (
    <Row
      icon="dock_to_bottom"
      label={t("Crest-Taskleiste")}
      hint={
        <>
          {t("Blendet die Windows-Taskleiste aus und zeigt die von Crest auf jedem Bildschirm. Ausgeschaltet oder wenn Crest endet, kommt die von Windows zurück")}
          {store && (
            <span className="mt-1 block">
              {t("Schalte die Leiste aus, bevor du Crest deinstallierst. Sonst kommt die Windows-Taskleiste erst bei der nächsten Anmeldung zurück, und blendet sie sich dann automatisch aus, schaltest du das in den Windows-Einstellungen unter Taskleiste aus")}
            </span>
          )}
        </>
      }
    >
      <Switch label={t("Crest-Taskleiste")} checked={enabled} onChange={(on) => setTaskbar({ enabled: on })} />
    </Row>
  );
}

/** Taskbar → All bars: what every bar shares, the bar's own switch first. */
export function AllBars() {
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,520px),1fr))] items-start gap-4">
      <div className="flex min-w-0 flex-col gap-4">
        <Group id="settings-taskbar">
          <TaskbarSwitch />
        </Group>
        <TaskbarGeneral />
      </div>
      <div className="flex min-w-0 flex-col gap-4">
        <TaskbarApps />
      </div>
    </div>
  );
}

/** All bars, Behavior: what a double click beside its buttons does, the Windows keys, and where the system icons it leaves out are. Hiding and the window animation are in Taskbar → Bar design (TaskbarHiding). */
function TaskbarGeneral() {
  const { enabled, emptyDouble, flashing, wheelVolume, allScreens, appsOn, clockAll, winKeys } = settings.use().taskbar;
  // The Store package cannot hand the Windows keys to the bar (Rust keys.rs): no switch there.
  const store = update.use().store;
  // Where the bar's Windows keys stand (Rust keys.rs), read as the page opens and followed as Rust applies them.
  const [keys, setKeys] = useState<KeysStatus>("off");
  useEffect(() => {
    void taskbar.keysStatus().then(setKeys, () => {});
    return taskbar.onKeys(setKeys);
  }, []);
  const keysNote =
    keys === "busy"
      ? t("Der Explorer startet neu …")
      : keys === "partial"
        ? t("Ein anderes Programm belegt einige dieser Tasten")
        : keys === "held"
          ? t("Windows gibt diese Tasten auf diesem PC nicht frei, sie bleiben bei Windows")
          : keys === "later"
            ? t("Windows behält diese Tasten bis zur nächsten Anmeldung, dann gehen sie an die Leiste")
            : keys === "failed"
              ? t("Crest konnte diese Tasten nicht übernehmen, sie bleiben bei Windows")
              : null;
  return (
    <Group id="settings-taskbar-behavior" title={t("Verhalten")}>
      {!store && (
        <Row
          icon="keyboard"
          label={t("Windows-Tasten auf der Leiste")}
          hint={
            <>
              {t("Win+1 bis Win+9 und Win+0 öffnen die Apps der Leiste, Win+T springt zu ihren Apps und Win+B zum Infobereich. Beim Ein- und Ausschalten startet der Windows-Explorer neu, offene Explorer-Fenster können sich dabei schließen")}
              {enabled && winKeys && keysNote && (
                <span className="mt-1 flex items-start gap-1 text-caution">
                  <WarningCircle aria-hidden size={12} weight="fill" className="mt-px shrink-0" />
                  {keysNote}
                </span>
              )}
            </>
          }
        >
          <Switch label={t("Windows-Tasten auf der Leiste")} checked={winKeys} onChange={(on) => setTaskbar({ winKeys: on })} />
        </Row>
      )}
      {allScreens && (
        <>
          <Row icon="apps" label={t("Apps anzeigen auf")}>
            <Select
              width="w-56"
              value={appsOn}
              options={(Object.keys(APPS_ON_LABEL) as AppsOn[]).map((v) => ({ value: v, label: t(APPS_ON_LABEL[v]) }))}
              onChange={(appsOn) => setTaskbar({ appsOn })}
            />
          </Row>
          <Row icon="schedule" label={t("Uhr auf allen Taskleisten")} hint={t("Auf Leisten ohne eigene Elemente")}>
            <Switch label={t("Uhr auf allen Taskleisten")} checked={clockAll} onChange={(on) => setTaskbar({ clockAll: on })} />
          </Row>
        </>
      )}
      <Row icon="notification_important" label={t("Blinkende Apps anzeigen")}>
        <Switch label={t("Blinkende Apps anzeigen")} checked={flashing} onChange={(on) => setTaskbar({ flashing: on })} />
      </Row>
      <Row icon="volume_up" label={<span className="whitespace-normal">{t("Mausrad ändert die Lautstärke")}</span>} hint={t("Über einer App ihre eigene, sonst die von Windows. Über Status immer")}>
        <Switch label={t("Mausrad ändert die Lautstärke")} checked={wheelVolume} onChange={(on) => setTaskbar({ wheelVolume: on })} />
      </Row>
      <Row icon="mouse" label={<span className="whitespace-normal">{t("Doppelklick auf eine freie Stelle")}</span>}>
        <Select
          width="w-44"
          value={emptyDouble}
          options={(Object.keys(EMPTY_DOUBLE_LABEL) as EmptyDouble[]).map((v) => ({ value: v, label: t(EMPTY_DOUBLE_LABEL[v]) }))}
          onChange={(emptyDouble) => setTaskbar({ emptyDouble })}
        />
      </Row>
      {/* A sentence, not a setting's name: it wraps instead of being cut. Width 0 under Material keeps it beside its icon, as the hints. */}
      <Row icon="keyboard" label={<span className="whitespace-normal roomy:block roomy:w-0 roomy:min-w-full">{t("Lautstärke, Netzwerk, Akku und Mitteilungen erreichst du mit Win+A und Win+N")}</span>} />
    </Group>
  );
}

/**
 * Taskbar → Bar design, Hiding and animation: whether the bar slides away when a window touches it, how, on which monitor, and the
 * window animation into its icons. The same on every bar.
 */
export function TaskbarHiding() {
  const { enabled, autoHide, activeScreenOnly, hideAlways, hideMotion, windowAnimation, shape, allScreens } = settings.use().taskbar;
  // Bars that stay up with auto-hide on (Rust front.rs `stays_up`), read as the page opens and when the switch changes.
  const [blocked, setBlocked] = useState(0);
  useEffect(() => void taskbar.slideBlocked().then(setBlocked, () => {}), [autoHide]);
  // Whether a docked bar can reserve its strip (Rust reserve.rs), read as the page opens and when shape or auto-hide change.
  const [reachable, setReachable] = useState(true);
  useEffect(() => void taskbar.reserveReachable().then(setReachable, () => {}), [autoHide, shape]);
  return (
    <Group id="settings-taskbar-hide" title={t("Ausblenden und Animation")}>
      <Row
        icon="visibility_off"
        label={t("Automatisch ausblenden")}
        hint={
          <>
            {t("Die Leiste gleitet weg, wenn ein Fenster sie berührt, zum Beispiel ein maximiertes, und kommt zurück, wenn der Zeiger ihren Bildschirmrand berührt")}
            {autoHide && blocked > 0 && (
              <span className="mt-1 flex items-start gap-1 text-caution">
                <WarningCircle aria-hidden size={12} weight="fill" className="mt-px shrink-0" />
                {t("Auf einem Bildschirm kann die Leiste nicht weggleiten: Dort endet der Arbeitsbereich vor dem Rand, oder dahinter liegt ein anderer Bildschirm")}
              </span>
            )}
            {enabled && shape === "docked" && !autoHide && !reachable && (
              <span className="mt-1 flex items-start gap-1 text-caution">
                <WarningCircle aria-hidden size={12} weight="fill" className="mt-px shrink-0" />
                {t("Ein anderes Programm steht an der Stelle der Windows-Taskleiste: Die angedockte Leiste reserviert keinen Platz, maximierte Fenster reichen unter sie")}
              </span>
            )}
          </>
        }
      >
        <Switch label={t("Automatisch ausblenden")} checked={autoHide} onChange={(on) => setTaskbar({ autoHide: on })} />
      </Row>
      {autoHide && (
        <Row icon="visibility_off" label={t("Immer ausblenden")} hint={t("Auch wenn kein Fenster die Leiste berührt; sie kommt mit dem Zeiger am Rand zurück")}>
          <Switch label={t("Immer ausblenden")} checked={hideAlways} onChange={(on) => setTaskbar({ hideAlways: on })} />
        </Row>
      )}
      {autoHide && allScreens && (
        <Row
          icon="desktop_windows"
          label={t("Nur auf dem Bildschirm, auf dem du arbeitest")}
          hint={t("Die Leiste gleitet nur auf dem Bildschirm der App im Vordergrund weg. Auf den anderen Bildschirmen bleibt sie, außer über einer App im Vollbild")}
        >
          <Switch label={t("Nur auf dem Bildschirm, auf dem du arbeitest")} checked={activeScreenOnly} onChange={(on) => setTaskbar({ activeScreenOnly: on })} />
        </Row>
      )}
      {autoHide && (
        <Row icon="blur_linear" label={t("Ausblenden und Einblenden")}>
          <Segmented
            id="taskbar-hide-motion"
            size="sm"
            label={t("Ausblenden und Einblenden")}
            value={hideMotion}
            onChange={(hideMotion) => setTaskbar({ hideMotion })}
            options={[
              { value: "slide", label: t("Gleiten") },
              { value: "fade", label: t("Gleiten und verblassen") },
            ]}
          />
        </Row>
      )}
      <Row
        icon="auto_awesome"
        label={t("Fensteranimation")}
        hint={t("Fenster, die du über die Leiste minimierst und wiederherstellst, schrumpfen in ihr Symbol und wachsen daraus")}
      >
        <Switch label={t("Fensteranimation")} checked={windowAnimation === "genie"} onChange={(on) => setTaskbar({ windowAnimation: on ? "genie" : "off" })} />
      </Row>
    </Group>
  );
}

/**
 * Taskbar → Apps and windows: whether the apps' buttons combine (Windows' "Combine taskbar buttons and hide labels"), the pinned apps
 * in the bar's order, and whether the app menu has End task. An app is pinned on the bar,
 * from its right-click menu; Windows' pinned apps replace the list from here (one that is not empty only on a second click within
 * 3 s), and an empty answer leaves it.
 */
function TaskbarApps() {
  const { pinned: saved, endTask, combine, middleClick, windowCount, allDesktops } = settings.use().taskbar;
  const pinned = saved ?? [];
  const [confirm, setConfirm] = useState(false);
  const [outcome, setOutcome] = useState<"none" | "failed" | null>(null);
  const [reading, setReading] = useState(false);

  useEffect(() => {
    if (!confirm) return;
    const id = window.setTimeout(() => setConfirm(false), 3000);
    return () => window.clearTimeout(id);
  }, [confirm]);

  const importPins = () => {
    setOutcome(null);
    if (pinned.length && !confirm) return setConfirm(true);
    setConfirm(false);
    setReading(true);
    void taskbar.importPins().then(
      (apps) => {
        const next = normalizeFavorites(apps);
        // Windows' pins as remembered too, so its next change is followed from these and not taken for the first read.
        if (next?.length) setTaskbar({ pinned: next, windowsPins: next.map((f) => f.id) });
        else setOutcome("none");
      },
      () => setOutcome("failed"),
    ).finally(() => setReading(false));
  };

  return (
    <Group id="settings-taskbar-apps" title={t("Apps und Fenster")}>
      <Row
        icon="label"
        label={<span className="whitespace-normal">{t("Schaltflächen zusammenfassen und Beschriftungen ausblenden")}</span>}
        hint={t("Nie: Jedes Fenster hat eine eigene Schaltfläche mit seinem Titel. Wenn die Taskleiste voll ist: so lange, bis der Platz fehlt")}
      >
        <Select
          width="w-56"
          value={combine}
          options={(Object.keys(COMBINE_LABEL) as Combine[]).map((c) => ({ value: c, label: t(COMBINE_LABEL[c]) }))}
          onChange={(combine) => setTaskbar({ combine })}
        />
      </Row>
      <Row icon="layers" label={t("Fenster aller Desktops zeigen")} hint={t("Ein Klick auf ein Fenster eines anderen Desktops wechselt dorthin")}>
        <Switch label={t("Fenster aller Desktops zeigen")} checked={allDesktops} onChange={(on) => setTaskbar({ allDesktops: on })} />
      </Row>
      <Row icon="keep" label={t("Angeheftete Apps")} hint={pinned.length ? t("Zum Sortieren ziehen") : t("Über Start, mit Rechtsklick auf eine App in der Taskleiste oder durch Ziehen auf die Taskleiste anheften")} />
      {pinned.length > 0 && <FavoriteList favorites={pinned} onChange={(next) => setTaskbar({ pinned: next })} />}
      {/* Long in some languages beside the button: the name wraps instead of being cut. */}
      <Row
        icon="file_open"
        label={<span className="whitespace-normal">{t("Apps der Windows-Taskleiste")}</span>}
        // A status, so the import's outcome is read out after the click.
        hint={
          <span role="status">
            {outcome === "none"
              ? t("Auf der Windows-Taskleiste ist keine App angeheftet")
              : outcome === "failed"
                ? t("Die Apps von Windows lassen sich gerade nicht lesen")
                : t("Ersetzt die angehefteten Apps durch die der Windows-Taskleiste")}
          </span>
        }
      >
        {/* One read at a time: a second click would start another import. */}
        <Button onClick={importPins} disabled={reading}>
          {/* Both texts in one cell: the button keeps the wider one's width, so the confirming click lands where the first did. */}
          <span className="grid text-center">
            <span className={`col-start-1 row-start-1 ${confirm ? "invisible" : ""}`} aria-hidden={confirm}>
              {t("Von Windows übernehmen")}
            </span>
            <span className={`col-start-1 row-start-1 ${confirm ? "" : "invisible"}`} aria-hidden={!confirm}>
              {t("Wirklich ersetzen?")}
            </span>
          </span>
        </Button>
      </Row>
      <Row icon="stop_circle" label={t("Task beenden im App-Menü")} hint={t("Beendet die App sofort, ohne zu speichern")}>
        <Switch label={t("Task beenden im App-Menü")} checked={endTask} onChange={(on) => setTaskbar({ endTask: on })} />
      </Row>
      <Row icon="mouse" label={t("Mittlere Maustaste")}>
        <Select
          width="w-44"
          value={middleClick}
          options={[
            { value: "new" as const, label: t("Neue Instanz") },
            { value: "close" as const, label: t("Schließen") },
            { value: "none" as const, label: t("Nichts") },
          ]}
          onChange={(middleClick) => setTaskbar({ middleClick })}
        />
      </Row>
      <Row icon="numbers" label={t("Anzahl der Fenster zeigen")}>
        <Switch label={t("Anzahl der Fenster zeigen")} checked={windowCount} onChange={(on) => setTaskbar({ windowCount: on })} />
      </Row>
    </Group>
  );
}

/** Windows' Start button: its icon, the same on every bar. */
function StartIconPick() {
  const { startIcon } = settings.use().taskbar;
  // Brand names stay as they are, as the Style row's button writes them.
  const startLabel: Record<StartIcon, string> = { windows: "Windows", "windows-round": t("Windows, abgerundet"), crest: APP_NAME, dots: t("Punkte"), rocket: t("Rakete"), sparkle: t("Funkeln"), star: t("Stern") };
  return (
    <PictureCards<StartIcon>
      label={t("Startsymbol")}
      value={startIcon}
      onChange={(startIcon) => setTaskbar({ startIcon })}
      height={64}
      min={112}
      options={START_ICONS.map((v) => ({ value: v, label: startLabel[v], preview: <StartMark icon={v} size={24} /> }))}
    />
  );
}

/** What the Start button opens, on every bar: Crest's Start menu or Windows'. */
function StartMenuRows() {
  const { startMenu, startPins } = settings.use().taskbar;
  const [reading, setReading] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [outcome, setOutcome] = useState<string | null>(null);
  useEffect(() => {
    if (!confirm) return;
    const id = window.setTimeout(() => setConfirm(false), 3000);
    return () => window.clearTimeout(id);
  }, [confirm]);
  const importPins = () => {
    setOutcome(null);
    // Only pins of the user's own are lost.
    if (startPins?.length && !confirm) return setConfirm(true);
    setConfirm(false);
    setReading(true);
    void taskbar
      .startImport()
      .then(
        ({ pins, folders }) => {
          const next = normalizeFavorites(pins);
          if (!next?.length) return setOutcome(t("Die Apps von Windows lassen sich gerade nicht lesen"));
          const startFolders = normalizeFolders(folders.map((f) => ({ ...f, id: crypto.randomUUID() })), next);
          setTaskbar({ startPins: next, startFolders });
          setOutcome(t("Übernommen: {n} Apps, {m} Ordner", { n: next.length, m: startFolders.length }));
        },
        () => setOutcome(t("Die Apps von Windows lassen sich gerade nicht lesen")),
      )
      .finally(() => setReading(false));
  };
  return (
    <>
      <Row icon="grid_view" label={t("Crest-Startmenü")} hint={t("Die Start-Schaltfläche und die Windows-Taste öffnen das Startmenü von Crest statt das von Windows")}>
        <Switch label={t("Crest-Startmenü")} checked={startMenu} onChange={(on) => setTaskbar({ startMenu: on })} />
      </Row>
      {startMenu && (
        <Row
          icon="file_open"
          label={<span className="whitespace-normal">{t("Apps des Windows-Startmenüs")}</span>}
          hint={<span role="status">{outcome ?? t("Ersetzt die angehefteten Apps durch die des Windows-Startmenüs, mit ihren Ordnern")}</span>}
        >
          <Button onClick={importPins} disabled={reading}>
            {t(confirm ? "Wirklich ersetzen?" : "Von Windows übernehmen")}
          </Button>
        </Row>
      )}
      {startMenu && startPins !== null && (
        <Row icon="keep" label={t("Angeheftete Apps")} hint={t("Wieder die Apps der Leiste und des Launchers zeigen")}>
          <Button onClick={() => setTaskbar({ startPins: null, startFolders: [] })}>{t("Zurücksetzen")}</Button>
        </Row>
      )}
    </>
  );
}

/** What the menu shows besides its pinned apps. */
function StartContentRows() {
  const { startOnlyApps, startInstalled, startRecent, startLook } = settings.use().taskbar;
  const center = startLook.layout === "center";
  return (
    <>
      <Row icon="grid_view" label={t("Nur Apps anzeigen")} hint={t(center ? "Ohne die Reihen über den Apps" : "Nur die angehefteten Apps und Ordner, ohne die Listen darunter")}>
        <Switch label={t("Nur Apps anzeigen")} checked={startOnlyApps} onChange={(on) => setTaskbar({ startOnlyApps: on })} />
      </Row>
      {!startOnlyApps && (
        <>
          <Row icon="download_done" label={t("Kürzlich installiert")} hint={t("Apps, die in den letzten 30 Tagen installiert wurden")}>
            <Switch label={t("Kürzlich installiert")} checked={startInstalled} onChange={(on) => setTaskbar({ startInstalled: on })} />
          </Row>
          <Row icon="schedule" label={t(center ? "Meistgenutzt" : "Zuletzt geöffnet")} hint={t(center ? "Die Apps, die du am häufigsten im Startmenü öffnest" : "Dateien, die Windows sich merkt, sonst die zuletzt im Startmenü geöffneten Apps")}>
            <Switch label={t(center ? "Meistgenutzt" : "Zuletzt geöffnet")} checked={startRecent} onChange={(on) => setTaskbar({ startRecent: on })} />
          </Row>
        </>
      )}
    </>
  );
}

/** The Start menu page: the desktop as it is set, the four things a key opens on it, and the options of the chosen one. */
export function StartPage() {
  const part = startPart.use();
  return (
    <>
      <StartStage />
      <StartPartCards />
      <StartPartGroups part={part} />
    </>
  );
}

/** The page's rows for the settings' search: every part's, whichever is chosen. */
export function StartIndex() {
  return START_PARTS.map((part) => <StartPartGroups key={part} part={part} />);
}

function StartPartGroups({ part }: { part: StartPart }) {
  const { startMenu, startLook, startAllApps, spotlight, clipKey } = settings.use().taskbar;
  if (part === "search")
    return (
      <Group id="settings-taskbar-search" title={t("Suche")}>
        <Row icon="search" label={t("In der Mitte des Bildschirms")} hint={t("Wie Spotlight auf dem Mac; aus öffnet das Tastenkürzel die Suche über der Leiste")}>
          <Switch label={t("In der Mitte des Bildschirms")} checked={spotlight} onChange={(on) => setTaskbar({ spotlight: on })} />
        </Row>
        <HotkeyRow kind="search" icon="keyboard" />
      </Group>
    );
  if (part === "clipboard")
    return (
      <Group id="settings-taskbar-clipboard" title={t("Zwischenablage")}>
        <Row icon="content_paste" label={t("Win+V öffnet Crests Zwischenablage")} hint={t("In der Mitte des Bildschirms, mit Suche. Angeheftete Kopien bleiben verschlüsselt auf diesem PC, alle anderen verschwinden, wenn Crest schließt. Aus öffnet Win+V den Verlauf von Windows")}>
          <Switch label={t("Win+V öffnet Crests Zwischenablage")} checked={clipKey} onChange={(on) => setTaskbar({ clipKey: on })} />
        </Row>
      </Group>
    );
  if (part === "switcher") return <SwitcherSettings />;
  const large = startLook.layout !== "menu";
  return (
    <>
      {startMenu && <StartLayoutSettings />}
      {startMenu && (
        <StartLookSettings
          content={
            <Group id="settings-taskbar-start-content" title={t("Inhalt")}>
              {large && (
                <Row icon="apps" label={t("Alle Apps anzeigen")} hint={t("Aus siehst du nur die angehefteten Apps und Ordner; die Suche findet trotzdem jede App")}>
                  <Switch label={t("Alle Apps anzeigen")} checked={startAllApps} onChange={(on) => setTaskbar({ startAllApps: on })} />
                </Row>
              )}
              {/* The whole screen has no lists, nor has the centred panel with the pins alone. */}
              {(!large || (startAllApps && startLook.layout === "center")) && <StartContentRows />}
            </Group>
          }
        />
      )}
      <Group id="settings-taskbar-start-icon" title={t("Start-Schaltfläche")}>
        <StartIconPick />
        {startMenu && !large && <StartPlaceRow />}
      </Group>
      <Group id="settings-taskbar-start" title={t("Allgemein")}>
        <StartMenuRows />
      </Group>
    </>
  );
}

/** Stato's options, the same on every bar: the charge in percent and the style of each glyph. */
export function StatusOptions() {
  const { batteryPercent, statusIcons } = settings.use().taskbar;
  return (
    <>
        <Row icon="battery_full" label={t("Akkustand in Prozent")} hint={t("Neben dem Akku in Status und in der Version Klassisch des Akku-Widgets")}>
          <Switch label={t("Akkustand in Prozent")} checked={batteryPercent} onChange={(on) => setTaskbar({ batteryPercent: on })} />
        </Row>
        {STATUS_ICON_ROWS.map(([key, icon, label]) => (
          <Row key={key} icon={icon} label={t(label)} hint={t("Symbole in Status")}>
            <Select
              width="w-44"
              value={statusIcons[key]}
              options={STATUS_STYLES.map((v) => ({ value: v, label: t(STATUS_STYLE_LABEL[v]) }))}
              onChange={(style) => setTaskbar({ statusIcons: { ...statusIcons, [key]: style } })}
            />
          </Row>
        ))}
    </>
  );
}

/**
 * Taskbar → Size: how tall the picked monitor's bar is and how big its icons and widgets are. A bar on a monitor other than the main one has
 * the main bar's size until one of them is changed on it.
 */
export function TaskbarSize() {
  const { taskbar } = settings.use();
  const screen = barScreen.use();
  const { height, iconSize, widgetSize } = sizeFor(taskbar, screen);
  const own = screen !== null && ownSize(taskbar, screen) !== null;
  const set = (patch: Partial<BarSize>) => setTaskbar((cur) => withSize(cur, screen, patch));
  // The bar keeps a strip of the work area: docked, or another shape with Keep room for the bar (#108).
  const reserving = taskbar.shape === "docked" || taskbar.keepClear;
  return (
    <Group id="settings-taskbar-size" title={t("Größe")}>
      {own && (
        <div className="flex p-3">
          <Button onClick={() => setTaskbar((cur) => withScreen(cur, screen, { size: null }))}>{t("Wie Hauptbildschirm")}</Button>
        </div>
      )}
      {/* A reserving bar's height moves its strip and resizes maximized windows: written once, on release. */}
      <PxRow label={t("Höhe")} value={height} min={HEIGHT[0]} max={HEIGHT[1]} live={!(reserving && !taskbar.autoHide)} onChange={(height) => set({ height })} />
      {/* The size the bar draws: a lower bar keeps the saved one and a taller bar gives it back (fitIcon). */}
      <PxRow label={t("Symbolgröße")} value={fitIcon(height, iconSize)} min={ICON[0]} max={fitIcon(height, ICON[1])} onChange={(iconSize) => set({ iconSize })} />
      {/* Against the icons' size: at 100 % the widgets follow the icons as before (widgets.ts widgetScale). */}
      <SizeRow label={t("Widgetgröße")} value={`${widgetSize} %`}>
        <Slider label={t("Widgetgröße")} value={widgetSize} min={WIDGET_SIZE[0]} max={WIDGET_SIZE[1]} step={5} valueText={`${widgetSize} %`} onChange={(widgetSize) => set({ widgetSize })} />
      </SizeRow>
    </Group>
  );
}

/**
 * Taskbar → Appearance, the same on every monitor: the bar's place, its shape, the marks of its open apps and its icons. What it is made
 * of is on the Theme page (BarSurface).
 */
function TaskbarLook() {
  const { shape, position, marks, markColor, markHex, keepClear, magnify, dockEffect, launchBounce, spacing } = settings.use().taskbar;
  const [picking, setPicking] = useState(false);
  const appDesign = design.use();
  return (
    <Group id="settings-taskbar-look" title={t("Aussehen")}>
      <Row icon="style" label={t("Stil")} hint={t("Gilt für die ganze App; ändern unter Themen")}>
        <Button onClick={() => nav.set({ tabId: "settings", section: "design" })}>{appDesign === "material" ? "Material" : APP_NAME}</Button>
      </Row>
      <Row icon="open_with" label={t("Position")} hint={t("Gilt für die Leiste auf jedem Bildschirm. Die Notch weicht dem Rand der Leiste aus. Start und die Bereiche von Windows öffnen sich weiter am Rand der Windows-Taskleiste")}>
        <Segmented<BarEdge>
          id="taskbar-position"
          size="sm"
          value={position}
          onChange={(position) => setTaskbar({ position })}
          options={[
            { value: "bottom", label: t("Rand unten") },
            { value: "top", label: t("Rand oben") },
          ]}
        />
      </Row>
      <Row icon="rounded_corner" label={t("Form")}>
        <Segmented
          id="taskbar-shape"
          size="sm"
          value={shape}
          onChange={(shape) => setTaskbar({ shape })}
          options={(Object.keys(SHAPE_LABEL) as BarShape[]).map((s) => ({ value: s, label: t(SHAPE_LABEL[s]) }))}
        />
      </Row>
      {shape !== "docked" && (
        <Row icon="dock_to_bottom" label={t("Platz für die Leiste freihalten")} hint={t("Maximierte Fenster enden über der Leiste und ihrem Abstand, wie bei Angedockt. Nicht mit automatischem Ausblenden")}>
          <Switch label={t("Platz für die Leiste freihalten")} checked={keepClear} onChange={(on) => setTaskbar({ keepClear: on })} />
        </Row>
      )}
      <Row icon="fiber_manual_record" label={t("Markierung offener Apps")}>
        <Segmented<MarkStyle>
          id="taskbar-marks"
          size="sm"
          value={marks}
          onChange={(marks) => setTaskbar({ marks })}
          options={[
            { value: "dot", label: t("Punkt") },
            { value: "large", label: t("Großer Punkt") },
            { value: "line", label: t("Linie") },
          ]}
        />
      </Row>
      <Row icon="palette" label={t("Farbe der Markierung")}>
        <Segmented<MarkColor>
          id="taskbar-mark-color"
          size="sm"
          value={markColor}
          onChange={(markColor) => {
            setTaskbar({ markColor });
            setPicking(markColor === "custom");
          }}
          options={[
            { value: "auto", label: t("Automatisch") },
            { value: "accent", label: t("Akzent") },
            { value: "white", label: t("Weiß") },
            { value: "custom", label: t("Eigene") },
          ]}
        />
      </Row>
      {markColor === "custom" && (
        <>
          <Row icon="colors" label={<span className="tabular text-label-2">{markHex}</span>}>
            <button
              aria-label={t("Farbe der Markierung")}
              aria-expanded={picking}
              onClick={() => setPicking(!picking)}
              className="pressable size-6 rounded-full ring-1 ring-separator"
              style={{ background: markHex }}
            />
          </Row>
          {picking && <ColorPicker value={parseColor(markHex) ?? WHITE} onChange={(c) => setTaskbar({ markHex: toHex(c) })} swatches={MARK_SWATCHES} />}
        </>
      )}
      <Row icon="zoom_in" label={t("Symbole unter dem Zeiger vergrößern")} hint={t("Ausgeschaltet heben sich die Symbole nur ein wenig an, wie wenn das System Animationen ausschaltet")}>
        <Switch label={t("Symbole unter dem Zeiger vergrößern")} checked={magnify} onChange={(on) => setTaskbar({ magnify: on })} />
      </Row>
      {magnify && (
        <Row icon="arrow_range" label={t("Dock-Effekt")} hint={t("Wie auf dem Mac: Die Symbole daneben rücken zur Seite, und die Leiste wächst mit. Am besten mit der Form Kapsel")}>
          <Switch label={t("Dock-Effekt")} checked={dockEffect} onChange={(on) => setTaskbar({ dockEffect: on })} />
        </Row>
      )}
      <Row icon="touch_app" label={t("Symbol hüpft beim Öffnen")} hint={t("Das Symbol einer App hüpft, bis ihr Fenster erscheint")}>
        <Switch label={t("Symbol hüpft beim Öffnen")} checked={launchBounce} onChange={(on) => setTaskbar({ launchBounce: on })} />
      </Row>
      <Row icon="padding" label={t("Abstand der Symbole")}>
        <Segmented<BarSpacing>
          id="taskbar-spacing"
          size="sm"
          value={spacing}
          onChange={(spacing) => setTaskbar({ spacing })}
          options={[
            { value: "compact", label: t("Kompakt") },
            { value: "normal", label: t("Normal") },
            { value: "wide", label: t("Weit") },
          ]}
        />
      </Row>
    </Group>
  );
}

/**
 * Theme → Taskbar, the same on every monitor: the bar's background, its outline and shadow, its transparency and its glass, and whether
 * its panels, the notch and the settings window follow them. The glass's sliders are the notch's too.
 */
export function BarSurface() {
  const { surface, transparency, glass, glassLook, plusDock, border, shadow, panelsFollow } = settings.use().taskbar;
  const { glassFps: fps, backdrop } = settings.use().themes;
  const theme = activeTheme.use();
  // The glass's switch only where the live glass can run (src/notch/glass/live.ts), as in Notch → Themes.
  const support = liveSupport.use(), live = support?.supported === true;
  const plus = backdrop === "none" && barLook({ glass, glassLook }, live) === "plus";
  // A name in Latin letters, isolated left to right, so in Arabic its plus stays after it.
  const name = "\u2066" + t("Liquid Glass +") + "\u2069";
  const looks = [
    { value: "off", label: t("Aus") },
    { value: "crest", label: t("Glas") },
    { value: "plus", label: name },
  ] as const;
  const picked = glass ? glassLook : "off";
  // How much of the screen behind shows, as the notch's Transparency says it: the surface's veil (look.ts barVeil) on the Notch
  // surface's Dark tokens, unless the theme colours the closed notch too, and always under Liquid Glass + (useBarSurface).
  const veils = themeVeils((surface === "notch" && !theme.closedNotch) || plus ? darkInk() : theme.vars);
  const seen = Math.round((1 - barVeil({ transparency, glass: glass && live, reduced: false, ...veils })) * 100);
  const blocked = useWindowsBlock() !== null;
  return (
    <Group id="settings-taskbar-surface" title={t("Taskleiste")}>
      <Row icon="format_color_fill" label={t("Hintergrund")} hint={t("Notch: wie die geschlossene Notch. Theme: die Hintergrundfarbe des Themes")}>
        <Segmented
          id="taskbar-surface"
          size="sm"
          value={surface}
          onChange={(surface) => setTaskbar({ surface })}
          options={[
            { value: "notch", label: t("Notch") },
            { value: "theme", label: t("Theme") },
          ]}
        />
      </Row>
      <Row icon="border_outer" label={t("Rand der Leiste")} hint={plus ? t("Mit {name} zeichnet das Glas seinen eigenen Rand", { name }) : undefined}>
        <Segmented<BarBorder>
          id="taskbar-border"
          size="sm"
          value={border}
          onChange={(border) => setTaskbar({ border })}
          options={[
            { value: "none", label: t("Ohne") },
            { value: "subtle", label: t("Dezent") },
            { value: "accent", label: t("Akzent") },
          ]}
        />
      </Row>
      <Row icon="blur_on" label={t("Schatten der Leiste")}>
        <Segmented<BarShadow>
          id="taskbar-shadow"
          size="sm"
          value={shadow}
          onChange={(shadow) => setTaskbar({ shadow })}
          options={[
            { value: "none", label: t("Ohne") },
            { value: "soft", label: t("Weich") },
            { value: "strong", label: t("Stark") },
          ]}
        />
      </Row>
      {/* Under Mica or Acrylic (SurfaceSettings) these are the surface's, and the ones here wait for it to go off. */}
      {backdrop === "none" && (
        <>
          <Row icon="opacity" label={t("Transparenz")} hint={blocked ? <WindowsBlockNote /> : undefined}>
            <div className="flex w-52 items-center gap-2">
              <Slider label={t("Transparenz")} value={transparency} min={TRANSPARENCY[0]} max={TRANSPARENCY[1]} step={5} valueText={`${seen} %`} onChange={(transparency) => setTaskbar({ transparency })} />
              <span className="tabular w-14 shrink-0 text-end text-caption text-label-2">{seen} %</span>
            </div>
          </Row>
          {live && (
            <Row
              label={t("Glas")}
              hint={
                <>
                  {t("Zeigt live, was hinter der Taskleiste liegt, bis zu {n}-mal pro Sekunde. Solange das an ist, fehlt die Taskleiste in Screenshots, Aufnahmen und Bildschirmfreigaben.", { n: fps })}
                  <WindowsBlockNote />
                  {plus && <span className="mt-1 block">{t("Mit {name} ist der Inhalt der Taskleiste immer weiß, und der Hintergrund gilt nicht", { name })}</span>}
                  <span className="mt-1 block">{t("NVIDIA Instant Replay schaltet sich aus, sobald Crest sich aus Aufnahmen heraushält, und bleibt aus, bis du es in der NVIDIA-App wieder einschaltest")}</span>
                  <span className="mt-1 flex items-start gap-1 text-caution">
                    <WarningCircle aria-hidden size={12} weight="fill" className="mt-px shrink-0" />
                    {t("Braucht mehr Akku: Windows hat bei jeder Änderung auf dem Bildschirm mehr Arbeit")}
                  </span>
                </>
              }
            >
              <Segmented
                id="taskbar-glass"
                size="sm"
                label={t("Glas")}
                value={picked}
                onChange={(v) => setTaskbar(v === "off" ? { glass: false } : { glass: true, glassLook: v })}
                options={[...looks]}
              />
            </Row>
          )}
          {/* Off, the open notch's tool bar keeps the notch's own glass, with its drop and lens (look.ts dockLook, #195). */}
          {plus && (
            <Row
              icon="dock_to_bottom"
              label={t("Auch die Werkzeugleiste der Notch")}
              hint={t("Die Werkzeugleiste der offenen Notch bekommt {name} auch, ohne den elastischen Tropfen, wenn Glas der Notch an ist; solange die Notch dann offen ist, fehlt sie in Screenshots, Aufnahmen und Bildschirmfreigaben", { name })}
            >
              <Switch label={t("Auch die Werkzeugleiste der Notch")} checked={plusDock} onChange={(on) => setTaskbar({ plusDock: on })} />
            </Row>
          )}
          {/* The notch's glass sliders (Notch → Themes shows them only with the notch's glass on); both of the bar's looks read them. */}
          {live && glass && (
            <>
              <Row label={<span className="whitespace-normal">{t("Lichtbrechung, Mattierung und Licht am Rand gelten auch für die Notch")}</span>} />
              <GlassSlider label={t("Lichtbrechung")} hint={t("Wie stark der Rand den Hintergrund biegt")} icon="ripples" field="glassRefraction" step={10} />
              <GlassSlider label={t("Mattierung")} hint={t("Wie stark der Hintergrund in der Mitte verschwimmt")} icon="lens_blur" field="glassFrost" step={10} />
              <GlassSlider label={t("Licht am Rand")} hint={t("Wie hell der Rand des Glases leuchtet")} icon="flare" field="glassRim" step={10} />
              <GlassFps note={t("Gilt auch für die Notch")} />
            </>
          )}
          <Row
            icon="web_asset"
            label={t("Bereiche im Design der Leiste")}
            hint={
              <>
                {t("Schnelleinstellungen, Uhr und Mitteilungen, Widgets, Infobereich, Suche und Tools über der Leiste bekommen ihren Hintergrund, ihre Transparenz, ihren Rand und ihr Glas")}
                <span className="mt-1 block">{t("Die Notch und ihre Hinweise nehmen das Glas und die Transparenz der Leiste; das Einstellungsfenster wird durchscheinend")}</span>
              </>
            }
          >
            <Switch label={t("Bereiche im Design der Leiste")} checked={panelsFollow} onChange={(on) => setTaskbar({ panelsFollow: on })} />
          </Row>
        </>
      )}
    </Group>
  );
}

/** The swatches beside the marks' own colour: white, the label's grey and Crest's accents. */
export const MARK_SWATCHES = ["#ffffff", "#9e9e9e", "#0a84ff", "#30d158", "#ff9f0a", "#ff375f", "#bf5af2", "#64d2ff"];

/**
 * Taskbar → Bar design: the look every bar shares (place, shape, marks, spacing) and how it hides and animates, under the picked
 * monitor's items. The same on every monitor. Its surface is on the Theme page (BarSurface).
 */
export function BarDesign() {
  return (
    <section aria-labelledby="taskbar-design-title" className="flex flex-col gap-2">
      <h2 id="taskbar-design-title" className="px-1 pt-2 text-title font-semibold text-label">
        {t("Design der Leiste")}
      </h2>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,420px),1fr))] items-start gap-4">
        <TaskbarLook />
        <TaskbarHiding />
      </div>
    </section>
  );
}

/**
 * A slider with its value in CSS px, in even steps: the icon then sits in the bar's middle on whole pixels. Not `live`, it shows the
 * dragged value and calls `onChange` once, on release.
 */
export function PxRow({ label, value, min, max, onChange, live = true }: { label: string; value: number; min: number; max: number; onChange: (v: number) => void; live?: boolean }) {
  const dragged = useRef<number | undefined>(undefined);
  const [shown, setShown] = useState<number>();
  const hold = (v: number) => {
    dragged.current = v;
    setShown(v);
  };
  const release = () => {
    if (dragged.current !== undefined) onChange(dragged.current);
    dragged.current = undefined;
    setShown(undefined);
  };
  const v = shown ?? value;
  return (
    <SizeRow label={label} value={`${v} px`}>
      <Slider label={label} value={v} min={min} max={max} step={2} onChange={live ? onChange : hold} onRelease={live ? undefined : release} />
    </SizeRow>
  );
}

/** A name and its value over the slider's full width, for the page's narrow column. */
export function SizeRow({ label, value, children }: { label: string; value: string; children: ReactNode }) {
  return (
    <div data-row className="flex flex-col gap-1 px-3 py-2 roomy:px-[14px]">
      <div className="flex items-baseline justify-between gap-2">
        <span data-row-label className="text-body text-label">{label}</span>
        <span className="tabular shrink-0 text-caption text-label-2">{value}</span>
      </div>
      <div className="flex">{children}</div>
    </div>
  );
}
