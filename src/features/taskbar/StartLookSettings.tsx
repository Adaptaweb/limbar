import { useEffect } from "react";
import { t } from "../../i18n";
import { settings } from "../../settings/store";
import { Group, Row, Segmented, Slider, StyleCards, Switch } from "../../ui/controls";
import { launcherApps, loadApps, useIcons } from "../launcher/store";
import { keyOf, placesOf } from "./folderModel";
import { PANEL_EDGE, fitPanel } from "./panelModel";
import { sizeFor } from "./screens";
import { CENTER_PAD, START_COLS, START_GAP, START_ICON, START_LOOK, START_PAD, START_PANEL, START_PRESETS, START_ROWS, centerSize, changeLook, drawnLook, fitCols, fullGrid, presetOf, startCell, startSize, type StartLayout, type StartLook, type StartPlace, type StartPlate, type StartPreset, type StartShape, type StartSpacing } from "./start/look";
import { startLists } from "./start/model";
import { startPins } from "./start/store";
import { setTaskbar } from "./store";
import { PxRow, SizeRow } from "./TaskbarSettings";
import { StartIcon } from "./window/StartIcon";

const PRESET_LABEL: Record<StartPreset, string> = { classic: "Klassisches Raster", dense: "Dichtes Raster", large: "Große Symbole", icons: "Nur Symbole", colour: "Farbige Kacheln" };
const LAYOUT_LABEL: Record<StartLayout, [string, string]> = {
  menu: ["Menü", "Über der Leiste, mit angehefteten Apps und Listen"],
  center: ["Zentriert", "Ein Fenster in der Mitte des Bildschirms"],
  full: ["Vollbild", "Auf dem ganzen Bildschirm, in Seiten"],
};
const set = (patch: Partial<Omit<StartLook, "grids">>) => setTaskbar((cur) => ({ startLook: changeLook(cur.startLook, patch) }));

/** This monitor at the app's scale, less the panel's room at both sides: the panel as it opens on it, without the bar's own height, which only takes from the tallest. */
function onScreen(look: StartLook, lists: number) {
  const zoom = settings.get().behavior.scale / 100, all = { w: screen.width / zoom, h: screen.height / zoom };
  const room = { w: screen.width - 2 * PANEL_EDGE, h: screen.height - 2 * PANEL_EDGE };
  if (look.layout === "full") return { size: all, all, cols: fullGrid(look, all).cols };
  const size = look.layout === "center" ? fitPanel(centerSize(look, all), room, zoom) : fitPanel(startSize(look, lists), { ...room, h: Infinity }, zoom);
  return { size, all, cols: fitCols(look, size.w - (look.layout === "center" ? 2 * CENTER_PAD : START_PAD)) };
}

