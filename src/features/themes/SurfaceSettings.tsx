import { settings, updateSettings, type Settings } from "../../settings/store";
import { noWinApis, isNative } from "../../platform/native";
import { liveSupport } from "../../notch/glass/live";
import { WarningCircle } from "../../ui/iconset";
import { Group, Row, Slider, StyleCards } from "../../ui/controls";
import { t } from "../../i18n";
import { activeTheme } from "./store";
import { WindowsBlockNote } from "./ThemeSettings";

/** What the whole app is made of: one choice for the bar, its panels, the Start menu, the notch and the settings window. */
type Surface = "solid" | "mica" | "acrylic" | "crest" | "plus";

/** The surface in use: the app's own (Mica, Acrylic), else what the bar wears, or the notch where the bar is off. */
function surfaceOf({ themes, taskbar }: Settings): Surface {
  if (themes.backdrop !== "none") return themes.backdrop;
  if (taskbar.enabled) return taskbar.glass ? taskbar.glassLook : "solid";
  return themes.glass ? "crest" : "solid";
}

/** Mica and Acrylic lie over the glass settings, which stay as they were; the others are those settings, set for the bar and the notch alike. */
function withSurface(cur: Settings, surface: Surface): Pick<Settings, "themes" | "taskbar"> {
  const { themes, taskbar } = cur;
  if (surface === "mica" || surface === "acrylic") return { themes: { ...themes, backdrop: surface }, taskbar };
  // Solid is solid: a bar left see-through by its glass would show the desktop through its plain fill.
  if (surface === "solid") return { themes: { ...themes, backdrop: "none", glass: false }, taskbar: { ...taskbar, glass: false, transparency: 0 } };
  return { themes: { ...themes, backdrop: "none", glass: true }, taskbar: { ...taskbar, glass: true, glassLook: surface, panelsFollow: true } };
}

/** Theme → Surface, for the whole app at once. */
export function SurfaceSettings() {
  const s = settings.use();
  const support = liveSupport.use(), live = support?.supported === true;
  activeTheme.use(); // the drawings follow the theme
  if (noWinApis && isNative) return null;
  const surface = surfaceOf(s);
  const { backdropClear } = s.themes;
  const over = surface === "mica" || surface === "acrylic";
  const cards: { value: Surface; label: string }[] = [
    { value: "solid", label: t("Einfarbig") },
    { value: "mica", label: t("Mica") },
    ...(live ? ([{ value: "acrylic", label: t("Acryl") }, { value: "crest", label: t("Glas") }, { value: "plus", label: "\u2066" + t("Liquid Glass +") + "\u2069" }] as const) : []),
  ];
  return (
    <Group title={t("Oberfläche der App")} id="settings-surface">
      {/* Only for the search, which reads rows (as the Style cards'). */}
      <div data-row aria-hidden className="sr-only">
        <div data-row-label>{t("Oberfläche der App")}</div>
        <div data-row-hint>
          <span>{t("Gilt für Leiste, Startmenü, Notch, Mitteilungen und Einstellungen")}</span>
          <span>{cards.map((c) => c.label).join(" · ")}</span>
        </div>
      </div>
      <div className="p-2">
        <StyleCards<Surface>
          label={t("Oberfläche der App")}
          value={surface}
          onChange={(next) => next !== surface && updateSettings((cur) => withSurface(cur, next))}
          options={cards.map((c) => ({ ...c, preview: <SurfaceThumb surface={c.value} /> }))}
        />
        <p className="px-1 pt-2 text-caption text-label-3">{t("Gilt für Leiste, Startmenü, Notch, Mitteilungen und Einstellungen")}</p>
      </div>
      {over && (
        <Row
          icon="opacity"
          label={surface === "mica" ? t("Farbe des Hintergrundbilds") : t("Transparenz")}
          hint={
            <>
              {surface === "mica"
                ? t("Die Farben deines Hintergrundbilds, stark verwischt. Fenster dahinter scheinen nicht durch, und es kostet nichts im Betrieb")
                : t("Was dahinter liegt, live und stark verwischt. Solange das an ist, fehlen Leiste und Notch in Screenshots, Aufnahmen und Bildschirmfreigaben")}
              <WindowsBlockNote />
              {surface === "acrylic" && (
                <span className="mt-1 flex items-start gap-1 text-caution">
                  <WarningCircle aria-hidden size={12} weight="fill" className="mt-px shrink-0" />
                  {t("Braucht mehr Akku: Windows hat bei jeder Änderung auf dem Bildschirm mehr Arbeit")}
                </span>
              )}
            </>
          }
        >
          <div className="flex w-52 shrink-0 items-center gap-2">
            <Slider
              label={surface === "mica" ? t("Farbe des Hintergrundbilds") : t("Transparenz")}
              value={backdropClear}
              min={0}
              max={100}
              step={5}
              valueText={`${backdropClear} %`}
              onChange={(v) => v !== backdropClear && updateSettings((cur) => ({ themes: { ...cur.themes, backdropClear: v } }))}
            />
            <span className="tabular w-10 shrink-0 text-end text-caption text-label-2">{backdropClear} %</span>
          </div>
        </Row>
      )}
    </Group>
  );
}

/** A panel of the surface over a small desktop with a window on it: Mica shows the desktop's colours alone, the others the window too. */
function SurfaceThumb({ surface }: { surface: Surface }) {
  const desk = "linear-gradient(120deg, #2b5fd9, #b1479a 55%, #f0a04b)";
  const look: Record<Surface, React.CSSProperties> = {
    solid: { background: "var(--color-notch)" },
    mica: { background: `linear-gradient(color-mix(in srgb, var(--color-notch) 72%, transparent) 0 0), ${desk}` },
    acrylic: { background: "color-mix(in srgb, var(--color-notch) 50%, transparent)", backdropFilter: "blur(5px)" },
    crest: { background: "color-mix(in srgb, var(--color-notch) 35%, transparent)", backdropFilter: "blur(1px)", boxShadow: "inset 0 0 0 1px rgb(255 255 255 / 0.35)" },
    plus: { background: "rgb(255 255 255 / 0.12)", backdropFilter: "blur(1px) saturate(1.5)", boxShadow: "inset 0 1px 1px rgb(255 255 255 / 0.9), inset 0 -1px 1px rgb(255 255 255 / 0.4)" },
  };
  return (
    <span className="relative block h-full w-full overflow-hidden forced-color-adjust-none" style={{ background: desk }}>
      <span className="absolute start-[38%] top-[12%] h-[50%] w-[34%] rounded-[3px] bg-white" />
      <span className="absolute inset-x-[10%] bottom-[14%] h-[46%] rounded-[6px]" style={look[surface]} />
    </span>
  );
}
