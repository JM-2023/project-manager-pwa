import { rootIsDark } from "../lib/skin";
import { prefersReducedMotion } from "./controls";

/**
 * A task that leaves for another day is thrown there: it lifts out of its
 * row as a small card and flies along an arc into the ‹ or › beside the date
 * (or the Today item in the sidebar), which catches it with a springy bump
 * and a "+1" that floats up.
 */
export function flyCard(from: HTMLElement | null | undefined, to: HTMLElement | null | undefined, label: string, dir: number, options: { x?: number; y?: number; catchText?: string } = {}) {
  if (!from || !to || prefersReducedMotion() || typeof document.body.animate !== "function") return;
  const a = from.getBoundingClientRect();
  const b = to.getBoundingClientRect();
  if (b.width === 0 && b.height === 0) return;
  const g = document.createElement("div");
  g.className = "f-flycard";
  g.setAttribute("aria-hidden", "true");
  const dot = document.createElement("span");
  dot.className = "f-flycard__dot";
  g.appendChild(dot);
  const text = document.createElement("span");
  text.textContent = label.length > 14 ? `${label.slice(0, 14)}…` : label;
  g.appendChild(text);
  document.body.appendChild(g);
  const gw = g.offsetWidth;
  const gh = g.offsetHeight;
  const x0 = a.left + (options.x ?? 54);
  const y0 = a.top + (options.y ?? Math.min(36, a.height / 2)) - gh / 2;
  const x1 = b.left + b.width / 2 - gw / 2;
  const y1 = b.top + b.height / 2 - gh / 2;
  const cx = (x0 + x1) / 2 + dir * 40;
  const cy = Math.max(8, Math.min(y0, y1) - 120);
  const frames: Keyframe[] = [];
  for (let i = 0; i <= 28; i++) {
    const t = i / 28;
    const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    const x = (1 - e) * (1 - e) * x0 + 2 * (1 - e) * e * cx + e * e * x1;
    const y = (1 - e) * (1 - e) * y0 + 2 * (1 - e) * e * cy + e * e * y1;
    const lift = Math.sin((Math.min(t / 0.16, 1) * Math.PI) / 2);
    const sc = 1 + 0.05 * lift - 0.8 * Math.pow(e, 1.5);
    const rot = Math.sin(e * Math.PI) * -7 * dir;
    const op = e > 0.84 ? Math.max(0, 1 - (e - 0.84) / 0.16) : 1;
    frames.push({ transform: `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) rotate(${rot.toFixed(2)}deg) scale(${sc.toFixed(3)})`, opacity: op });
  }
  const anim = g.animate(frames, { duration: 680, easing: "linear", fill: "forwards" });
  anim.onfinish = () => {
    g.remove();
    catchAt(to, options.catchText ?? "+1");
  };
  anim.oncancel = () => g.remove();
}

export function catchAt(el: HTMLElement | null | undefined, text = "+1") {
  if (!el || prefersReducedMotion() || typeof el.animate !== "function") return;
  el.animate(
    [{ transform: "scale(1)" }, { transform: "scale(1.28)", offset: 0.3 }, { transform: "scale(.9)", offset: 0.62 }, { transform: "scale(1)" }],
    { duration: 480, easing: "cubic-bezier(.3,.7,.4,1)" }
  );
  if (!text) return;
  const b = el.getBoundingClientRect();
  const p = document.createElement("span");
  p.className = "f-plus f-num";
  p.textContent = text;
  p.setAttribute("aria-hidden", "true");
  p.style.left = `${(b.left + b.width / 2 - 12).toFixed(1)}px`;
  p.style.top = `${(b.top - 4).toFixed(1)}px`;
  document.body.appendChild(p);
  p.animate(
    [
      { opacity: 0, transform: "translateY(4px) scale(.8)" },
      { opacity: 1, transform: "translateY(-8px) scale(1)", offset: 0.3 },
      { opacity: 1, transform: "translateY(-15px)", offset: 0.7 },
      { opacity: 0, transform: "translateY(-22px)" }
    ],
    { duration: 900, easing: "cubic-bezier(.2,.8,.2,1)" }
  ).onfinish = () => p.remove();
}

/** A short fade-up for blocks that change in place (a new project's detail, a new period). */
export function landIn(el: Element | null, index = 0) {
  if (!el || prefersReducedMotion() || !(el instanceof HTMLElement) || typeof el.animate !== "function") return;
  el.animate([{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }], {
    duration: 360,
    delay: index * 40,
    easing: "cubic-bezier(.22,1,.36,1)",
    fill: "backwards"
  });
}

