import type { ReactNode } from "react";
import { t } from "../../i18n";
import { settings } from "../../settings/store";
import { Group, Row, Segmented, Slider, Switch } from "../../ui/controls";
import { useWallPicture } from "./BarStage";
import { PictureCards } from "./PictureCards";
import { sizeFor } from "./screens";
import { START_COLS, START_ICON, START_LOOK, START_PANEL, START_PRESETS, START_ROWS, changeLook, drawnLook, presetOf, startSize, type StartLayout, type StartLook, type StartPlace, type StartPlate, type StartPreset, type StartShape, type StartSpacing } from "./start/look";
import { startLists } from "./start/model";
import { onScreen, usePins, wallStyle } from "./StartStage";
import { setTaskbar } from "./store";
import { PxRow, SizeRow } from "./TaskbarSettings";
import { StartIcon } from "./window/StartIcon";

const PRESET_LABEL: Record<StartPreset, string> = { classic: "Klassisches Raster", dense: "Dichtes Raster", large: "Große Symbole", icons: "Nur Symbole", colour: "Farbige Kacheln" };
const LAYOUT_LABEL: Record<StartLayout, [string, string]> = {
  menu: ["Menü", "Über der Leiste, mit angehefteten Apps und Listen"],
  center: ["Zentriert", "Ein Fenster in der Mitte des Bildschirms"],
  full: ["Vollbild", "Auf dem ganzen Bildschirm, in Seiten"],
};
const SHAPE_LABEL: Record<StartShape, string> = { original: "Original", circle: "Kreis", round: "Abgerundet", square: "Quadrat" };
const SPACING_LABEL: Record<StartSpacing, string> = { compact: "Kompakt", normal: "Normal", wide: "Weit" };
/** Between the sample's icons on the cards, px. */
const SPACING_GAP: Record<StartSpacing, number> = { compact: 4, normal: 10, wide: 16 };
const keysOf = <K extends string>(all: Record<K, unknown>) => Object.keys(all) as K[];
const set = (patch: Partial<Omit<StartLook, "grids">>) => setTaskbar((cur) => ({ startLook: changeLook(cur.startLook, patch) }));

/** Two columns of groups, one under the other where the page is narrow. */
export const Halves = ({ children }: { children: ReactNode }) => <div className="grid shrink-0 grid-cols-[repeat(auto-fit,minmax(min(340px,100%),1fr))] items-start gap-4 roomy:gap-3">{children}</div>;

/** Start menu → its look: ready looks and each part of them, drawn with the user's own icons. `content`: the group of what it lists, beside them. */
export function StartLookSettings({ content }: { content: ReactNode }) {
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
      <Group id="settings-taskbar-start-look" title={t("Stil")}>
        <PictureCards<StartPreset | "own">
          label={t("Stil")}
          value={preset ?? "own"}
          onChange={(v) => v !== "own" && set(START_PRESETS[v])}
          height={76}
          min={132}
          options={[
            ...keysOf(START_PRESETS).map((v) => ({ value: v, label: t(PRESET_LABEL[v]), preview: <Sample look={{ ...START_LOOK, ...START_PRESETS[v] }} /> })),
            ...(preset ? [] : [{ value: "own" as const, label: t("Eigene"), preview: <Sample look={look} /> }]),
          ]}
        />
      </Group>
      <Halves>
        <Group id="settings-taskbar-start-shape" title={t("Form der Symbole")}>
          <PictureCards<StartShape>
            label={t("Form der Symbole")}
            value={look.shape}
            onChange={(shape) => set({ shape })}
            height={60}
            min={92}
            options={keysOf(SHAPE_LABEL).map((v) => ({ value: v, label: t(SHAPE_LABEL[v]), preview: <Sample look={{ ...look, shape: v, names: false }} count={2} size={30} gap={8} /> }))}
          />
        </Group>
        <Group id="settings-taskbar-start-spacing" title={t("Abstand der Symbole")}>
          <PictureCards<StartSpacing>
            label={t("Abstand der Symbole")}
            value={look.spacing}
            onChange={(spacing) => set({ spacing })}
            height={60}
            min={92}
            options={keysOf(SPACING_LABEL).map((v) => ({ value: v, label: t(SPACING_LABEL[v]), preview: <Sample look={{ ...look, spacing: v }} count={4} size={18} /> }))}
          />
        </Group>
      </Halves>
      <Halves>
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
        </Group>
        <div className="flex min-w-0 flex-col gap-4 roomy:gap-3">
          <Group id="settings-taskbar-start-icons" title={t("Symbole der Apps")}>
            <Row icon="label" label={t("Namen anzeigen")} hint={t("Ohne Namen erscheint er, wenn der Zeiger auf dem Symbol ruht")}>
              <Switch label={t("Namen anzeigen")} checked={look.names} onChange={(names) => set({ names })} />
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
          {content}
        </div>
      </Halves>
    </>
  );
}

