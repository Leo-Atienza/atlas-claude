// SPDX-License-Identifier: MIT
// ATLAS svg-engine lane (skills/mascot). Framework-agnostic wrapper around the
// Bloub/Maskot face engine in ./engine: frameToSvg() is a string port of
// Maskot's React BeamySvg.tsx, mountMascot() is the browser runtime.
// See ../NOTICE.md for provenance.
import { BotEngine } from "./engine/engine";
import type {
  BotFrame,
  ExpressionId,
  EyeGeometry,
  EyeStyle,
  Look,
  ShapeId,
  StateId,
} from "./engine/bot-types";
import { COLOR_BY_ID, SHAPE_BY_ID, mixHex } from "./engine/skins";
import { EXPRESSION_BY_ID } from "./engine/expressions";
import { EYE_STYLES } from "./engine/eye-styles";
import { STATE_BY_ID } from "./engine/states";
import { NOTIF_BLUE } from "./engine/decor";
import { DEMI_VIEWBOX, RAYON } from "./engine/repere";

export interface MascotLook {
  shape?: ShapeId;
  expression?: ExpressionId;
  eyes?: EyeStyle;
  eyeGeometry?: EyeGeometry;
  state?: StateId;
}

export interface SvgOptions {
  /** Body fill: a palette id from COLORS ("bleu") or any CSS color. */
  color?: string;
  /** Eye fill and the background that depth particles fade toward. */
  paper?: string;
  eyeColor?: string;
  blush?: boolean | number;
  /** Rendered width and height in px; omit for a fluid SVG. */
  size?: number;
  /** Tighter crop that fills the frame (avatars, app icons). */
  portrait?: boolean;
  label?: string;
  /** Prefix for clipPath/gradient ids; unique per document. */
  id?: string;
}

