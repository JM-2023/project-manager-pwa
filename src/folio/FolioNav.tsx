import { useEffect, useLayoutEffect, useRef, type CSSProperties } from "react";
import type { TabId } from "../state/appStore";
import { PAGE_HUES } from "./hue";
import { Odometer } from "./Odometer";
import { useFolioStrings } from "./strings";

export const NAV_TABS: TabId[] = ["today", "projects", "calendar", "next", "search", "settings"];

function rgbOf(v: string): number[] | null {
  const plain = v.match(/rgba?\(([^)]+)\)/);
  if (plain) return plain[1].split(/[\s,/]+/).filter(Boolean).slice(0, 3).map(Number);
  const srgb = v.match(/color\(srgb\s+([^)]+)\)/);
  if (srgb) return srgb[1].split(/[\s/]+/).filter(Boolean).slice(0, 3).map((x) => Number(x) * 255);
  return null;
}

/**
 * An icon's colour: its page's hue (the pill under the current page is a
 * tint of the same hue), or its item's text colour where there is none.
 * Mixed here because the canvas takes one plain colour.
 */
function iconColor(el: HTMLElement, id: TabId): string {
  const cs = getComputedStyle(el);
  const base = cs.color;
  const chroma = Number.parseFloat(cs.getPropertyValue("--f-chroma")) || 0;
  const h = PAGE_HUES[id as keyof typeof PAGE_HUES];
  if (chroma <= 0 || !h) return base;
  const b = rgbOf(base);
  const tint = rgbOf(cs.getPropertyValue(`--f-h-${h}`));
  if (!b || !tint) return base;
  const k = Math.min(1, chroma);
  return `rgb(${b.map((v, i) => Math.round(v + (tint[i] - v) * k)).join(", ")})`;
}

/* ---------- canvas icons ----------
 * Drawn per frame so they can morph: the current tab's icon fills in (a
 * clip disc grows from its centre), and a hover plays a small one-shot
 * gesture (the sun rises, the stack slides together, the dots pop…). */

const PATH_CACHE = new Map<string, Path2D>();
function P(d: string | Path2D): Path2D {
  if (typeof d !== "string") return d;
  let path = PATH_CACHE.get(d);
  if (!path) {
    path = new Path2D(d);
    PATH_CACHE.set(d, path);
  }
  return path;
}
const c01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const eo = (x: number) => 1 - Math.pow(1 - c01(x), 3);
const ph = (p: number | null, a: number, b: number) => (p == null ? 1 : eo((p - a) / (b - a)));
const bump = (p: number | null) => (p == null ? 0 : Math.sin(Math.PI * c01(p)));
function circ(cx: number, cy: number, r: number) {
  const q = new Path2D();
  q.arc(cx, cy, r, 0, Math.PI * 2);
  return q;
}

interface Pen {
  stroke: (d: string | Path2D) => void;
  body: (fill: string | Path2D, outline?: string | Path2D) => void;
  detail: (d: string, w?: number) => void;
  knock: (d: string) => void;
}

function makePen(ctx: CanvasRenderingContext2D, R: number): Pen {
  const clipR = () => {
    ctx.beginPath();
    ctx.arc(12, 12, R, 0, Math.PI * 2);
    ctx.clip();
  };
  return {
    stroke: (d) => ctx.stroke(P(d)),
    body: (fill, outline) => {
      ctx.stroke(P(outline ?? fill));
      if (R > 0.05) {
        ctx.save();
        clipR();
        ctx.fill(P(fill));
        ctx.stroke(P(outline ?? fill));
        ctx.restore();
      }
    },
    detail: (d, w) => {
      ctx.save();
      if (w) ctx.lineWidth = w;
      ctx.stroke(P(d));
      if (R > 0.05) {
        clipR();
        ctx.globalCompositeOperation = "destination-out";
        ctx.lineWidth = (w ?? ctx.lineWidth) + 0.3;
        ctx.stroke(P(d));
      }
      ctx.restore();
    },
    knock: (d) => {
      if (R <= 0.05) return;
      ctx.save();
      clipR();
      ctx.globalCompositeOperation = "destination-out";
      ctx.stroke(P(d));
      ctx.restore();
    }
  };
}

