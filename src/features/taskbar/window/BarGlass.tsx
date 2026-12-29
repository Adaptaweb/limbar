// The bar's live glass (docs/themes.md, Glass): its shapes drawn over a live copy of the screen behind them (src/notch/glass/live.ts),
// with the closed notch's thin glass (Glass) or the widgets' (Liquid Glass +, glassPlusShader.ts), under the veil of the bar's surface.
// Nothing runs at rest: the canvas draws for a frame from Rust, new props, a change of the glass's look or of the theme, never in a loop.

import { useEffect, useLayoutEffect, useRef } from "react";
import { cancelFrame, frame, motion, useReducedMotion, type MotionStyle } from "motion/react";
import { design } from "../../../design/design";
import { createStore } from "../../../lib/store";
import { freeCopy, storeCopy, type Copy } from "../../../notch/glass/copy";
import { dropLive, liveFrame, liveSupport, setLiveRenderer, wantLive } from "../../../notch/glass/live";
import { contrastMore, reducedTransparency } from "../../../notch/glass/media";
import { GLASS, lodFor, parseTint, textureMap } from "../../../notch/glass/params";
import { DOWN_FS, program } from "../../../notch/glass/shader";
import { viewMetrics } from "../../../notch/viewZoom";
import type { GlassZone } from "../../../platform/native";
import { status } from "../../../platform/services";
import { settings } from "../../../settings/store";
import { acrylicVeil, backdropThemes } from "../../themes/followBar";
import { glTone } from "../../themes/micaTone";
import { useMica } from "../../themes/mica";
import { activeTheme, darkInk, forcedColors, useClosedInk } from "../../themes/store";
import { GLASS_PLUS, plusPanelRim, plusSliders, plusTarget } from "../glassPlus";
import { barDecor, barLook, barNeed, barRadius, barVeil, glassArea, glassShapes, plusShapes, themeVeils, type BarLook, type Box } from "../look";
import { dockReach } from "../dockSpread";
import { useBarEdge } from "./barEdge";
import { dockMoved, movedBoxes } from "./dock";
import type { BarEdge, BarShape } from "../model";
import { barShown, useBarSettings } from "../store";
import { panelGlass, type PanelSurface } from "./BarPanel";
import { BAR_PLUS_FS } from "./glassPlusShader";
import { BAR_FS, MAX_RECTS } from "./glassShader";

const ATTRS: WebGLContextAttributes = {
  alpha: true,
  premultipliedAlpha: true,
  antialias: false,
  depth: false,
  stencil: false,
  preserveDrawingBuffer: false,
  powerPreference: "low-power",
  failIfMajorPerformanceCaveat: true,
};

/** The blur level behind the whole screen's Start menu, at 100 % scale. */
const WHOLE_LOD = 4.2;

/** The page is on screen: a bar hidden (the shortcut, a full-screen app) runs no copy. Rust may hide the window without WebView2 telling
 * the page, so the bar's own shown state (barShown, from Rust) counts too. */
const pageShown = createStore(document.visibilityState === "visible");
document.addEventListener("visibilitychange", () => pageShown.set(document.visibilityState === "visible"));

/** Energy saver is on (sysevents.rs): the glass stops, as all of it does. The notch keeps its own in the status alerts, which run only there. */
const saver = createStore(false);
status.onPower((p) => saver.set(p.saver === true));

/** The open panel the glass also draws under (Panels with the bar's design): its final box, its drawn shape and its corners. */
type PanelGlass = NonNullable<ReturnType<typeof panelGlass.get>>;

interface Props { shape: BarShape; boxes: Box[]; radius: number; veil: number; dark: boolean; look: BarLook; panel: PanelGlass | null }

/**
 * The bar's surface (design 6.2, 6.3) for the shape's boxes (the bar, the capsule or the tiles): the CSS background to draw, the veil
 * alone for a tile the glass does not draw (`plain`), and the glass's props while the glass may show (null otherwise). The veil is the
 * same with the glass showing or not, so the bar keeps its tone when the glass comes and goes; reduced transparency, more contrast or
 * forced colours make it opaque. `ink` is the tokens the bar and its menus wear (Dark's under Liquid Glass +, and on the Notch surface
 * unless the theme colours the closed notch, useClosedInk), `radius` the corners for the shape and its look; both follow the look
 * (barLook: the choice and whether the live copy can run), never whether the glass shows. A bar `slid` off the screen (useAutoHide)
 * runs no glass, as a hidden one. `panel` is what the panels above the bar wear: under Liquid Glass + (the look, not whether it shows)
 * the bar's ink, fill included, and a CSS rim light; otherwise nothing, and they keep the theme's colours. `look` is barLook's.
 * Under Mica (mica.ts) the background is the desktop's blurred picture, on the bar, its tiles and its panels.
 */
