import { memo, useEffect, useRef, useState } from "react";
import { prefersReducedMotion } from "./controls";
import { envelope, hue, PROGRESS, type Hue } from "./hue";

export interface Contribution {
  id: string;
  /** Where this task's share of the filled points starts and ends (0–100). */
  a: number;
  b: number;
  /** The task's project hue, for the colourful palette (progress when it has none). */
  hue?: Hue | null;
}

export function ownerOf(contrib: Contribution[], k: number): number {
  for (let i = 0; i < contrib.length; i++) if (k - 0.5 <= contrib[i].b) return i;
  return contrib.length - 1;
}

/**
 * The value glides: when it changes, a needle sweeps from where it is to
 * the new point (160 ms behind the cells, 640 ms ease-out quart, landing
 * with the counter's units wheel), and the swell travels with it.
 */
export function useGlide(value: number, delay = 160, duration = 640): { pos: number; from: number; sweeping: boolean; token: number } {
  const [, force] = useState(0);
  const st = useRef({ v: value, p: value, from: value, t0: 0, raf: 0, token: 0 });
  const s = st.current;
  if (s.v !== value) {
    s.from = s.raf ? s.p : s.v;
    s.v = value;
    s.t0 = performance.now() + delay;
    s.token += 1;
    if (prefersReducedMotion()) s.p = value;
  }
  useEffect(() => {
    if (s.p === s.v || s.raf) return;
    const step = () => {
      const t = (performance.now() - s.t0) / duration;
      if (t >= 1) {
        s.p = s.v;
        s.raf = 0;
        force((x) => x + 1);
        return;
      }
      const e = t <= 0 ? 0 : 1 - Math.pow(1 - t, 4);
      s.p = s.from + (s.v - s.from) * e;
      s.raf = requestAnimationFrame(step);
      force((x) => x + 1);
    };
    s.raf = requestAnimationFrame(step);
  });
  useEffect(
    () => () => {
      if (s.raf) cancelAnimationFrame(s.raf);
      s.raf = 0;
    },
    [s]
  );
  const sweeping = s.raf !== 0 || s.p !== s.v;
  return { pos: sweeping ? s.p : value, from: s.from, sweeping, token: s.token };
}

/**
 * The 加权推进 ruler: 101 ticks, tall every 5th and 25th, an accent head at
 * the value. Filled ticks alternate shade by which task they came from; a
 * hovered or open task's ticks lift. Hovering the empty part shows what is
 * left; a hovered progress cell previews where the value would go.
 */
