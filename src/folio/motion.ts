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

/** Taller than this many windows, a block lands as the parts of it on screen. */
const TALL = 1.5;

/** The on-screen pieces of a tall block: down through its children until each
 *  piece is about a window tall at most. */
function piecesOnScreen(el: HTMLElement, out: HTMLElement[]): HTMLElement[] {
  const r = el.getBoundingClientRect();
  if (r.height === 0 || r.bottom < -8 || r.top > window.innerHeight + 8) return out;
  const kids = Array.from(el.children).filter((kid): kid is HTMLElement => kid instanceof HTMLElement);
  if (r.height <= window.innerHeight * TALL || kids.length === 0) out.push(el);
  else kids.forEach((kid) => piecesOnScreen(kid, out));
  return out;
}

/**
 * A short fade-up for blocks that change in place (a new project's detail, a
 * new period). A list many screens long lands as the pieces that are on
 * screen, all on one clock: it looks the same as the whole block moving, but
 * the browser isn't asked to turn ten thousand pixels into one moving layer,
 * which held the next frame up long enough to see. `from` is where it comes
 * from: a step into a project comes in from the right, and back from the left.
 */
export function landIn(el: Element | null, index = 0, from = "translateY(6px)") {
  if (!el || prefersReducedMotion() || !(el instanceof HTMLElement) || typeof el.animate !== "function") return;
  for (const piece of piecesOnScreen(el, [])) {
    piece.animate([{ opacity: 0, transform: from }, { opacity: 1, transform: "none" }], {
      duration: 360,
      delay: index * 40,
      easing: "cubic-bezier(.22,1,.36,1)",
      fill: "backwards"
    });
  }
}
