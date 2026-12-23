import { useLayoutEffect, useReducer, useRef } from "react";

/**
 * A number on wheels. Each digit is its own strip of 0–9 (six times over,
 * resting on the middle copy); a change rolls every wheel the short way in
 * the value's direction, the units first and each wheel to the left 45 ms
 * after the one to its right. Leading zeros fold away to nothing and unfold
 * as the number grows a digit.
 *
 * The strip is only there while a wheel turns. At rest it is one plain digit:
 * no sixty lines to lay out, no layer, no fade (folio.css, .is-rolling), and
 * it looks the same. A page of tasks holds hundreds of these, and whole
 * strips at rest cost it most of its frames.
 */
const STRIP = Array.from({ length: 60 }, (_, i) => i % 10).join("\n");
const ROLL = 640;
const STAGGER = 45;
/** Height of one digit on the strip, in em; matches .f-col's line-height. */
const STEP = 1.6;

function digitsOf(value: number, n: number): number[] {
  let s = String(Math.max(0, Math.round(value)));
  while (s.length < n) s = "0" + s;
  return s.slice(-n).split("").map(Number);
}

function leadingHidden(digits: number[]): boolean[] {
  let lead = true;
  return digits.map((d, i) => {
    if (d !== 0) lead = false;
    return lead && i < digits.length - 1;
  });
}

interface WheelState {
  value: number;
  pos: number[];
  hidden: boolean[];
  wasHidden: boolean[];
  anim: boolean;
  /** The strip has just been put in, still showing the old digits: it needs
   *  one style pass there before it can roll away from them. */
  prime: { pos: number[]; hidden: boolean[] } | null;
  token: number;
  delay: number;
}

const reduced = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function Odometer({
  value,
  digits = 2,
  delay = 0,
  className
}: {
  value: number;
  /** Wheels to keep; leading zeros fold away. */
  digits?: number;
  /** ms before the units wheel starts. */
  delay?: number;
  className?: string;
}) {
  const n = Math.max(digits, String(Math.max(0, Math.round(value))).length);
  const ref = useRef<WheelState | null>(null);
  const [, rerender] = useReducer((x: number) => x + 1, 0);
  let c = ref.current;
  if (!c || c.pos.length !== n) {
    const d = digitsOf(value, n);
    c = ref.current = { value, pos: d.map((x) => 30 + x), hidden: leadingHidden(d), wasHidden: leadingHidden(d), anim: false, prime: null, token: c?.token ?? 0, delay: 0 };
  } else if (c.value !== value) {
    const dir = value > c.value ? 1 : -1;
    const next = digitsOf(value, n);
    if (!c.anim) {
      c.wasHidden = c.hidden;
      c.prime = reduced() ? null : { pos: c.pos, hidden: c.hidden };
    }
    c.pos = c.pos.map((p, i) => {
      const cur = ((p % 10) + 10) % 10;
      return p + (dir > 0 ? (next[i] - cur + 10) % 10 : -((cur - next[i] + 10) % 10));
    });
    c.value = value;
    c.hidden = leadingHidden(next);
    c.anim = !reduced();
    c.token += 1;
    c.delay = delay;
  }
  const state = c;
  const rootRef = useRef<HTMLSpanElement | null>(null);

  useLayoutEffect(() => {
    if (!state.prime) return;
    // Settle the strip's styles where the digits stood, then let it go (all before paint).
    rootRef.current?.querySelectorAll(".f-win, .f-col").forEach((el) => void getComputedStyle(el).transform);
    state.prime = null;
    rerender();
  });

  // Once the roll lands, drop the wheels back onto the middle copy of the
  // strip without a transition, so the next roll has room either way.
  useLayoutEffect(() => {
    if (!state.anim) {
      const settled = state.pos.map((p) => 30 + (((p % 10) + 10) % 10));
      if (settled.some((p, i) => p !== state.pos[i])) {
        state.pos = settled;
        rerender();
      }
      return;
    }
    const token = state.token;
    const timer = window.setTimeout(() => {
      if (ref.current !== state || state.token !== token) return;
      state.anim = false;
      state.wasHidden = state.hidden;
      state.pos = state.pos.map((p) => 30 + (((p % 10) + 10) % 10));
      rerender();
    }, ROLL + (n - 1) * STAGGER + state.delay + 80);
    return () => window.clearTimeout(timer);
  }, [state, state.token, state.anim, n]);

  const { pos, hidden } = state.prime ?? state;
  const rolling = state.anim && !state.prime;
  return (
    <span ref={rootRef} className={`f-odo${className ? ` ${className}` : ""}${state.anim ? " is-rolling" : ""}`} aria-hidden="true">
      {pos.map((p, i) => {
        const fromRight = n - 1 - i;
        const start = state.delay + fromRight * STAGGER;
        const hide = hidden[i];
        const was = state.wasHidden[i];
        let widthTransition: string | undefined;
        if (rolling && was && !hide) widthTransition = `width 300ms cubic-bezier(.22,1,.36,1) ${start}ms, opacity 220ms ease ${start + 230}ms`;
        else if (rolling && !was && hide) widthTransition = `width 320ms cubic-bezier(.22,1,.36,1) ${start + 380}ms, opacity 200ms ease ${start + 260}ms`;
        return (
          <span
            key={i}
            className="f-win"
            style={hide || widthTransition ? { width: hide ? "0em" : undefined, opacity: hide ? 0 : 1, transition: widthTransition } : undefined}
          >
            {state.anim ? (
              <span
                key="strip"
                className="f-col"
                style={{
                  transform: `translateY(${(-p * STEP).toFixed(3)}em)`,
                  transition: rolling ? `transform ${ROLL}ms cubic-bezier(.22,1,.36,1) ${start}ms` : "none"
                }}
              >
                {STRIP}
              </span>
            ) : (
              ((p % 10) + 10) % 10
            )}
          </span>
        );
      })}
    </span>
  );
}
