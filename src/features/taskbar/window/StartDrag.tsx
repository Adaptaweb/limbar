import { flushSync } from "react-dom";
import type { PointerEvent as ReactPointerEvent, ReactNode, RefObject } from "react";
import { stillWanted } from "../../../design/stillRule";
import { settings } from "../../../settings/store";
import { FOLDER_REST, dropOnBar, intoFolder, moveInFolder, nextName, takeOut, type Folder } from "../folderModel";
import { startDrag, type GridBox } from "../panel";
import { dragThreshold } from "../panelModel";
import { gridDrop, moved, placeFor } from "../start/gridDrop";
import { editPins } from "../start/store";
import { folderLabel } from "./FolderPanel";
import { startPress } from "./press";

/** How near the grid's top or bottom the pointer scrolls it, and by how much each step, px. */
const EDGE = 28;
const STEP = 9;
/** The pointer may leave the grid by this much and still drop in it, px. */
const SLACK = 16;
/** A pin making way for the dragged one, and the dragged one going to its place once let go, ms. */
const WAY_MS = 260;
const SETTLE_MS = 200;
const EASE = "cubic-bezier(0.2, 0.85, 0.25, 1)";

export const still = () => stillWanted(matchMedia("(prefers-reduced-motion: reduce)").matches, settings.get().display.keepMotion);
const boxOf = (r: DOMRect): GridBox => ({ x: r.x, y: r.y, w: r.width, h: r.height });
const within = (r: GridBox, x: number, y: number, by: number) => x >= r.x - by && x <= r.x + r.w + by && y >= r.y - by && y <= r.y + r.h + by;

/** Ends at once a drop that still settles, so the next press finds the grid as it will be. */
let settleNow: (() => void) | null = null;

/**
 * A press on a pin or a folder of the Start menu's grid that may become a drag. The others make way for it as it goes, and it lands in
 * the gap. An app held on the middle of another place for FOLDER_REST goes into that folder, or makes one of the two, as on the bar;
 * inside an open `folder` it only changes its place there, and on the folder's name it leaves the folder. Anywhere else, or with Esc,
 * it goes back.
 *
 * The cells keep their order in the document until the drop, since the pressed one holds the pointer: they are moved with `translate`,
 * from the places the grid gave them (`offsetLeft`, which no transform changes).
 */
