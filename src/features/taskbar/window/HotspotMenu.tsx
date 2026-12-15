import { t } from "../../../i18n";
import { taskbar } from "../../../platform/services";
import { Row } from "./BarMenu";
import { holdBriefly } from "./hold";
import { ItemRows } from "./WidgetMenu";

/**
 * The hotspot button's right-click menu: Windows' Mobile hotspot page, where its name, password and band are seen and changed (Crest
 * reads none of them), then the rows of every item.
 */
export function HotspotMenu({ close }: { close: () => void }) {
  return (
    <>
      <Row
        label={t("Hotspot-Einstellungen")}
        onClick={() => {
          close();
          holdBriefly();
          void taskbar.settings("hotspot").catch(() => {});
        }}
      />
      <div className="h-px bg-separator my-1" />
      <ItemRows id="sys:hotspot" close={close} versions={close} />
    </>
  );
}
