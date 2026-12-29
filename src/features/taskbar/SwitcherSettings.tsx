import { t } from "../../i18n";
import { settings } from "../../settings/store";
import { Group, Row, Switch } from "../../ui/controls";
import { SWITCH_LOOKS, type SwitchLook } from "./model";
import { PictureCards } from "./PictureCards";
import { MiniScreen } from "./StartLookSettings";
import { setTaskbar } from "./store";

const LOOK_LABEL: Record<SwitchLook, [string, string]> = {
  grid: ["Mosaik", "Alle Fenster auf einmal"],
  icons: ["App-Symbole", "Ein Symbol je App, darunter ihre Fenster"],
  carousel: ["Karussell", "Ein Fenster groß in der Mitte, auf dem ganzen Bildschirm"],
};

/** Start menu page → Alt+Tab: Crest's window switcher (window/Switcher.tsx) or Windows', and its look. */
export function SwitcherSettings() {
  const { altTab, altTabLook } = settings.use().taskbar;
  return (
    <Group id="settings-taskbar-switcher" title={t("Fenster wechseln")}>
      <Row icon="apps" label={t("Alt+Tab öffnet Crests Fensterwechsler")} hint={t("Alt halten und Tab drücken, loslassen wechselt. Aus öffnet Alt+Tab die Ansicht von Windows")}>
        <Switch label={t("Alt+Tab öffnet Crests Fensterwechsler")} checked={altTab} onChange={(on) => setTaskbar({ altTab: on })} />
      </Row>
      {altTab && (
        <PictureCards<SwitchLook>
          label={t("Design")}
          value={altTabLook}
          onChange={(v) => setTaskbar({ altTabLook: v })}
          height={108}
          min={170}
          options={SWITCH_LOOKS.map((v) => ({ value: v, label: t(LOOK_LABEL[v][0]), hint: t(LOOK_LABEL[v][1]), preview: <LookThumb look={v} /> }))}
        />
      )}
    </Group>
  );
}

/** Each look on a small desktop, for its card. */
function LookThumb({ look }: { look: SwitchLook }) {
  const win = (w: number, h: number, on = false) => <span className={`shrink-0 rounded-[3px] ${on ? "bg-current" : "bg-current/40"}`} style={{ width: w, height: h }} />;
  const panel = "flex justify-center gap-[5px] rounded-[7px] bg-black/65 p-[7px]";
  return (
    <MiniScreen>
      {look === "grid" && (
        <span className={`${panel} w-[112px] flex-wrap`}>
          {win(28, 20)}
          {win(28, 20, true)}
          {win(28, 20)}
          {win(36, 20)}
          {win(36, 20)}
        </span>
      )}
      {look === "icons" && (
        <span className="flex flex-col items-center gap-[5px]">
          <span className={panel}>
            {win(13, 13)}
            {win(13, 13, true)}
            {win(13, 13)}
            {win(13, 13)}
          </span>
          <span className={panel}>
            {win(36, 22, true)}
            {win(36, 22)}
          </span>
        </span>
      )}
      {look === "carousel" && (
        <span className="absolute inset-0 flex items-center justify-center gap-[6px] bg-black/50">
          {win(10, 9)}
          {win(20, 18)}
          {win(58, 40, true)}
          {win(20, 18)}
          {win(10, 9)}
        </span>
      )}
    </MiniScreen>
  );
}