/** The browser demo's bar (src/dev/demoBar.tsx) clears its glass past the theme's clearest veil, to show the wallpaper; null in the app. */
export const demoClearest = createStore<number | null>(null);

export function useBarSurface(
  boxes: Box[],
  slid: boolean,
): { look: BarLook; background: string; plain: string; decor: string | undefined; ink: Record<string, string> | undefined; radius: number; panel: PanelSurface | undefined; glass: Props | null } {
  const { themes, behavior } = settings.use();
  const taskbar = useBarSettings();
  const { shape, surface, transparency, glass, height, border, shadow, panelsFollow } = taskbar;
  const openPanel = panelGlass.use();
  // The whole screen's Start menu always wears the bar's surface: the theme's opaque one would hide the desktop behind it.
  const whole = openPanel?.whole === true, follows = panelsFollow || whole;
  const panel = follows ? openPanel : null;
  const edge = useBarEdge();
  const micas = useMica(edge), mica = micas && (surface === "notch" ? micas.closed : micas.open);
  const theme = activeTheme.use();
  const closed = useClosedInk(undefined);
  const supported = liveSupport.use()?.supported === true;
  const lessTransparency = reducedTransparency.use(), moreContrast = contrastMore.use(), forced = forcedColors.use();
  const reduced = lessTransparency || moreContrast || forced;
  const page = pageShown.use(), bar = barShown.use(), saving = saver.use(), live = liveFrame.use();
  const { dpr } = viewMetrics.use();
  const appDesign = design.use();
  const look = barLook(taskbar, supported, appDesign);
  // Liquid Glass +: the closed notch's ink whatever the theme and the background, white content as on the widgets, over the glass and over its fallback veil.
  const ink = look === "plus" ? { ...darkInk(), "--accent": darkInk()["--theme-accent"] } : surface === "notch" ? closed : undefined;
  const radius = barRadius(shape, height, look);
  const dark = ink ? true : theme.dark;
  const veils = themeVeils(ink ?? theme.vars), floor = demoClearest.use();
  if (floor !== null) veils.clearest = Math.min(veils.clearest, floor);
  // Acrylic has a veil of its own; where its live copy cannot run, the bar keeps the safe one.
  const own = supported && !reduced ? acrylicVeil(themes) : null;
  const veil = own ?? barVeil({ transparency, glass: glass && supported, reduced, ...veils });
  const on = glass && supported && !reduced && page && bar && !slid && !saving;
  // With the Dock effect the copy reaches as far as the bar can grow, so it never starts anew under the pointer.
  const grows = taskbar.magnify && taskbar.dockEffect && (shape === "capsule" || shape === "tiles") ? dockReach(taskbar.iconSize) : 0;
  const reach = grows ? boxes.map((b) => ({ ...b, x: b.x - grows, w: b.w + 2 * grows })) : boxes;
  const need = on ? barNeed(panel ? [...reach, panel.box] : reach, dpr) : null;
  const needKey = JSON.stringify(need);
  useEffect(() => wantLive(need), [needKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const color = surface === "notch" ? "var(--notch-closed)" : "var(--color-notch)";
  const plain = mica ?? `color-mix(in srgb, ${color} ${veil * 100}%, transparent)`;
  // With no blur under it, the whole screen's veil hides the windows behind its icons and their names.
  const wholeVeil = `color-mix(in srgb, ${color} ${Math.max(veil, 0.9) * 100}%, transparent)`;
  const plusRim = look === "plus" ? (!forced && plusPanelRim(themes.glassRim, 1 / (dpr * (behavior.scale / 100)))) || undefined : undefined;
  const panelSurface = (): PanelSurface | undefined => {
    if (!follows) return look === "plus" ? { ink, rim: plusRim } : undefined;
    const outline = forced ? undefined : barDecor({ border, shadow: "none", plus: look === "plus", shape: "floating", edge });
    return { ink, rim: plusRim ?? (outline ? { boxShadow: outline } : undefined), ...(mica ? { mica } : { fill: on && live && panel ? "transparent" : whole ? wholeVeil : plain }) };
  };
  return {
    look,
    background: on && live ? "transparent" : plain,
    plain,
    // Forced colours draw their own edges; the outline and the shadow would only add to them.
    decor: forced ? undefined : barDecor({ border, shadow, plus: look === "plus", shape, edge }),
    ink,
    radius,
    // One device px inside the panel's zoom (Crest's Scale); no white ring over forced colours' own. Following the bar, the panel takes
    // its surface too: its veil, clear over the glass (drawn by BarGlass under it), and its outline.
    panel: panelSurface(),
    glass: on && boxes.length ? { shape, boxes, radius, veil, dark, look, panel } : null,
  };
}

/**
 * The canvas behind the bar, as wide as the window and down to its bottom from GLASS.zoneMargin over the shapes. `style`: the shape's
 * slide and fade under Slide and fade (#110), so the glass moves and fades with it.
 */
export function BarGlass({ style, ...props }: Props & { style?: MotionStyle }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const reduced = useReducedMotion() === true;
  const edge = useBarEdge();
  const { dpr } = viewMetrics.use();
  // Read by the drawing, which runs outside React.
  const now = useRef({ ...props, reduced, edge });
  now.current = { ...props, reduced, edge };
  const redraw = useRef(() => {});
  // Liquid Glass + links its own program, so turning it on or off sets the canvas up again, as for a slide (the same canvas gives back
  // the same context, and `stop` loses it only once the canvas is gone). Crest's and Material's Glass share one, and keep it.
  useLayoutEffect(() => {
    const g = startBarGlass(canvas.current!, now);
    redraw.current = g.redraw;
    return () => {
      redraw.current = () => {};
      g.stop();
    };
  }, [props.look === "plus"]);
  const { shape, boxes, radius, veil, dark, look, panel } = props;
  // A new look's first paint finds no copy and clears, so the old look's last frame goes at once.
  useLayoutEffect(() => redraw.current(), [shape, boxes, radius, veil, dark, reduced, dpr, look, edge, panel]);
  return <motion.canvas ref={canvas} aria-hidden width={1} height={1} className="pointer-events-none absolute left-0" style={style} />;
}

type Tint = NonNullable<ReturnType<typeof parseTint>>;

function setup(gl: WebGL2RenderingContext, look: BarLook) {
  const down = program(gl, DOWN_FS), main = program(gl, look === "plus" ? BAR_PLUS_FS : BAR_FS);
  if (!down || !main) return null;
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  return { down, main, vao, fbo: gl.createFramebuffer() };
}

/** Where the panel's shapes are this instant and how opaque: a paint is due when it changes. */
const panelAt = ({ el, also, fade }: PanelGlass) =>
  [el, ...(also ? [also] : [])].map((e) => e.getBoundingClientRect()).map((r) => `${r.left}|${r.top}|${r.width}|${r.height}`).join("|") + `|${fade?.get() ?? 1}`;

function startBarGlass(canvas: HTMLCanvasElement, now: { current: Props & { reduced: boolean; edge: BarEdge } }) {
  // One context per element: StrictMode's second mount of the same canvas gets the same one back. Without one no renderer is set, no
  // copy runs and the bar keeps its CSS surface.
  const gl = canvas.getContext("webgl2", ATTRS);
  let gpu = gl && setup(gl, now.current.look);
  if (!gl || !gpu) return { redraw() {}, stop() {} };

  const copy: Copy = { tex: null, w: 0, h: 0, levels: 0, meta: null };
  const maxSize: number = gl.getParameter(gl.MAX_TEXTURE_SIZE);
  // The veil's colour and the rim's, read from the canvas's own style (the bar's ink on the Notch surface), again after a change.
  let tokens: { tint: Tint; rim: Tint } | null = null, stale = true;
  // The panel's shape as last drawn: while it springs, a frame loop draws again each time it has moved (follow).
  let drawnPanel = "";
  const rects = new Float32Array(MAX_RECTS * 4);

  const clear = () => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
  };

  const paint = () => {
    if (!gpu || gl.isContextLost()) return;
    if (stale) {
      const css = getComputedStyle(canvas), tint = parseTint(css.getPropertyValue("--glass-tint")), rim = parseTint(css.getPropertyValue("--glass-rim"));
      tokens = tint && rim ? { tint, rim } : null;
      stale = false;
    }
    const { shape, radius, veil, dark, reduced, look, edge, panel } = now.current;
    const boxes = movedBoxes(shape, now.current.boxes);
    const plus = look === "plus";
    const drawn = plus ? plusShapes(shape, boxes, edge) : { rects: glassShapes(shape, boxes, edge).rects, dock: 0 };
    const shapes = drawn.rects.slice(0, MAX_RECTS);
    // No shapes (every box zero-sized) would put the top at Infinity.
    if (!shapes.length) return clear();
    // Sized here, when the shapes change: never per frame. The panel's final box counts, so its springing shape stays inside.
    const dpr = devicePixelRatio, { top, h } = glassArea(edge, panel ? [...shapes, panel.box] : shapes, innerHeight, GLASS.zoneMargin);
    const pw = Math.round(innerWidth * dpr), ph = Math.max(1, Math.round(h * dpr));
    // The shapes are in the page's px; the canvas sits in its container, which starts at 0 in the bar's window and lower in the browser
    // demo, where the bar is a layer along the bottom of the notch's page (src/dev/demoBar.tsx).
    const at = top - (canvas.offsetParent?.getBoundingClientRect().top ?? 0);
    if (canvas.width !== pw || canvas.height !== ph || canvas.style.top !== `${at}px`) {
      canvas.width = pw;
      canvas.height = ph;
      Object.assign(canvas.style, { top: `${at}px`, width: `${innerWidth}px`, height: `${h}px` });
    }
    if (!copy.meta || !tokens) return clear();
    const { u, p } = gpu.main, map = textureMap({ left: 0, top }, 1, dpr, copy.meta), sliders = backdropThemes(settings.get().themes);
    rects.fill(0);
    shapes.forEach((r, i) => rects.set([r.x, r.y - top, r.w, r.h], i * 4));
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(p);
    gl.bindTexture(gl.TEXTURE_2D, copy.tex);
    gl.uniform2f(u.uRes, canvas.width, canvas.height);
    gl.uniform1f(u.uDpr, dpr);
    gl.uniform2f(u.uTexScale, ...map.scale);
    gl.uniform2f(u.uTexOffset, ...map.offset);
    gl.uniform4fv(u["uRects[0]"], rects);
    gl.uniform1i(u.uCount, shapes.length);
    gl.uniform1f(u.uRadius, radius);
    gl.uniform1f(u.uFade, 1);
    // The whole screen's Start menu: no lens and no rim at the screen's edges, a strong blur, one even veil.
    const whole = panel?.whole === true, frost = Math.log2(dpr) + WHOLE_LOD;
    if (plus) {
      const s = plusSliders(sliders, dpr);
      gl.uniform1f(u.uDocked, drawn.dock);
      gl.uniform2f(u.uLens, s.strength, reduced ? GLASS.maxShiftReduced : 1e4);
      gl.uniform2f(u.uLod, ...s.lod);
      gl.uniform1f(u.uVeilLod, Math.log2(dpr) + GLASS_PLUS.veilLevel);
      gl.uniform3f(u.uTint, tokens.tint[0], tokens.tint[1], tokens.tint[2]);
      gl.uniform1f(u.uTarget, plusTarget(tokens.tint, veil));
      gl.uniform1f(u.uSpec, s.spec);
    } else {
      gl.uniform1f(u.uBand, GLASS.closedBand);
      gl.uniform1f(u.uThick, GLASS.closedThick);
      gl.uniform1f(u.uMaxShift, ((reduced ? GLASS.maxShiftReduced : GLASS.maxShift) * sliders.glassRefraction) / 100);
      gl.uniform2f(u.uLod, ...lodFor(dpr, sliders.glassFrost));
      const [r, g, b] = sliders.backdrop === "acrylic" ? glTone(tokens.tint) : tokens.tint;
      gl.uniform4f(u.uVeil, r, g, b, veil);
      gl.uniform4f(u.uRim, tokens.rim[0], tokens.rim[1], tokens.rim[2], (tokens.rim[3] * sliders.glassRim) / 100);
      gl.uniform1f(u.uHair, dark ? GLASS.hairDark : GLASS.hairLight);
      gl.uniform1f(u.uEdgeFade, 1);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    // The open panel, over the same copy and in the same look, as its shape is drawn this instant: blended over the bar's pass, or
    // under it when it takes the whole screen.
    const shown = panel?.el.isConnected ? panel.el.getBoundingClientRect() : null;
    const also = shown && panel?.also?.isConnected ? panel.also.getBoundingClientRect() : null;
    drawnPanel = shown ? panelAt(panel!) : "";
    if (shown && shown.width > 1 && shown.height > 1) {
      rects.fill(0);
      rects.set([shown.left, shown.top - top, shown.width, shown.height], 0);
      if (also) rects.set([also.left, also.top - top, also.width, also.height], 4);
      gl.uniform4fv(u["uRects[0]"], rects);
      gl.uniform1i(u.uCount, also ? 2 : 1);
      gl.uniform1f(u.uRadius, panel!.radius);
      gl.uniform1f(u.uFade, Math.min(1, Math.max(0, panel!.fade?.get() ?? 1)));
      if (plus) gl.uniform1f(u.uDocked, 0);
      if (whole) {
        gl.uniform2f(u.uLod, frost, frost);
        if (plus) {
          gl.uniform2f(u.uLens, 0, 0);
          gl.uniform1f(u.uVeilLod, 16);
          gl.uniform1f(u.uSpec, 0);
        } else {
          gl.uniform1f(u.uMaxShift, 0);
          gl.uniform4f(u.uRim, 0, 0, 0, 0);
          gl.uniform1f(u.uHair, 0);
        }
      }
      gl.enable(gl.BLEND);
      if (whole) gl.blendFunc(gl.ONE_MINUS_DST_ALPHA, gl.ONE);
      else gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.disable(gl.BLEND);
    }
  };
  // A throw in a frame's callback stops Motion's whole frame loop: the glass gives up instead, and the bar keeps its CSS surface.
  const draw = () => {
    try {
      paint();
    } catch {
      setLiveRenderer(null);
      // Its last image would stay under the CSS surface; a lost context can throw here too.
      try {
        clear();
      } catch {
        /* nothing left to show */
      }
    }
  };

  const uploadLive = (m: GlassZone, bytes: Uint8Array) => {
    if (!gpu || gl.isContextLost() || Math.max(m.w, m.h) > maxSize) return false;
    storeCopy(gl, gpu, copy, m, bytes);
    frame.render(draw);
    return true;
  };
  const freeLive = () => {
    freeCopy(gl, copy);
    copy.meta = null;
    frame.render(draw);
  };
  const renderer = { uploadLive, freeLive };

  // No copy can be drawn until the context is back: the live session stops meanwhile (live.ts).
  const onLost = (e: Event) => {
    e.preventDefault();
    dropLive();
    setLiveRenderer(null);
  };
  const onRestored = () => {
    freeLive();
    gpu = setup(gl, now.current.look);
    if (gpu) setLiveRenderer(renderer);
  };
  const redraw = () => {
    stale = true;
    frame.render(draw);
  };
  // While a panel is open its shape springs (opening, switching, closing): each frame, a paint only if it moved since the last.
  const follow = () => {
    const { panel } = now.current;
    if (panel && panelAt(panel) !== drawnPanel) draw();
  };
  // Only while a panel is up: at rest nothing runs.
  const loop = () => (panelGlass.get() ? frame.render(follow, true) : (cancelFrame(follow), frame.render(draw)));
  const offPanel = panelGlass.subscribe(loop);
  loop();
  const offDock = dockMoved.subscribe(() => frame.render(draw));
  const offTheme = activeTheme.subscribe(redraw);
  // The glass's look, Settings › Themes: Refraction, Frost and Rim light.
  const lookKey = () => {
    const t = backdropThemes(settings.get().themes);
    return `${t.glassRefraction}|${t.glassFrost}|${t.glassRim}`;
  };
  let look = lookKey();
  const offLook = settings.subscribe(() => {
    if (lookKey() === look) return;
    look = lookKey();
    frame.render(draw);
  });
  // A theme crossfades its tokens (themes.css): read again once it ends.
  const onFaded = (e: TransitionEvent) => {
    if (e.target === document.documentElement && e.propertyName.startsWith("--glass")) redraw();
  };
  document.documentElement.addEventListener("transitionend", onFaded);
  canvas.addEventListener("webglcontextlost", onLost);
  canvas.addEventListener("webglcontextrestored", onRestored);
  setLiveRenderer(renderer);

  const stop = () => {
    offDock();
    offTheme();
    offLook();
    document.documentElement.removeEventListener("transitionend", onFaded);
    cancelFrame(draw);
    cancelFrame(follow);
    offPanel();
    canvas.removeEventListener("webglcontextlost", onLost);
    canvas.removeEventListener("webglcontextrestored", onRestored);
    setLiveRenderer(null);
    freeCopy(gl, copy);
    copy.meta = null;
    if (gpu) {
      gl.deleteProgram(gpu.down.p);
      gl.deleteProgram(gpu.main.p);
      gl.deleteVertexArray(gpu.vao);
      gl.deleteFramebuffer(gpu.fbo);
    }
    // StrictMode mounts the same canvas again at once, and a lost context cannot be had back from it: lost only once the canvas is gone.
    window.setTimeout(() => {
      if (!canvas.isConnected) gl.getExtension("WEBGL_lose_context")?.loseContext();
    }, 0);
  };

  return { redraw, stop };
}
