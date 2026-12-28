import { animate } from "motion/react";
import { flushSync } from "react-dom";
import { fade, springs } from "../../../design/motion";
import { still } from "./StartDrag";

/** How small a grid starts in its folder's icon at least, and how far the one round it moves aside: past 1, as if the pointer went in. */
const SMALL = 0.25;
const NEAR = 1.12;
/** A closing folder is seen on its way into the icon before it fades, s. */
const LINGER = 0.1;

/** Ends at once what still runs, so a quick second click starts from the menu as it is. */
let finish: (() => void) | null = null;
/** How far the pins were scrolled as the folder opened: they come back there, with its icon in sight. */
let scrolled = 0;

/** What shows the folder: the grid itself, which the pins share (`data-folder-view`), or on the whole screen the layer over them, whose panel is a `data-folder-box`. */
const viewOf = (root: HTMLElement) => root.querySelector<HTMLElement>("[data-folder-view]");
const boxOf = (view: HTMLElement) => view.querySelector<HTMLElement>("[data-folder-box]");

/** A still picture of `view` laid over it, which goes on after React took the view itself away. Nothing in it can be clicked or found. */
function pictureOf(root: HTMLElement, view: HTMLElement): HTMLElement {
  const picture = view.cloneNode(true) as HTMLElement;
  const from = root.getBoundingClientRect(), at = view.getBoundingClientRect(), k = from.width / root.offsetWidth || 1;
  for (const el of [picture, ...picture.querySelectorAll<HTMLElement>("*")]) for (const name of ["data-folder-view", "data-grid", "data-cell", "data-start-out", "data-start-keep", "id"]) el.removeAttribute(name);
  picture.setAttribute("aria-hidden", "true");
  picture.inert = true;
  Object.assign(picture.style, { position: "absolute", inset: "auto", left: `${(at.x - from.x) / k}px`, top: `${(at.y - from.y) / k}px`, width: `${view.clientWidth}px`, height: `${view.clientHeight}px`, margin: "0", overflow: "hidden", pointerEvents: "none", zIndex: "20" });
  root.append(picture);
  picture.scrollTop = view.scrollTop;
  return picture;
}

/**
 * Opens or closes the folder `key` of the Start menu (`swap` changes the state): its apps grow out of its icon and go back into it, while
 * the pins, where the two share their place, move past and return. With reduced motion the two only fade.
 */
export function zoomFolder(root: HTMLElement | null, key: string, opening: boolean, swap: () => void): void {
  finish?.();
  if (!root) return swap();
  const icon = () => root.querySelector(`[data-cell="${CSS.escape(key)}"]`)?.firstElementChild?.getBoundingClientRect();
  let at = opening ? icon() : undefined;
  const old = viewOf(root), picture = old && pictureOf(root, old);
  if (opening) scrolled = old?.scrollTop ?? 0;
  flushSync(swap);
  const now = viewOf(root);
  if (!opening) {
    if (now) now.scrollTop = scrolled;
    at = icon();
  }

  const running: ReturnType<typeof animate>[] = [];
  const touched: HTMLElement[] = [];
  /** `view` fades, and its panel or the grid itself goes from one scale to the other about the folder's icon. */
  const go = (view: HTMLElement, inside: boolean, comes: boolean) => {
    const el = boxOf(view) ?? view, r = el.getBoundingClientRect();
    touched.push(view, el);
    // Motion starts at the next frame: what comes is put at its start now, or it would show whole until then.
    if (comes) view.style.opacity = "0";
    running.push(animate(view, { opacity: comes ? [0, 1] : [1, 0] }, inside && !comes ? { ...fade, delay: LINGER } : fade));
    if (still() || !at || !r.width) return;
    const k = r.width / el.offsetWidth || 1, away = inside ? Math.max(el === view ? SMALL : 0, at.width / r.width) : NEAR;
    el.style.transformOrigin = `${(at.x + at.width / 2 - r.x) / k}px ${(at.y + at.height / 2 - r.y) / k}px`;
    if (comes) el.style.transform = `scale(${away})`;
    running.push(animate(el, { transform: comes ? [`scale(${away})`, "scale(1)"] : ["scale(1)", `scale(${away})`] }, opening ? springs.morph : springs.close));
  };
  if (picture) go(picture, !opening, false);
  if (now) go(now, opening, true);
  const name = opening && root.querySelector<HTMLElement>("[data-start-out]");
  if (name) {
    touched.push(name);
    name.style.opacity = "0";
    running.push(animate(name, { opacity: [0, 1] }, fade));
  }

  const end = () => {
    if (finish !== end) return;
    finish = null;
    for (const a of running) a.stop();
    picture?.remove();
    for (const el of touched) el.style.opacity = el.style.transform = el.style.transformOrigin = "";
  };
  finish = end;
  // Motion writes the last values a frame after it finishes: cleared once they are there.
  const later = () => requestAnimationFrame(() => requestAnimationFrame(end));
  void Promise.all(running.map((a) => a.finished)).then(later, later);
}
