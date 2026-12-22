// The bar clock's own version (TaskbarSettings `clockFace`): its fonts and its weights. Pure, so node --test runs it.

import type { Design } from "../../design/design.ts";
import { FONTS, fontStack } from "../themes/themes.ts";
import type { ClockFace } from "./model.ts";

/** A font of the app's own beside Themes' list: the Material style's, whose round strokes are in the file, so it is there in every style. */
const ROUNDED = `"Google Sans Flex", ${FONTS.inter}`;

/** The fonts it offers: the seven segments, the app's own, the clean ones first and then the rest of Themes' list. */
export const CLOCK_FONTS: ClockFace["font"][] = ["segments", "auto", "rounded", ...(Object.keys(FONTS) as (keyof typeof FONTS)[])];

export const CLOCK_WEIGHT: Record<ClockFace["weight"], number> = { light: 300, normal: 500, bold: 700 };

/** The font family of a face that is not the segments. */
export const clockStack = (font: ClockFace["font"], design: Design): string => (font === "rounded" || font === "segments" ? ROUNDED : fontStack(font, design));

/** The times whose width the face keeps room for: each digit four times over, as few of these fonts have figures of one width. */
export const CLOCK_WIDEST = Array.from({ length: 10 }, (_, d) => `${d}${d}:${d}${d}`);