/** Where the menu opens: only the one over the bar has a choice. */
export function StartPlaceRow() {
  const { place } = settings.use().taskbar.startLook;
  return (
    <Row icon="open_with" label={t("Öffnet sich")}>
      <Segmented<StartPlace>
        id="start-place"
        size="sm"
        value={place}
        onChange={(place) => set({ place })}
        options={[
          { value: "center", label: t("In der Mitte") },
          { value: "button", label: t("Bei der Schaltfläche") },
        ]}
      />
    </Row>
  );
}

/** The choice among the three Start menus. */
export function StartLayoutSettings() {
  const { layout } = settings.use().taskbar.startLook;
  return (
    <Group id="settings-taskbar-start-layout" title={t("Design")}>
      <PictureCards<StartLayout>
        label={t("Design")}
        value={layout}
        onChange={(v) => set({ layout: v })}
        height={108}
        min={170}
        options={keysOf(LAYOUT_LABEL).map((v) => ({ value: v, label: t(LAYOUT_LABEL[v][0]), hint: t(LAYOUT_LABEL[v][1]), preview: <LayoutThumb layout={v} /> }))}
      />
    </Group>
  );
}

/** A small desktop on the user's wallpaper, for a card. */
export function MiniScreen({ children }: { children: ReactNode }) {
  const picture = useWallPicture(null);
  return (
    <span className="relative flex h-[88px] w-[150px] items-center justify-center overflow-hidden rounded-[7px] text-white" style={wallStyle(picture)}>
      {children}
    </span>
  );
}

/** Where each layout stands on a screen. */
function LayoutThumb({ layout }: { layout: StartLayout }) {
  const [n, cols, box] = {
    menu: [12, 4, "bottom-[12px] h-[56px] w-[54px] rounded-[5px]"],
    center: [21, 7, "top-[12px] h-[54px] w-[90px] rounded-[6px]"],
    full: [40, 10, "inset-0"],
  }[layout] as [number, number, string];
  return (
    <MiniScreen>
      <span className={`absolute flex items-center justify-center bg-black/65 ${box}`}>
        <span className="grid gap-[4px]" style={{ gridTemplateColumns: `repeat(${cols}, 4px)` }}>
          {Array.from({ length: n }, (_, i) => (
            <span key={i} className="size-[4px] rounded-[1.5px] bg-current" />
          ))}
        </span>
      </span>
      <span className="absolute bottom-[4px] h-[4px] w-[48px] rounded-full bg-black/85" />
    </MiniScreen>
  );
}

/** The first apps of a look, for its card; as large as the look has them, within the card. */
function Sample({ look, count = 3, size = Math.min(38, Math.max(14, Math.round(look.iconSize * 0.55))), gap = SPACING_GAP[look.spacing] }: { look: StartLook; count?: number; size?: number; gap?: number }) {
  const { pins, icons } = usePins(count);
  return (
    <span className="flex items-center" style={{ gap }}>
      {Array.from({ length: count }, (_, i) => (
        <span key={i} className="flex flex-col items-center gap-1.5">
          <StartIcon src={icons[pins[i]?.id ?? ""]} look={look} size={size} />
          {look.names && <span className="h-0.5 w-3.5 rounded-full bg-current opacity-60" />}
        </span>
      ))}
    </span>
  );
}