type Draw = (ctx: CanvasRenderingContext2D, pen: Pen, p: number | null) => void;
const DRAW: Record<TabId, Draw> = {
  today: (ctx, pen, p) => {
    const e = ph(p, 0, 0.7);
    pen.stroke("M3.5 16.5h17");
    pen.stroke("M8 20h8");
    ctx.save();
    ctx.beginPath();
    ctx.rect(-4, -4, 32, 20.6);
    ctx.clip();
    ctx.translate(0, (1 - e) * 5);
    pen.body("M7.5 16.5a4.5 4.5 0 0 1 9 0z", "M7.5 16.5a4.5 4.5 0 0 1 9 0");
    ctx.restore();
    const r = p == null ? 1 : ph(p, 0.3, 0.85);
    const k = 0.7 + 0.3 * r + 0.16 * bump(p == null ? null : c01((p - 0.3) / 0.7));
    ctx.save();
    ctx.globalAlpha = r;
    ctx.translate(12, 16.5);
    ctx.scale(k, k);
    ctx.translate(-12, -16.5);
    pen.stroke("M12 6v2M5.9 8.6l1.4 1.4M18.1 8.6l-1.4 1.4");
    ctx.restore();
  },
  projects: (ctx, pen, p) => {
    const e = ph(p, 0, 0.8);
    const off = 2.6 * (1 - e);
    ctx.save();
    ctx.translate(-off, off);
    pen.stroke("M8 5.5h9.5a2 2 0 0 1 2 2V16");
    ctx.restore();
    pen.body("M6.5 8.5h9a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2z");
    pen.detail("M7.8 13h" + (5.4 * ph(p, 0.25, 0.9)).toFixed(2));
  },
  calendar: (ctx, pen, p) => {
    const b = bump(p);
    pen.body("M6.5 5.5h11A2.5 2.5 0 0 1 20 8v10a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 18V8a2.5 2.5 0 0 1 2.5-2.5z");
    ctx.save();
    ctx.translate(0, -1.4 * b);
    pen.stroke("M8.5 3.5v4M15.5 3.5v4");
    ctx.restore();
    [[8.5, 12.5], [12, 12.5], [15.5, 12.5], [8.5, 16], [12, 16]].forEach((d, i) => {
      let k = 1;
      if (p != null) {
        const x = c01((p - i * 0.09) / 0.42);
        k = 1 + 0.9 * Math.sin(Math.PI * x);
      }
      pen.detail(`M${d[0]} ${d[1]}h.01`, 1.9 * k);
    });
  },
  next: (ctx, pen, p) => {
    const e = ph(p, 0, 0.85);
    const b = bump(p);
    ctx.save();
    ctx.translate(11, 11);
    if (p != null) ctx.rotate((e * Math.PI) / 2);
    ctx.scale(1 + 0.08 * b, 1 + 0.08 * b);
    ctx.translate(-11, -11);
    pen.body("M11 4c.7 4.3 2.7 6.3 7 7-4.3.7-6.3 2.7-7 7-.7-4.3-2.7-6.3-7-7 4.3-.7 6.3-2.7 7-7z");
    ctx.restore();
    ctx.save();
    ctx.translate(18.5, 17.5);
    ctx.rotate((b * Math.PI) / 4);
    const k = 1 + 0.4 * b;
    ctx.scale(k, k);
    ctx.translate(-18.5, -17.5);
    pen.stroke("M18.5 15.5v4M16.5 17.5h4");
    ctx.restore();
  },
  search: (ctx, pen, p) => {
    const t = p == null ? 0 : eo(p);
    ctx.save();
    ctx.translate(Math.sin(t * Math.PI * 2) * 1.5, -Math.sin(t * Math.PI) * 1.2);
    pen.body("M15.5 10.5a5 5 0 1 1-10 0 5 5 0 0 1 10 0z");
    pen.stroke("M14.2 14.2l5.3 5.3");
    const G = "M8.3 9.4a2.6 2.6 0 0 1 1.9-1.8";
    if (p != null) {
      ctx.save();
      ctx.globalAlpha = bump(p);
      ctx.stroke(P(G));
      ctx.restore();
    }
    pen.knock(G);
    ctx.restore();
  },
  settings: (_ctx, pen, p) => {
    const b = bump(p);
    const c1 = 15 - 5 * b;
    const c2 = 9 + 5 * b;
    const seg = (x0: number, x1: number, y: number) => {
      if (x1 - x0 > 0.3) pen.stroke(`M${x0.toFixed(2)} ${y}H${x1.toFixed(2)}`);
    };
    seg(4, c1 - 3, 8);
    seg(c1 + 3, 20, 8);
    seg(4, c2 - 3, 16);
    seg(c2 + 3, 20, 16);
    pen.body(circ(c1, 8, 2));
    pen.body(circ(c2, 16, 2));
  }
};

/* ---------- the pill: two ends, two springs ----------
 * The leading end (k 420, c 33.6) runs ahead; the trailing end (k 350,
 * c 30) follows 40 ms later, so the pill stretches toward the new tab
 * (about 2.6 times its length across four tabs, and thinner for it),
 * overshoots by some 2px, squashes and settles in about 0.45 s. A new pick
 * mid-slide springs on from wherever the two ends are. */