/** Start menu → its look: a drawing of the menu as it is set, ready looks, and each part of them. */
export function StartLookSettings() {
  const { taskbar } = settings.use();
  const look = drawnLook(taskbar.startLook), { layout } = look;
  const shown = startLists(taskbar), lists = Number(shown.recent) + Number(shown.installed);
  const preset = presetOf(look);
  const { h } = startSize(look, lists);
  // The bar's window ends here (bar.rs bar_rect): a taller menu shows fewer rows and scrolls.
  const room = Math.min(792, screen.availHeight * 0.75) - sizeFor(taskbar, null).height - 24;
  const plated = look.shape !== "original";
  const { size, all, cols } = onScreen(look, lists);
  const panel = layout === "center" ? look.panel : null;
  const percent = (part: number, of: number) => Math.min(START_PANEL[1], Math.max(START_PANEL[0], Math.round((part / of) * 100)));
  return (
    <>
      <Group id="settings-taskbar-start-look" title={t("Aussehen")}>
        {layout === "menu" ? <Preview look={look} lists={lists} /> : <LargePreview look={look} />}
        <div className="p-3">
          <StyleCards<StartPreset | "own">
            label={t("Aussehen")}
            value={preset ?? "own"}
            onChange={(v) => v !== "own" && set(START_PRESETS[v])}
            options={[
              ...(Object.keys(START_PRESETS) as StartPreset[]).map((v) => ({ value: v, label: t(PRESET_LABEL[v]), preview: <Thumb look={{ ...START_LOOK, ...START_PRESETS[v] }} /> })),
              ...(preset ? [] : [{ value: "own" as const, label: t("Eigene"), preview: <Thumb look={look} /> }]),
            ]}
          />
        </div>
      </Group>
      <Group id="settings-taskbar-start-size" title={t("Größe")}>
        {layout === "center" && (
          <Row icon="fit_screen" label={t("Fenster an die Symbole anpassen")} hint={t("Ausgeschaltet stellst du Breite und Höhe selbst ein")}>
            <Switch label={t("Fenster an die Symbole anpassen")} checked={!panel} onChange={(on) => set({ panel: on ? null : { w: percent(size.w, all.w), h: percent(size.h, all.h) } })} />
          </Row>
        )}
        {panel && (["w", "h"] as const).map((k) => {
          const label = t(k === "w" ? "Breite" : "Höhe");
          return (
            <SizeRow key={k} label={label} value={`${panel[k]} %`}>
              <Slider label={label} value={panel[k]} min={START_PANEL[0]} max={START_PANEL[1]} step={1} onChange={(v) => set({ panel: { ...panel, [k]: v } })} />
            </SizeRow>
          );
        })}
        <SizeRow label={t("Spalten")} value={`${look.cols}`}>
          <Slider label={t("Spalten")} value={look.cols} min={START_COLS[0]} max={START_COLS[1]} step={1} onChange={(cols) => set({ cols })} />
        </SizeRow>
        {/* A panel of its own height shows as many rows as fit. */}
        {!panel && (
          <SizeRow label={t("Reihen")} value={`${look.rows}`}>
            <Slider label={t("Reihen")} value={look.rows} min={START_ROWS[0]} max={START_ROWS[1]} step={1} onChange={(rows) => set({ rows })} />
          </SizeRow>
        )}
        <PxRow label={t("Symbolgröße")} value={look.iconSize} min={START_ICON[0]} max={START_ICON[1]} onChange={(iconSize) => set({ iconSize })} />
        {cols < look.cols && <p role="status" className="px-3 py-2 text-caption text-label-2 roomy:px-[14px]">{t("Bei dieser Größe passen {n} Spalten nebeneinander", { n: cols })}</p>}
        {layout === "menu" && h > room && <p role="status" className="px-3 py-2 text-caption text-label-2 roomy:px-[14px]">{t("Höher als der Bildschirm zulässt: Die übrigen Reihen erreichst du durch Scrollen")}</p>}
        <Row icon="padding" label={t("Abstand der Symbole")}>
          <Segmented<StartSpacing>
            id="start-spacing"
            size="sm"
            value={look.spacing}
            onChange={(spacing) => set({ spacing })}
            options={[
              { value: "compact", label: t("Kompakt") },
              { value: "normal", label: t("Normal") },
              { value: "wide", label: t("Weit") },
            ]}
          />
        </Row>
        {layout === "menu" && <Row icon="open_with" label={t("Öffnet sich")}>
          <Segmented<StartPlace>
            id="start-place"
            size="sm"
            value={look.place}
            onChange={(place) => set({ place })}
            options={[
              { value: "center", label: t("In der Mitte") },
              { value: "button", label: t("Bei der Schaltfläche") },
            ]}
          />
        </Row>}
      </Group>
      <Group id="settings-taskbar-start-icons" title={t("Symbole der Apps")}>
        <Row icon="label" label={t("Namen anzeigen")} hint={t("Ohne Namen erscheint er, wenn der Zeiger auf dem Symbol ruht")}>
          <Switch label={t("Namen anzeigen")} checked={look.names} onChange={(names) => set({ names })} />
        </Row>
        <Row icon="rounded_corner" label={t("Form")}>
          <Segmented<StartShape>
            id="start-shape"
            size="sm"
            value={look.shape}
            onChange={(shape) => set({ shape })}
            options={[
              { value: "original", label: t("Original") },
              { value: "circle", label: t("Kreis") },
              { value: "round", label: t("Abgerundet") },
              { value: "square", label: t("Quadrat") },
            ]}
          />
        </Row>
        {plated && (
          <Row icon="format_color_fill" label={t("Hintergrund")}>
            <Segmented<StartPlate>
              id="start-plate"
              size="sm"
              value={look.plate}
              onChange={(plate) => set({ plate })}
              options={[
                { value: "neutral", label: t("Neutral") },
                { value: "accent", label: t("Akzent") },
                { value: "app", label: t("Farbe der App") },
              ]}
            />
          </Row>
        )}
        <Row icon="contrast" label={t("Graustufen")}>
          <Switch label={t("Graustufen")} checked={look.gray} onChange={(gray) => set({ gray })} />
        </Row>
      </Group>
    </>
  );
}

