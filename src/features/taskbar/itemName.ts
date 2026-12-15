import { t } from "../../i18n";
import { partInfo } from "../../notch/row/partInfo";
import type { BarItem, SysItem, ToolItem } from "./model";
import type { PartId } from "../../notch/row/parts";
import { toolInfo } from "./toolInfo";
import { isSys, isTool, isWidget, sysOf, toolOf } from "./widgets";
import { SYS_INFO } from "./window/SysItems";

/** The items that are no widget, tool or Windows button: Windows' Start button, the apps' buttons, the button of the Crest menu, the notification area and Stato. */
const FIXED: Record<Exclude<BarItem, PartId | ToolItem | SysItem>, string> = { start: "Startmenü", apps: "Apps und Fenster", crest: "Crest-Menü", tray: "Infobereich", status: "Status" };

/** What an item of the bar is called. */
export const itemName = (id: BarItem): string =>
  t(isWidget(id) ? partInfo[id].label : isTool(id) ? toolInfo[toolOf(id)].label : isSys(id) ? SYS_INFO[sysOf(id)].label : FIXED[id]);