export function Ruler({
  value,
  contrib,
  preview,
  liftChunk,
  focusChunk,
  hover,
  onHover,
  ariaLabel
}: {
  value: number;
  contrib: Contribution[];
  preview: number | null;
  liftChunk: number;
  focusChunk: number;
  hover: number | null;
  onHover: (k: number | null) => void;
  ariaLabel: string;
}) {
  const { pos, from, sweeping, token } = useGlide(value);
  const headK = Math.round(pos);
  const parity = token % 2 ? "A" : "B";
  const ticks = [];
  for (let k = 0; k <= 100; k++) {
    const base = k % 25 === 0 ? 28 : k % 5 === 0 ? 19 : 12;
    const d = k - pos;
    const sw = base + 10 * Math.exp((-d * d) / 8);
    const near = Math.exp((-d * d) / 0.405);
    let h = sw + (Math.max(40, sw) - sw) * near;
    if (liftChunk >= 0 && k > 0 && k < headK && ownerOf(contrib, k) === liftChunk) h += 5;
    if (!sweeping && preview != null) {
      const g = k - preview;
      h += 7 * Math.exp((-g * g) / 6);
    }
    if (hover != null) {
      const e = k - hover;
      h += 7 * Math.exp((-e * e) / 10);
    }
    const filled = k <= pos + 1e-6 && pos > 0;
    let c = envelope(PROGRESS, "var(--f-tickOff)", true);
    let op = 1;
    // The needle, in the colourful palette the soft vermilion that sits on ink.
    if (k === headK) c = pos > 0 ? hue("vermilion", "var(--f-accentOnInk)", true) : "var(--f-inkMuted)";
    else if (filled) {
      const ow = k === 0 ? 0 : ownerOf(contrib, k);
      c = hue(contrib[ow]?.hue ?? PROGRESS, "var(--f-onInk)", true);
      op = focusChunk >= 0 ? (ow === focusChunk ? 1 : 0.42) : ow % 2 ? 0.76 : 1;
    }
    if (!sweeping && preview != null && preview > value && k > value && k <= preview) {
      c = hue(PROGRESS, "var(--f-onInk)", true);
      op = k === preview ? 0.6 : 0.34;
    }
    if (!sweeping && preview != null && preview < value && k > preview && k <= value) op = 0.3;
    const crossed = sweeping && value > from && k % 25 === 0 && k > from && k <= pos + 1e-6;
    ticks.push(
      <span
        key={k}
        className="f-tick"
        style={{
          height: `calc(${Math.round(h * 10) / 10}px * var(--f-rs, 1))`,
          background: c,
          opacity: op,
          animation: crossed ? `f-tickPop${parity} 440ms cubic-bezier(.22,1,.36,1) both` : "none",
          transition: sweeping
            ? `height 0ms, background-color ${k === headK ? 0 : 160}ms, opacity ${k === headK ? 0 : 160}ms`
            : "height 280ms cubic-bezier(.34,1.36,.64,1), background-color 220ms, opacity 220ms"
        }}
      />
    );
  }
  return (
    <div
      className="f-ruler"
      role="img"
      aria-label={ariaLabel}
      onPointerMove={(event) => {
        if (event.pointerType !== "mouse") return;
        const r = event.currentTarget.getBoundingClientRect();
        const k = Math.max(0, Math.min(100, Math.round(((event.clientX - r.left - 8) / (r.width - 16)) * 100)));
        if (k !== hover) onHover(k);
      }}
      onPointerLeave={() => hover != null && onHover(null)}
    >
      <div className="f-ruler__ticks">{ticks}</div>
      <div className="f-ruler__marks f-num" aria-hidden="true">
        {[0, 25, 50, 75, 100].map((n) => (
          <span
            key={n}
            style={{
              left: `${n}%`,
              transform: `translateX(${n === 0 ? "0" : n === 100 ? "-100%" : "-50%"})`,
              color: pos > 0 && n <= pos + 1e-6 ? "var(--f-onInk)" : "var(--f-inkMuted)"
            }}
          >
            {n}
          </span>
        ))}
      </div>
    </div>
  );
}

/**
 * A plain light ruler (project and calendar summaries): ink ticks up to the
 * value, an accent head, the same glide.
 */
export function LightRuler({ value, height = 32, ariaLabel, tint = PROGRESS }: { value: number; height?: number; ariaLabel: string; tint?: Hue }) {
  const { pos } = useGlide(value, 120);
  const hi = Math.round(pos);
  const ticks = [];
  for (let i = 0; i <= 100; i++) {
    const b0 = i % 10 === 0 ? 20 : i % 5 === 0 ? 14 : 9;
    const dd = i - pos;
    const sw = 7 * Math.exp((-dd * dd) / 8);
    const head = i === hi && pos > 0.5;
    ticks.push(
      <span
        key={i}
        className="f-tick f-tick--thin"
        style={{
          height: head ? height : Math.round(b0 + (i <= pos ? sw : 0)),
          background: head ? "var(--f-now, var(--f-accent))" : i <= pos ? hue(tint, "var(--f-ink)") : envelope(tint, "var(--f-line2)")
        }}
      />
    );
  }
  return (
    <div className="f-lruler" role="img" aria-label={ariaLabel}>
      <div className="f-lruler__ticks" style={{ height }}>
        {ticks}
      </div>
      <div className="f-ruler__marks f-num" aria-hidden="true">
        {[0, 25, 50, 75, 100].map((n) => (
          <span
            key={n}
            style={{
              left: `${n}%`,
              transform: `translateX(${n === 0 ? "0" : n === 100 ? "-100%" : "-50%"})`,
              color: n <= pos ? "var(--f-text)" : "var(--f-muted)"
            }}
          >
            {n}
          </span>
        ))}
      </div>
    </div>
  );
}

/** A short strip of ticks for a list row (10 or 40 marks). */
export const TickStrip = memo(function TickStrip({ pct, n, tall, tint = PROGRESS }: { pct: number; n: number; tall: number; tint?: Hue }) {
  const filled = Math.round(pct / (100 / n));
  return (
    <span className="f-strip" aria-hidden="true" style={{ height: tall }}>
      {Array.from({ length: n }, (_, i) => (
        <span
          key={i}
          style={{
            height: (i + 1) % 5 === 0 ? tall : Math.round(tall * 0.62),
            background: i < filled ? hue(tint, "var(--f-ink)") : envelope(tint, "var(--f-line2)"),
            transitionDelay: `${i * 18}ms`
          }}
        />
      ))}
    </span>
  );
});