/** The choice among the three Start menus. */
export function StartLayoutSettings() {
  const { layout } = settings.use().taskbar.startLook;
  return (
    <Group id="settings-taskbar-start-layout" title={t("Design")}>
      <div className="p-3">
        <StyleCards<StartLayout>
          label={t("Design")}
          value={layout}
          onChange={(v) => set({ layout: v })}
          options={(Object.keys(LAYOUT_LABEL) as StartLayout[]).map((v) => ({ value: v, label: t(LAYOUT_LABEL[v][0]), hint: t(LAYOUT_LABEL[v][1]), preview: <LayoutThumb layout={v} /> }))}
        />
      </div>
    </Group>
  );
}

/** Where each layout stands on a screen, for its card. */
function LayoutThumb({ layout }: { layout: StartLayout }) {
  const cells = (n: number, cols: number) => (
    <span className="grid gap-[2px]" style={{ gridTemplateColumns: `repeat(${cols}, 2px)` }}>
      {Array.from({ length: n }, (_, i) => (
        <span key={i} className="size-[2px] rounded-[0.5px] bg-current" />
      ))}
    </span>
  );
  const box = "absolute flex items-center justify-center";
  return (
    <span aria-hidden className="relative flex h-[26px] w-[46px] justify-center rounded-[4px] ring-1 ring-current/40">
      {layout === "menu" && <span className={`${box} bottom-[5px] h-[14px] w-[16px] rounded-[2px] bg-current/25`}>{cells(6, 3)}</span>}
      {layout === "center" && <span className={`${box} top-[5px] h-[15px] w-[26px] rounded-[2px] bg-current/25`}>{cells(15, 5)}</span>}
      {layout === "full" && <span className={`${box} inset-0 rounded-[4px] bg-current/25 pb-[4px]`}>{cells(27, 9)}</span>}
      <span className="absolute bottom-[2px] h-[2px] w-[18px] rounded-full bg-current" />
    </span>
  );
}

/** The first cells of a look, for its card. */
function Thumb({ look }: { look: StartLook }) {
  const size = Math.min(26, Math.round(look.iconSize * 0.32));
  const { pins, icons } = usePins(4);
  return (
    <span className="flex h-8 w-full items-center justify-center gap-1.5 overflow-hidden" aria-hidden>
      {Array.from({ length: 4 }, (_, i) => (
        <span key={i} className="flex flex-col items-center gap-0.5">
          <StartIcon src={icons[pins[i]?.id ?? ""]} look={look} size={size} />
          {look.names && <span className="h-0.5 w-3 rounded-full bg-current opacity-50" />}
        </span>
      ))}
    </span>
  );
}

/** The menu's first pins with their icons. */
function usePins(count: number) {
  const { apps } = launcherApps.use();
  settings.use();
  const pins = startPins(apps).slice(0, count);
  return { pins, icons: useIcons(pins.map((p) => p.id)) };
}

/** The menu's drawing fits in this, px. */
const FIT = { w: 440, h: 300 };

