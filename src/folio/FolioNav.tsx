import { useEffect, useLayoutEffect, useRef, type CSSProperties, memo } from "react";
import { ElasticBox } from "../lib/elastic";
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
  if (!tint) return base;
  const k = Math.min(1, chroma);
  // At full strength the hue is the whole answer. The text's own colour must
  // not be asked for: while it fades to its new state the browser reports it
  // as oklab(), which is not read here, and the icon went black meanwhile.
  if (k === 1 || !b) return `rgb(${tint.map(Math.round).join(", ")})`;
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

interface IconState {
  id: TabId;
  el: HTMLCanvasElement | null;
  hover: number;
  hT: number;
  act: number;
  aV: number;
  aT: number;
  attach: (el: HTMLCanvasElement | null) => void;
  pulse: number | null;
  t0: number;
}

export const FolioNav = memo(function FolioNav({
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
  const engine = useRef<{ pill: ElasticBox; icons: Map<TabId, IconState>; raf: number; busy: number; last: number } | null>(null);
  if (!engine.current) {
    engine.current = { pill: new ElasticBox(), icons: new Map(), raf: 0, busy: 0, last: 0 };
  }
  const eng = engine.current;
  const index = Math.max(0, NAV_TABS.indexOf(current));

  // The pill under the current tab (lib/elastic): items are 4px apart.
  const spot = () => ({ left: 0, top: index * (itemH + 4), width: navRef.current?.clientWidth ?? 0, height: itemH });
  const spotRef = useRef(spot);
  spotRef.current = spot;
  function paintPill() {
    const el = pillRef.current;
    if (!el) return;
    const r = eng.pill.rect();
    el.style.transform = `translate(${r.left.toFixed(2)}px, ${r.top.toFixed(2)}px)`;
    el.style.width = `${r.width.toFixed(2)}px`;
    el.style.height = `${r.height.toFixed(2)}px`;
  }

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
      let moving = eng.pill.advance(real) || now < eng.busy;
      paintPill();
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
      const made: IconState = {
        id,
        el: null,
        // One callback for the icon's life, so it is drawn when it arrives and
        // when it moves, not on every render: drawing reads the text colour,
        // which made the browser work out the style of whatever page had just
        // been put in, in the middle of putting it in.
        attach: (el) => {
          made.el = el;
          if (el) paintIcon(made);
        },
        hover: 0,
        hT: 0,
        act: on ? 1 : 0,
        aV: 0,
        aT: on ? 1 : 0,
        pulse: null,
        t0: 0
      };
      r = made;
      eng.icons.set(id, r);
    }
    return r;
  }

  // Place the pill under the current tab before the first paint; later
  // changes spring it there.
  const placed = useRef(false);
  useLayoutEffect(() => {
    if (!placed.current || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      placed.current = true;
      eng.pill.place(spot());
      paintPill();
    } else {
      eng.pill.go(spot());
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
    let width = nav.clientWidth;
    const ro = new ResizeObserver(() => {
      if (nav.clientWidth === width) return;
      width = nav.clientWidth;
      eng.pill.place(spotRef.current());
      paintPill();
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
      <span ref={pillRef} className="f-nav__pill" aria-hidden="true" />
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
              ref={r.attach}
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
});