const HEX = /^#[0-9a-f]{6}$/i;
const ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};
// Every option string lands in markup that mountMascot assigns to innerHTML.
const attr = (value: string) => value.replace(/[&<>"']/g, (c) => ESCAPES[c]!);
const n2 = (v: number) => Math.round(v * 100) / 100;

function lookup<T>(map: Map<string, T>, id: string, kind: string): T {
  const value = map.get(id);
  if (!value) throw new Error(`unknown ${kind}: ${id}`);
  return value;
}

function checkEyes(style: string): EyeStyle {
  if (!EYE_STYLES.some((known) => known.id === style))
    throw new Error(`unknown eye style: ${style}`);
  return style as EyeStyle;
}

/** A BotEngine posed with a shape, expression, eye style and motion state. */
export function createMascot(look: MascotLook = {}): BotEngine {
  const state = look.state ?? "idle";
  lookup(STATE_BY_ID, state, "state");
  const engine = new BotEngine(
    RAYON,
    state,
    lookup(SHAPE_BY_ID, look.shape ?? "cercle", "shape").radii,
    lookup(EXPRESSION_BY_ID, look.expression ?? "neutre", "expression"),
  );
  // A start time in the past skips the morph from the default capsule eyes.
  if (look.eyes) engine.setEyes(checkEyes(look.eyes), -10);
  if (look.eyeGeometry) engine.setEyeGeometry(look.eyeGeometry);
  return engine;
}

/** One engine frame as a standalone SVG document string. */
export function frameToSvg(frame: BotFrame, options: SvgOptions = {}): string {
  const color = COLOR_BY_ID.get(options.color ?? "")?.hex ?? options.color ?? "#2563eb";
  const paper = options.paper ?? "#f9f9f9";
  const id = attr(options.id ?? "mascot");
  const fill = attr(color);
  const blush = Number(options.blush ?? 0);
  const half = options.portrait ? 116 : DEMI_VIEWBOX;
  const size = options.size;
  if (size !== undefined && !(Number.isFinite(size) && size > 0))
    throw new Error(`size must be a positive number: ${size}`);
  const canMix = HEX.test(color) && HEX.test(paper);

  const dots = frame.dots.map((dot) => {
    let dotFill = dot.color ?? color;
    let opacity = dot.opacity;
    if (!dot.color && dot.depth !== undefined) {
      // Mixing toward paper by depth equals painting at alpha=depth over a
      // paper background, which keeps CSS colors like currentColor working.
      if (canMix) dotFill = mixHex(paper, color, dot.depth);
      else opacity *= dot.depth;
    }
    const paint = `fill="${attr(dotFill)}" opacity="${n2(opacity)}"`;
    return dot.d
      ? `<path d="${dot.d}" ${paint} transform="translate(${n2(dot.x)} ${n2(dot.y)}) rotate(${n2(dot.rot ?? 0)}) scale(${RAYON})"/>`
      : `<circle cx="${n2(dot.x)}" cy="${n2(dot.y)}" r="${n2(Math.max(dot.r, 0))}" ${paint}/>`;
  });
  const gradients = frame.arcs.map(
    (arc) =>
      `<linearGradient id="${id}-${arc.id}" gradientUnits="userSpaceOnUse" x1="${arc.grad.x1}" y1="${arc.grad.y1}" x2="${arc.grad.x2}" y2="${arc.grad.y2}">${arc.grad.stops
        .map(
          (stop, i) =>
            `<stop offset="${n2(i / (arc.grad.stops.length - 1))}" stop-color="${attr(stop)}"/>`,
        )
        .join("")}</linearGradient>`,
  );
  const arcs = (side: "front" | "back") =>
    `<g fill="none" stroke-linecap="round">${frame.arcs
      .map(
        (arc) =>
          `<path d="${arc[side]}" stroke="url(#${id}-${arc.id})" stroke-width="${arc.width}" opacity="${n2(arc.opacity)}"/>`,
      )
      .join("")}</g>`;
  const eyes = frame.eyes
    .map((eye) => `<path d="${eye.d}" transform="${eye.matrix}" opacity="${n2(eye.alpha)}"/>`)
    .join("");
  const notch = frame.notch
    ? `<circle cx="${n2(frame.notch.x)}" cy="${n2(frame.notch.y)}" r="${n2(frame.notch.r)}"/>`
    : "";
  const cheeks = blush
    ? `<g clip-path="url(#${id}-body)">${frame.eyes
        .map(
          (eye) =>
            `<ellipse cx="0" cy="29" rx="12" ry="5" transform="${eye.matrix}" fill="#fffaf3" opacity="${n2(eye.alpha * 0.22 * blush)}"/>`,
        )
        .join("")}</g>`
    : "";
  const notif = frame.notif
    ? `<circle cx="${n2(frame.notif.x)}" cy="${n2(frame.notif.y)}" r="${n2(frame.notif.r)}" fill="${NOTIF_BLUE}"/>`
    : "";
  const dims = size === undefined ? "" : ` width="${size}" height="${size}"`;

  return (
    `<svg xmlns="http://www.w3.org/2000/svg"${dims} viewBox="${-half} ${-half} ${half * 2} ${half * 2}" role="img" aria-label="${attr(options.label ?? "Mascot")}">` +
    `<defs><clipPath id="${id}-body"><path d="${frame.bodyPath}"/></clipPath>${gradients.join("")}</defs>` +
    arcs("back") +
    (frame.dotsBehind ? `<g>${dots.join("")}</g>` : "") +
    `<g opacity="${n2(frame.bodyAlpha)}"><path d="${frame.bodyPath}" fill="${fill}"/>` +
    `<g clip-path="url(#${id}-body)" fill="${attr(options.eyeColor ?? paper)}">${eyes}${notch}</g>${cheeks}</g>` +
    (frame.dotsBehind ? "" : `<g>${dots.join("")}</g>`) +
    notif +
    arcs("front") +
    `</svg>`
  );
}

export interface MountOptions extends SvgOptions {
  /** Turn the head toward the pointer. */
  follow?: boolean;
}

export interface MountedMascot {
  setState(id: StateId): void;
  setExpression(id: ExpressionId): void;
  setShape(id: ShapeId): void;
  setEyes(style: EyeStyle): void;
  blink(): void;
  destroy(): void;
}

let mounts = 0;
// Head turn at the edge of the viewport, in the engine's degrees.
const FOLLOW_YAW = 35;
const FOLLOW_PITCH = 25;
// Reduced-motion stills are sampled after every morph (<= 0.6 s) and before
// the first scheduled blink (1.4 s), so each one is settled and eyes-open.
const STILL_AT = 1;

/**
 * Render a live mascot into `el` (browser only). Under prefers-reduced-motion
 * every change redraws one settled still instead; call destroy() on unmount.
 */
export function mountMascot(
  el: Element,
  look: MascotLook = {},
  options: MountOptions = {},
): MountedMascot {
  const current: MascotLook = { ...look };
  let gaze: Look | null = null;
  const engine = createMascot(current);
  const svgOptions = { ...options, id: options.id ?? `mascot-${++mounts}` };
  const start = performance.now();
  const now = () => (performance.now() - start) / 1000;
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let raf = 0;
  const drawStill = () => {
    const settled = createMascot(current);
    if (gaze) settled.setLook(gaze, -10);
    el.innerHTML = frameToSvg(settled.sample(STILL_AT), svgOptions);
  };
  // ponytail: rewrites innerHTML every frame. Ceiling: a handful of mascots per
  // page. Upgrade path: build the SVG once and patch path attributes in place.
  const loop = () => {
    el.innerHTML = frameToSvg(engine.sample(now()), svgOptions);
    raf = requestAnimationFrame(loop);
  };
  if (still) drawStill();
  else loop();

  const onPointer = (event: PointerEvent) => {
    const box = el.getBoundingClientRect();
    if (!box.width || !box.height) return;
    const dx = (event.clientX - (box.left + box.width / 2)) / (innerWidth / 2);
    const dy = (event.clientY - (box.top + box.height / 2)) / (innerHeight / 2);
    const clamp = (v: number) => Math.max(-1, Math.min(1, v));
    const target: Look = {
      yaw: clamp(dx) * FOLLOW_YAW,
      // Positive pitch looks up, while screen y grows downward.
      pitch: -clamp(dy) * FOLLOW_PITCH,
      mix: 1,
      spin: 0,
      wander: 0.3,
    };
    gaze = target;
    if (still) drawStill();
    else engine.setLook(target, now());
  };
  if (options.follow) addEventListener("pointermove", onPointer);

  // Ids are validated before `current` changes, so a bad id leaves the mascot as it was.
  const change = (patch: MascotLook, apply: (t: number) => void) => {
    Object.assign(current, patch);
    if (still) drawStill();
    else apply(now());
  };
  return {
    setState(id) {
      lookup(STATE_BY_ID, id, "state");
      change({ state: id }, (t) => engine.setState(id, t));
    },
    setExpression(id) {
      const expression = lookup(EXPRESSION_BY_ID, id, "expression");
      change({ expression: id }, (t) => engine.setExpression(expression, t));
    },
    setShape(id) {
      const { radii } = lookup(SHAPE_BY_ID, id, "shape");
      change({ shape: id }, (t) => engine.setShape(radii, t));
    },
    setEyes(style) {
      checkEyes(style);
      change({ eyes: style }, (t) => engine.setEyes(style, t));
    },
    blink() {
      if (!still) engine.blink(now());
    },
    destroy() {
      cancelAnimationFrame(raf);
      removeEventListener("pointermove", onPointer);
      el.innerHTML = "";
    },
  };
}