interface Spring {
  x: number;
  v: number;
}

class Pill {
  f: Spring = { x: 0, v: 0 };
  b: Spring = { x: 0, v: 0 };
  target = 0;
  bTarget = 0;
  lag = 0;
  dir = 1;
  el: HTMLElement | null = null;
  constructor(public pitch: number, public L: number, public T: number) {}
  place(i: number) {
    this.f.x = this.b.x = this.target = this.bTarget = i * this.pitch;
    this.f.v = this.b.v = 0;
    this.paint();
  }
  go(i: number) {
    const t = i * this.pitch;
    this.dir = t >= this.f.x ? 1 : -1;
    this.target = t;
    this.lag = 0.04;
  }
  step(h: number) {
    if (this.lag > 0) this.lag -= h;
    else this.bTarget = this.target;
    this.f.v += (420 * (this.target - this.f.x) - 33.6 * this.f.v) * h;
    this.f.x += this.f.v * h;
    this.b.v += (350 * (this.bTarget - this.b.x) - 30 * this.b.v) * h;
    this.b.x += this.b.v * h;
  }
  resting() {
    return Math.abs(this.target - this.f.x) < 0.05 && Math.abs(this.target - this.b.x) < 0.05 && Math.abs(this.f.v) < 0.5 && Math.abs(this.b.v) < 0.5;
  }
  paint() {
    const el = this.el;
    if (!el) return;
    let lo: number;
    let hi: number;
    if (this.dir > 0) {
      lo = this.b.x;
      hi = this.f.x + this.L;
    } else {
      lo = this.f.x;
      hi = this.b.x + this.L;
    }
    let len = hi - lo;
    if (len < this.L * 0.8) {
      const c = (lo + hi) / 2;
      len = this.L * 0.8;
      lo = c - len / 2;
    }
    const th = this.T * Math.min(1.04, Math.max(0.8, Math.pow(this.L / len, 0.2)));
    el.style.transform = `translate(${((this.T - th) / 2).toFixed(2)}px, ${lo.toFixed(2)}px)`;
    el.style.height = `${len.toFixed(2)}px`;
    el.style.width = `${th.toFixed(2)}px`;
  }
}

interface IconState {
  id: TabId;
  el: HTMLCanvasElement | null;
  hover: number;
  hT: number;
  act: number;
  aV: number;
  aT: number;
  pulse: number | null;
  t0: number;
}