/* ---------- a selection that lifts off, drifts and settles ----------
 * A selection highlight gathers into a soft glow at the centre of the item
 * it leaves, drifts to the picked item, then spreads out to fill it. `slab`
 * is a zero-size point carrying the centre (translate); `blob` is the shape,
 * centred on that point; `glow` brightens it in flight. Works for lists
 * (straight down) and grids (any direction). */

export interface GlideBox {
  /** Centre of the highlight in the container's coordinates. */
  cx: number;
  cy: number;
  width: number;
  height: number;
}

const GATHER_MS = 170;
const SPREAD_MS = 360;

export function glideSelection(
  parts: { slab: HTMLElement; blob: HTMLElement; glow: HTMLElement | null },
  from: GlideBox,
  to: GlideBox
): Animation[] {
  const { slab, blob, glow } = parts;
  if (prefersReducedMotion() || typeof blob.animate !== "function") return [];
  const dx = to.cx - from.cx;
  const dy = to.cy - from.cy;
  const dist = Math.hypot(dx, dy);
  const across = Math.abs(dx) > Math.abs(dy);
  // A glow already in flight (a second pick mid-way) skips the gather.
  const gathered = from.width * from.height < to.width * to.height * 0.45;
  const G = gathered ? 0 : GATHER_MS;
  const T = Math.round(Math.min(460, Math.max(200, 150 + dist * 0.75)));
  const S = SPREAD_MS;
  const total = G + T + S;
  const at = (ms: number) => ms / total;

  // A list row gathers into a lozenge; a grid cell into a round light.
  const grid = Math.abs(dx) > 1;
  const bh = Math.round(grid ? Math.min(to.width, to.height) * 0.62 : to.height * 0.8);
  const bw = Math.round(grid ? bh : Math.min(bh * 1.7, to.width * 0.42));
  const radius = getComputedStyle(blob).borderRadius || "12px";
  // Stretched along the way it moves, thinner across.
  const span = across ? to.width : to.height;
  const stretch = dist > span * 0.6 ? 1.32 : 1.08;
  const full = (w: number, h: number) => ({ width: `${w}px`, height: `${h}px`, borderRadius: radius, filter: "blur(0px)" });
  const ball = (k = 1) =>
    across
      ? { width: `${Math.round(bw * k)}px`, height: `${Math.round(bh / Math.sqrt(k))}px`, borderRadius: "50%", filter: "blur(9px)" }
      : { width: `${Math.round(bw / Math.sqrt(k))}px`, height: `${Math.round(bh * k)}px`, borderRadius: "50%", filter: "blur(9px)" };

  const shape: Keyframe[] = gathered
    ? [
        { offset: 0, width: `${from.width}px`, height: `${from.height}px`, borderRadius: "50%", filter: "blur(9px)", easing: "cubic-bezier(.4,0,.6,1)" },
        { offset: at(T * 0.5), ...ball(stretch), easing: "cubic-bezier(.4,0,.6,1)" },
        { offset: at(T), ...ball(), easing: "cubic-bezier(.2,1.1,.32,1)" },
        { offset: 1, ...full(to.width, to.height) }
      ]
    : [
        { offset: 0, ...full(from.width, from.height), easing: "cubic-bezier(.5,0,.7,.45)" },
        { offset: at(G), ...ball(), easing: "cubic-bezier(.4,0,.6,1)" },
        { offset: at(G + T * 0.5), ...ball(stretch), easing: "cubic-bezier(.4,0,.6,1)" },
        { offset: at(G + T), ...ball(), easing: "cubic-bezier(.2,1.1,.32,1)" },
        { offset: 1, ...full(to.width, to.height) }
      ];
  const pt = (b: GlideBox) => `translate(${b.cx}px, ${b.cy}px)`;
  const move: Keyframe[] = [
    { offset: 0, transform: pt(from) },
    { offset: at(G), transform: pt(from), easing: "cubic-bezier(.45,0,.2,1)" },
    { offset: at(G + T), transform: pt(to) },
    { offset: 1, transform: pt(to) }
  ];
  const runs = [slab.animate(move, { duration: total }), blob.animate(shape, { duration: total })];
  if (glow) {
    // On a dark page the glow is light and can be bright; on a light page
    // the same boost reads as a smudge, so it stays faint there.
    const lift = rootIsDark() ? 0.18 : 0.06;
    runs.push(
      glow.animate(
        [
          { offset: 0, opacity: gathered ? lift : 0 },
          { offset: at(G), opacity: lift },
          { offset: at(G + T), opacity: lift, easing: "ease-out" },
          { offset: 1, opacity: 0 }
        ],
        { duration: total }
      )
    );
  }
  return runs;
}
