import { useEffect, useState, type CSSProperties } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { X } from "../../../ui/iconset";
import { design } from "../../../design/design";
import { t } from "../../../i18n";
import { HeaderButton } from "../../../notch/header";
import { nav } from "../../../notch/nav";
import { isNative, settingsWindow } from "../../../platform/native";
import { reducedTransparency, contrastMore } from "../../../notch/glass/media";
import { settings } from "../../../settings/store";
import { barVeil, themeVeils } from "../../taskbar/look";
import { acrylicVeil, backdropBar, notchFollowsBar } from "../../themes/followBar";
import { useMica } from "../../themes/mica";
import { activeTheme, forcedColors } from "../../themes/store";
import { SetupView } from "../../setup/SetupView";
import { useTaskbarShown } from "../../taskbar/TaskbarSettings";
import { ScopeSwitch, SettingsView, useScopes } from "../SettingsView";

const close = () => isNative && void getCurrentWindow().close();

const drag = (e: React.MouseEvent) => {
  if (e.button === 0 && isNative && !(e.target as Element).closest("button, input, label")) void getCurrentWindow().startDragging();
};

/**
 * The window's background: the desktop's picture under Mica; over Windows' acrylic backdrop (settings_window.rs), under Acrylic or with
 * Panels in the bar's design, the theme's veiled as the bar's glass is (look.ts barVeil), which the backdrop shows through. Otherwise
 * nothing, and `bg-notch` paints it whole.
 */
function useBackdropVeil(): CSSProperties | undefined {
  const [glassy, setGlassy] = useState(false);
  useEffect(() => void settingsWindow.glassy().then(setGlassy), []);
  const { taskbar: own, themes } = settings.use();
  const taskbar = backdropBar(own, themes);
  const mica = useMica("center");
  const theme = activeTheme.use();
  const less = reducedTransparency.use(), more = contrastMore.use(), forced = forcedColors.use();
  const reduced = less || more || forced;
  if (mica) return { background: mica.open };
  if (!glassy || !(themes.backdrop === "acrylic" || notchFollowsBar(taskbar))) return undefined;
  const acrylic = reduced ? null : acrylicVeil(themes);
  const veil = acrylic ?? barVeil({ transparency: taskbar.transparency, glass: true, reduced, ...themeVeils(theme.vars) });
  return { background: `color-mix(in srgb, var(--color-notch) ${Math.round(veil * 100)}%, transparent)` };
}

/**
 * The settings window: a title row to drag the window by and to close it, then the settings as the notch shows them. Where Pomelo's
 * settings show and the Taskbar's do not, the title gives way to the switch between the Notch's pages and Pomelo's, which opens the last
 * page used on that side. Under Material the settings draw that row's actions in their own page header.
 * No data-tauri-drag-region: its double click asks for a maximize the window cannot do.
 */
export function SettingsWindow({ onClose = close }: { onClose?: () => void }) {
  const scopes = useScopes();
  const bar = useTaskbarShown();
  const material = design.use() === "material";
  // The first-run setup takes the window, under its own title (main.tsx, section "setup").
  const setup = nav.use().tabId === "setup";
  const veil = useBackdropVeil();
  if (setup)
    return (
      <div className="flex h-full flex-col bg-notch" style={veil}>
        <div className="flex h-11 shrink-0 items-center justify-end ps-4 pe-2" onMouseDown={drag}>
          <h1 className="me-auto text-[13px] font-semibold text-label-2">{t("Einrichtung")}</h1>
          <HeaderButton label={t("Schließen")} onClick={onClose}>
            <X size={14} weight="bold" />
          </HeaderButton>
        </div>
        <div className="mx-auto min-h-0 w-full max-w-[640px] flex-1 pb-2">
          <SetupView />
        </div>
      </div>
    );
  // Only Pomelo's beside the notch's: where the bar can run, the navigation itself leads from one scope to the other.
  const switched = !bar && scopes.length > 1;
  const scopeSwitch = switched && <ScopeSwitch scopes={scopes} />;
  if (material)
    return (
      <div className="flex h-full flex-col bg-notch" style={veil}>
        <h1 className="sr-only">{t("Einstellungen")}</h1>
        <div className="min-h-0 flex-1">
          <SettingsView chrome={{ onClose, onDrag: drag, center: scopeSwitch || undefined }} />
        </div>
      </div>
    );
  return (
    <div className="flex h-full flex-col bg-notch" style={veil}>
      <div className="relative flex h-11 shrink-0 items-center justify-end ps-4 pe-2" onMouseDown={drag}>
        {/* Still the window's heading for a screen reader when the switch takes its place. */}
        <h1 className={switched ? "sr-only" : "me-auto text-[13px] font-semibold text-label-2"}>{t("Einstellungen")}</h1>
        {switched && (
          // Centred on the window, not on the room the close button leaves.
          <div className="absolute left-1/2 -translate-x-1/2">{scopeSwitch}</div>
        )}
        <HeaderButton label={t("Schließen")} onClick={onClose}>
          <X size={14} weight="bold" />
        </HeaderButton>
      </div>
      <div className="min-h-0 flex-1">
        <SettingsView />
      </div>
    </div>
  );
}
