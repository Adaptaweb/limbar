import { useEffect } from "react";
import { createStore } from "../../../lib/store";
import { AppIcon } from "../../launcher/AppIcon";
import { folderGrid } from "../folderModel";
import { mainColour, startGlyph, startRadius, type StartLook } from "../start/look";
import type { CellIcon } from "./AppsPanel";

/** The main colour of each picture read so far, by its data URL: null for one without a colour. */
const colours = createStore<Record<string, string | null>>({});
const reading = new Set<string>();
/** A picture is read this small: its main colour needs no more. */
const READ_PX = 24;

function readColour(src: string): void {
  if (src in colours.get() || reading.has(src)) return;
  reading.add(src);
  const img = new Image();
  img.onload = () => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = READ_PX;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx?.drawImage(img, 0, 0, READ_PX, READ_PX);
    const c = ctx && mainColour(ctx.getImageData(0, 0, READ_PX, READ_PX).data);
    colours.set((all) => ({ ...all, [src]: c ? `rgb(${c.join(" ")})` : null }));
    reading.delete(src);
  };
  img.onerror = () => reading.delete(src);
  img.src = src;
}

const GRAY = { filter: "grayscale(1)" };

/**
 * An app in the Start menu's grid as its look says (start/look.ts): the icon as the app drew it, or on a plate; with `minis` a folder,
 * its first four apps two by two on a plate of the same shape.
 */
export function StartIcon({ src, minis, look, size }: { src?: CellIcon; minis?: CellIcon[]; look: StartLook; size: number }) {
  const { shape, plate, gray } = look;
  const read = !minis && shape !== "original" && plate === "app" && !gray && src ? src : null;
  const own = colours.use()[read ?? ""];
  useEffect(() => {
    if (read) readColour(read);
  }, [read]);
  if (!minis && shape === "original")
    return (
      <span className="flex shrink-0" style={gray ? GRAY : undefined}>
        <AppIcon src={src} size={size} />
      </span>
    );
  // The app's colour thinned over the surface: strong enough to tell apps apart, light enough for an icon of that same colour.
  const tint = minis ? null : plate === "accent" ? "var(--color-accent)" : own;
  const box = { width: size, height: size, borderRadius: startRadius(shape, size), ...(tint ? { background: `color-mix(in srgb, ${tint} 34%, transparent)` } : {}), ...(gray && plate !== "accent" ? GRAY : {}) };
  // In a circle the four would touch its edge.
  const inner = shape === "circle" ? Math.round(size * 0.76) : size;
  const { mini, pad } = folderGrid(inner);
  return (
    <span aria-hidden className={`grid shrink-0 place-content-center ${tint ? "" : "bg-fill-2"}`} style={minis ? { ...box, gap: pad, gridTemplateColumns: `repeat(2, ${mini}px)`, gridAutoRows: mini } : box}>
      {minis ? (
        minis.slice(0, 4).map((m, i) => <AppIcon key={i} src={m} size={mini} />)
      ) : (
        <span className="flex" style={gray ? GRAY : undefined}>
          <AppIcon src={src} size={startGlyph(shape, size)} />
        </span>
      )}
    </span>
  );
}
