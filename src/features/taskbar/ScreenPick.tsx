import { t } from "../../i18n";
import { settings } from "../../settings/store";
import { Row, Select } from "../../ui/controls";
import { SHOWN_APPS, type ShownApps } from "./model";
import { appsFor, withApps } from "./screens";
import { barScreen, setTaskbar } from "./store";

const SHOWN_APPS_LABEL: Record<ShownApps, string> = { all: "Angeheftete und geöffnete", open: "Nur geöffnete", none: "Keine" };

/** Which apps the picked monitor's bar shows, the main one's too. */
export function AppsPick() {
  const { taskbar } = settings.use();
  const picked = barScreen.use();
  const value = appsFor(taskbar, picked);
  return (
      <Row icon="apps" label={t("Apps auf dieser Leiste")} hint={value === "all" ? undefined : t("Angeheftete Apps bleiben auf den anderen Leisten")}>
        <Select
        width="w-56"
        value={value}
        options={SHOWN_APPS.map((v) => ({ value: v, label: t(SHOWN_APPS_LABEL[v]) }))}
        onChange={(apps) => setTaskbar((cur) => withApps(cur, picked, apps))}
        />
      </Row>
  );
}