export function FolioNav({
  current,
  onPick,
  counts,
  variant,
  enter
}: {
  current: TabId;
  onPick: (tab: TabId) => void;
  counts: Partial<Record<TabId, number>>;
  variant: "side" | "drawer";
  /** Drawer only: the items slide in, staggered, while the drawer opens. */
  enter?: boolean;
}) {
  const { f } = useFolioStrings();
  const itemH = variant === "side" ? 44 : 48;
  const pillRef = useRef<HTMLSpanElement | null>(null);
  const navRef = useRef<HTMLElement | null>(null);
  const engine = useRef<{ pill: Pill; icons: Map<TabId, IconState>; raf: number; busy: number; last: number } | null>(null);
  if (!engine.current) {
    engine.current = { pill: new Pill(itemH + 4, itemH, 0), icons: new Map(), raf: 0, busy: 0, last: 0 };
  }
  const eng = engine.current;
  const index = Math.max(0, NAV_TABS.indexOf(current));

  function paintIcon(r: IconState) {
    const el = r.el;
    if (!el) return;
    const dpr = window.devicePixelRatio || 1;
    const px = Math.round(26 * dpr);
    if (el.width !== px) {
      el.width = px;
      el.height = px;
    }
    const ctx = el.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, px, px);
    const u = px / 30;
    const s = 1 + 0.06 * r.hover;
    ctx.setTransform(u * s, 0, 0, u * s, px / 2 - 12 * u * s, px / 2 - 12 * u * s);
    const col = iconColor(el, r.id);
    ctx.strokeStyle = col;
    ctx.fillStyle = col;
    ctx.lineWidth = 1.7;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    DRAW[r.id](ctx, makePen(ctx, eo(c01(r.act)) * 17.5), r.pulse);
  }

  function kick(hold = 600) {
    eng.busy = Math.max(eng.busy, performance.now() + hold);
    if (eng.raf) return;
    eng.last = performance.now();
    const frame = (now: number) => {
      const real = Math.min(1 / 30, (now - eng.last) / 1000);
      eng.last = now;
      const steps = Math.max(1, Math.ceil(real / 0.004));
      const h = real / steps;
      let moving = now < eng.busy;
      const pl = eng.pill;
      for (let s = 0; s < steps; s++) pl.step(h);
      if (pl.resting()) {
        pl.f.x = pl.b.x = pl.target;
        pl.f.v = pl.b.v = 0;
      } else moving = true;
      pl.paint();
      eng.icons.forEach((r) => {
        r.hover += (r.hT - r.hover) * (1 - Math.exp(-real * 16));
        r.aV += (170 * (r.aT - r.act) - 19 * r.aV) * real;
        r.act += r.aV * real;
        if (r.pulse != null) {
          r.pulse = (now - r.t0) / 620;
          if (r.pulse >= 1) r.pulse = null;
        }
        if (r.pulse != null || Math.abs(r.aT - r.act) > 0.002 || Math.abs(r.aV) > 0.002 || Math.abs(r.hT - r.hover) > 0.002) moving = true;
        paintIcon(r);
      });
      eng.raf = moving ? requestAnimationFrame(frame) : 0;
    };
    eng.raf = requestAnimationFrame(frame);
  }

  function icon(id: TabId): IconState {
    let r = eng.icons.get(id);
    if (!r) {
      const on = id === current;
      r = { id, el: null, hover: 0, hT: 0, act: on ? 1 : 0, aV: 0, aT: on ? 1 : 0, pulse: null, t0: 0 };
      eng.icons.set(id, r);
    }
    return r;
  }

  // Place the pill under the current tab before the first paint; later
  // changes spring it there.
  const placed = useRef(false);
  useLayoutEffect(() => {
    eng.pill.el = pillRef.current;
    eng.pill.T = navRef.current?.clientWidth ?? eng.pill.T;
    if (!placed.current) {
      placed.current = true;
      eng.pill.place(index);
    } else if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      eng.pill.place(index);
    } else {
      eng.pill.go(index);
    }
    NAV_TABS.forEach((id) => {
      icon(id).aT = id === current ? 1 : 0;
    });
    kick();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index]);

  // Width changes (a resize, the drawer opening) re-measure the pill.
  useEffect(() => {
    const nav = navRef.current;
    if (!nav || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      eng.pill.T = nav.clientWidth;
      eng.pill.paint();
    });
    ro.observe(nav);
    return () => ro.disconnect();
  }, [eng]);

  // Colours change with the skin or theme: repaint the icons while the page glides.
  useEffect(() => {
    const observer = new MutationObserver(() => kick(900));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["style", "data-theme", "class"] });
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onMedia = () => kick(900);
    media.addEventListener("change", onMedia);
    return () => {
      observer.disconnect();
      media.removeEventListener("change", onMedia);
      if (eng.raf) cancelAnimationFrame(eng.raf);
      eng.raf = 0;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** The icon's own gesture. A mouse plays it on hover; a finger, which has no hover, as it picks the tab. */
  function gesture(id: TabId) {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const r = icon(id);
    r.t0 = performance.now();
    r.pulse = 0;
    kick();
  }

  return (
    <nav
      ref={navRef}
      className={`f-nav f-nav--${variant}`}
      aria-label={f.appName}
      style={{ "--f-ph": `var(--f-h-${PAGE_HUES[current as keyof typeof PAGE_HUES] ?? "slate"})` } as CSSProperties}
    >
      <span ref={pillRef} className="f-nav__pill" aria-hidden="true" style={{ height: itemH }} />
      {NAV_TABS.map((id, i) => {
        const r = icon(id);
        const on = id === current;
        const count = counts[id];
        return (
          <button
            key={id}
            type="button"
            className="f-btn f-nav__item"
            aria-current={on ? "page" : undefined}
            style={
              variant === "drawer"
                ? { height: itemH, transitionDelay: enter ? `0ms, ${90 + i * 30}ms, ${90 + i * 30}ms` : "0ms" }
                : { height: itemH }
            }
            onClick={() => {
              if (variant === "drawer") gesture(id);
              onPick(id);
            }}
            onPointerEnter={(event) => {
              if (event.pointerType !== "mouse") return;
              r.hT = 1;
              r.t0 = performance.now();
              r.pulse = 0;
              kick();
            }}
            onPointerLeave={() => {
              r.hT = 0;
              kick();
            }}
          >
            <canvas
              ref={(el) => {
                r.el = el;
                if (el) paintIcon(r);
              }}
              width={26}
              height={26}
              className="f-nav__icon"
            />
            <span className="f-nav__label">{f.nav[id]}</span>
            {count != null ? (
              <span className="f-nav__count f-num">
                <Odometer value={count} digits={1} />
              </span>
            ) : null}
          </button>
        );
      })}
    </nav>
  );
}
