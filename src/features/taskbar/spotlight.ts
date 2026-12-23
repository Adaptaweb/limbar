// The measures of the search in the middle of the screen (window/Spotlight.tsx). Pure, so they can be tested.

import { PANEL_EDGE, PANEL_GAP } from "./panelModel.ts";

/** Its pill: as wide as its rows, and as tall as its field, CSS px at 100 %. */
export const SPOTLIGHT_W = 640;
export const SPOTLIGHT_PILL = 56;
/** The rows it shows at most before they scroll. */
export const SPOTLIGHT_ROWS = 440;
/** The rows it has room for on any screen, for which the pill gives up the very middle. */
const LEAST_ROWS = 340;

/**
 * Where the search stands in a window of `view`, whose bar takes `off` px on its side: the pill in the very middle, a little higher where
 * the rows would not fit under it. `whole`: the rows show from the start (ClipPanel.tsx), so the pill and all of them are centred together. `zoom`: Crest's scale. In the window's px, but for `rows`, the rows' room at 100 %.
 */
export function placeSpotlight(view: { width: number; height: number; off: number }, top: boolean, zoom: number, whole = false): { x: number; y: number; w: number; pill: number; rows: number } {
  const w = Math.min(SPOTLIGHT_W * zoom, view.width - 2 * PANEL_EDGE), pill = SPOTLIGHT_PILL * zoom;
  const first = top ? view.off + PANEL_GAP : PANEL_EDGE, last = view.height - (top ? PANEL_EDGE : view.off + PANEL_GAP);
  const y = Math.round(Math.max(first, Math.min((view.height - pill - (whole ? SPOTLIGHT_ROWS * zoom : 0)) / 2, last - pill - LEAST_ROWS * zoom)));
  return { x: Math.round((view.width - w) / 2), y, w, pill, rows: Math.max(0, Math.min(SPOTLIGHT_ROWS, Math.floor((last - y - pill) / zoom))) };
}