export function pressPin(e: ReactPointerEvent<HTMLElement>, id: string, folder: Folder | undefined): void {
  if (e.button !== 0) return;
  settleNow?.();
  const grid = e.currentTarget.closest<HTMLElement>("[data-grid]");
  // A finger scrolls the grid; its pins move from their menu.
  if (!grid || e.pointerType === "touch") return;
  const rtl = document.documentElement.dir === "rtl";
  const cells = [...grid.querySelectorAll<HTMLElement>("[data-cell]:not([data-loose])")];
  const keys = cells.map((c) => c.dataset.cell ?? "");
  const from = keys.indexOf(id);
  if (from < 0) return;
  const folds = !folder && !id.startsWith("folder:");
  // A positioned grid (the whole screen's) is what its cells' offsets count from; any other shares its own origin with them.
  const origin = cells[from].offsetParent === grid ? { x: 0, y: 0 } : { x: grid.offsetLeft, y: grid.offsetTop };
  const spots = cells.map((c) => ({ x: c.offsetLeft - origin.x, y: c.offsetTop - origin.y, w: c.offsetWidth, h: c.offsetHeight }));
  // The middle of the icon in its cell, where the dragged one settles. As a share of the cell on screen: the pressed cell is scaled, which
  // also makes it what its icon's `offsetTop` counts from.
  const cellBox = cells[from].getBoundingClientRect(), iconBox = cells[from].firstElementChild?.getBoundingClientRect();
  const iconY = iconBox && cellBox.height ? ((iconBox.y + iconBox.height / 2 - cellBox.y) / cellBox.height) * spots[from].h : spots[from].h / 2;

  let pos = from, target: "out" | string | null = null;
  let resting: string | null = null, armed = false, rest = 0, scroll = 0;
  let pointer = { x: 0, y: 0 };

  /** The grid's places on screen now, as it is scrolled. */
  const slots = (): GridBox[] => {
    const r = grid.getBoundingClientRect(), s = r.width / grid.offsetWidth || 1;
    return spots.map((c) => ({ x: r.x + (c.x - grid.scrollLeft) * s, y: r.y + (c.y - grid.scrollTop) * s, w: c.w * s, h: c.h * s }));
  };
  const makeWay = (to: number) => {
    if (to === pos) return;
    pos = to;
    const order = moved(keys, from, pos);
    cells.forEach((c, i) => {
      const spot = spots[order.indexOf(keys[i])];
      c.style.transition = still() ? "none" : `translate ${WAY_MS}ms ${EASE}`;
      c.style.translate = `${spot.x - spots[i].x}px ${spot.y - spots[i].y}px`;
    });
  };
  const hold = (key: string | null) => {
    if (key === resting) return;
    window.clearTimeout(rest);
    resting = key;
    armed = false;
    if (key) rest = window.setTimeout(() => ((armed = true), aim()), FOLDER_REST);
  };
  /** `dropped`: let go, so the middle of a place that has not armed counts for its nearer side. */
  const aim = (dropped = false) => {
    const { x, y } = pointer;
    target = null;
    let ring: GridBox | null = null;
    const out = folder && document.querySelector("[data-start-out]");
    const name = out ? boxOf(out.getBoundingClientRect()) : null;
    const at = slots();
    const hit = within(boxOf(grid.getBoundingClientRect()), x, y, SLACK) ? gridDrop(at, x, y, rtl) : null;
    if (name && within(name, x, y, 4)) {
      hold(null);
      target = "out";
      ring = name;
    } else if (!hit) {
      hold(null);
      makeWay(from);
    } else {
      const over = folds && hit.over !== null && hit.over !== pos ? moved(keys, from, pos)[hit.over] : null;
      if (!dropped) hold(over);
      if (over && armed) {
        target = over;
        ring = at[hit.over!];
      } else if (!over || dropped) makeWay(placeFor(hit.at, pos));
    }
    startDrag.set({ id, x, y, ring });
  };

  /** Writes the drop and hands the grid back to its own layout; what stands elsewhere after that glides there. */
  const commit = (write: (() => void) | null) => {
    const was = new Map(cells.map((c) => [c, c.getBoundingClientRect()]));
    flushSync(() => {
      write?.();
      startDrag.set(null);
    });
    const scale = grid.getBoundingClientRect().width / grid.offsetWidth || 1;
    for (const c of cells) {
      c.style.transition = "none";
      c.style.translate = "";
    }
    for (const [c, r] of was) {
      if (!c.isConnected) continue;
      const now = c.getBoundingClientRect();
      c.style.transition = "";
      const dx = (r.x - now.x) / scale, dy = (r.y - now.y) / scale;
      if (!still() && c.dataset.cell !== id && Math.hypot(dx, dy) > 1) c.animate([{ translate: `${dx}px ${dy}px` }, { translate: "0 0" }], { duration: WAY_MS, easing: EASE });
    }
  };

  startPress(e, {
    threshold: dragThreshold(e.pointerType),
    onDrag: (x, y) => {
      pointer = { x, y };
      scroll ||= window.setInterval(() => {
        const r = grid.getBoundingClientRect(), was = grid.scrollTop;
        if (pointer.x < r.left || pointer.x > r.right) return;
        if (pointer.y < r.top + EDGE && pointer.y > r.top - EDGE) grid.scrollTop -= STEP;
        else if (pointer.y > r.bottom - EDGE && pointer.y < r.bottom + EDGE) grid.scrollTop += STEP;
        if (grid.scrollTop !== was) aim();
      }, 16);
      aim();
    },
    onEnd: (cancelled) => {
      window.clearTimeout(rest);
      window.clearInterval(scroll);
      if (!startDrag.get()) return;
      if (cancelled) {
        target = null;
        makeWay(from);
      } else aim(true);
      const ring = cancelled ? null : (startDrag.get()?.ring ?? null);
      const into = target, before = moved(keys, from, pos)[pos + 1] ?? grid.dataset.next ?? null, same = pos === from;
      const write = cancelled
        ? null
        : into === "out"
          ? () => editPins((p) => takeOut(p, id))
          : into
            ? () => editPins((p) => intoFolder(p, id, into, crypto.randomUUID(), nextName(p.folders, folderLabel)))
            : same
              ? null
              : () => editPins((p) => (folder ? moveInFolder(p, id, before === null ? folder.apps.length : folder.apps.indexOf(before)) : dropOnBar(p, id, before)));
      if (still()) return commit(write);
      const spot = slots()[pos], s = spot.h / (spots[pos].h || 1);
      startDrag.set(ring ? { id, x: ring.x + ring.w / 2, y: ring.y + (into === "out" ? ring.h / 2 : iconY * s), ring, settle: "into" } : { id, x: spot.x + spot.w / 2, y: spot.y + iconY * s, ring: null, settle: "place" });
      const timer = window.setTimeout(() => settleNow?.(), SETTLE_MS);
      settleNow = () => {
        window.clearTimeout(timer);
        settleNow = null;
        commit(write);
      };
    },
  });
}

/** The dragged pin under the pointer (`icon`) and the ring round what would take it, in the menu's own px: the panel is drawn at Crest's scale. */
export function StartDragLayer({ root, icon }: { root: RefObject<HTMLElement | null>; icon: (id: string) => ReactNode }) {
  const drag = startDrag.use();
  const el = root.current;
  if (!drag || !el) return null;
  const box = el.getBoundingClientRect(), scale = box.width / el.offsetWidth || 1;
  const { ring, settle } = drag;
  const px = (v: number) => v / scale;
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 z-30">
      {ring && <span className="absolute rounded-[14px] bg-fill-2 ring-2 ring-accent" style={{ left: px(ring.x - box.left), top: px(ring.y - box.top), width: px(ring.w), height: px(ring.h) }} />}
      <span
        className="absolute top-0 left-0 drop-shadow-[0_6px_12px_rgb(0_0_0/0.4)]"
        style={{
          transform: `translate(${px(drag.x - box.left)}px, ${px(drag.y - box.top)}px) translate(-50%, -50%) scale(${settle === "into" ? 0.4 : settle ? 1 : 1.12})`,
          opacity: settle === "into" ? 0 : 1,
          transition: settle ? `transform ${SETTLE_MS}ms ${EASE}, opacity ${SETTLE_MS}ms ease-in` : undefined,
        }}
      >
        {icon(drag.id)}
      </span>
    </div>
  );
}