/** The two large layouts, smaller: the user's own pins in their measures; the field, the chips and the dots as plain shapes. */
function LargePreview({ look }: { look: StartLook }) {
  useEffect(() => void loadApps(), []);
  const whole = look.layout === "full", { size, cols } = onScreen(look, 0), { w, h } = size;
  const scale = Math.min(FIT.w / w, FIT.h / h, 1);
  const cell = startCell(look);
  const { pins, icons } = usePins(look.panel ? cols * Math.ceil(h / cell.h) : cols * look.rows);
  const line = "rounded-full bg-fill-2";
  return (
    <div aria-hidden className="flex justify-center p-3">
      <div className="relative shrink-0" style={{ width: w * scale, height: h * scale }}>
        <div className={`absolute top-0 left-0 flex origin-top-left flex-col overflow-hidden bg-fill-1 ring-1 ring-separator ${whole ? "items-center rounded-[24px]" : "rounded-[30px] px-7"}`} style={{ width: w, height: h, transform: `scale(${scale})` }}>
          {whole ? (
            <span className={`mt-14 h-11 w-[360px] shrink-0 ${line}`} />
          ) : (
            <>
              <span className="flex h-[68px] shrink-0 items-center border-b border-separator">
                <span className={`h-5 w-40 ${line}`} />
              </span>
              <span className="flex shrink-0 gap-2 py-3">
                {[56, 96, 104, 120, 88].map((c) => (
                  <span key={c} className="h-8 rounded-[10px] bg-fill-2" style={{ width: c }} />
                ))}
              </span>
            </>
          )}
          <div className={`grid min-h-0 content-start overflow-hidden ${whole ? "mt-8" : "flex-1"}`} style={{ gap: START_GAP, gridTemplateColumns: whole ? `repeat(${cols}, ${Math.min(cell.w * 1.3, (w - 136) / cols)}px)` : `repeat(${cols}, minmax(0, 1fr))` }}>
            {pins.map((p) => (
              <span key={p.id} className="flex min-w-0 flex-col items-center justify-center gap-1.5 px-1" style={{ height: cell.h }}>
                <StartIcon src={icons[p.id]} look={look} size={look.iconSize} />
                {look.names && <span className="w-full truncate text-center text-footnote text-label">{p.name}</span>}
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/** The menu as it opens, smaller: its own pins in its own measures, the rest as plain shapes. */
function Preview({ look, lists }: { look: StartLook; lists: number }) {
  useEffect(() => void loadApps(), []);
  const { size, cols } = onScreen(look, lists), { w, h } = size;
  const scale = Math.min(FIT.w / w, FIT.h / h, 1);
  const cell = startCell(look);
  const { pins, icons } = usePins(Infinity);
  const places = placesOf({ pinned: pins, folders: settings.get().taskbar.startFolders }).slice(0, cols * look.rows);
  const name = new Map(pins.map((p) => [p.id, p.name]));
  const line = "rounded-full bg-fill-2";
  return (
    <div aria-hidden className="flex justify-center p-3">
      <div className="relative shrink-0" style={{ width: w * scale, height: h * scale }}>
        <div className="absolute top-0 left-0 flex origin-top-left flex-col rounded-[28px] bg-fill-1 px-4 pt-4 pb-2.5 ring-1 ring-separator" style={{ width: w, height: h, transform: `scale(${scale})` }}>
          <div className={`h-10 shrink-0 ${line}`} />
          <div className="mt-3 flex h-7 shrink-0 items-center justify-between">
            <span className={`h-3 w-28 ${line}`} />
            <span className={`h-7 w-24 ${line}`} />
          </div>
          <div className="mt-1 grid min-h-0 flex-1 content-start overflow-hidden" style={{ gap: START_GAP, gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
            {places.map((p) => {
              const label = typeof p === "string" ? name.get(p) : p.name || t("Ordner");
              return (
                <span key={typeof p === "string" ? p : keyOf(p)} className="flex min-w-0 flex-col items-center justify-center gap-1.5 px-1" style={{ height: cell.h }}>
                  {typeof p === "string" ? <StartIcon src={icons[p]} look={look} size={look.iconSize} /> : <StartIcon minis={p.apps.map((a) => icons[a])} look={look} size={look.iconSize} />}
                  {look.names && <span className="w-full truncate text-center text-footnote text-label">{label}</span>}
                </span>
              );
            })}
          </div>
          {Array.from({ length: lists }, (_, n) => (
            <div key={n} className="grid h-[132px] shrink-0 grid-cols-2 content-end gap-2 pb-2">
              {[0, 1, 2, 3].map((i) => (
                <span key={i} className={`h-8 ${line}`} />
              ))}
            </div>
          ))}
          <div className="mt-2 flex shrink-0 items-center justify-between border-t border-separator pt-2">
            <span className="flex h-10 items-center gap-2.5">
              <span className={`size-8 ${line}`} />
              <span className={`h-3 w-20 ${line}`} />
            </span>
            <span className={`h-6 w-28 ${line}`} />
          </div>
        </div>
      </div>
    </div>
  );
}
