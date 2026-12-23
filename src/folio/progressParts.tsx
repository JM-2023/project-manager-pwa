import { useRef, useState, type CSSProperties } from "react";
import type { TaskImportance, TaskProgress } from "../lib/progress";
import { buildSwatchMap, PROJECT_COLORS } from "../lib/projectColor";
import type { Project } from "../lib/types";
import { envelope, hue, hueSoft, outline, IMPORTANCE, PROGRESS, PROJECT_HUES, type Hue } from "./hue";
import { useFolioStrings } from "./strings";

/* ---------- a progress change, shared by the ring and the cells ---------- */

export interface ProgressChange {
  from: number;
  to: number;
  token: number;
}

/**
 * The last change of one value, kept per mounted row so the ring's arcs,
 * the four cells and the strike-through all run off the same clock.
 */
export function useProgressChange(pct: number): ProgressChange | null {
  const ref = useRef<{ last: number; change: ProgressChange | null }>({ last: pct, change: null });
  if (ref.current.last !== pct) {
    ref.current = { last: pct, change: { from: ref.current.last, to: pct, token: (ref.current.change?.token ?? 0) + 1 } };
  }
  return ref.current.change;
}

const STEP = 45;

/** When cell j (1–4) starts to change: up runs left to right, down right to left. */
export function cellDelay(j: number, ch: ProgressChange | null): number {
  if (!ch) return 0;
  const up = ch.to > ch.from;
  if (up && j > ch.from / 25 && j <= ch.to / 25) return (j - ch.from / 25 - 1) * STEP;
  if (!up && j > ch.to / 25 && j <= ch.from / 25) return (ch.from === 100 ? 140 : 0) + (ch.from / 25 - j) * STEP;
  return 0;
}

function cellChanged(j: number, ch: ProgressChange | null): boolean {
  if (!ch) return false;
  return ch.to > ch.from ? j > ch.from / 25 && j <= ch.to / 25 : j > ch.to / 25 && j <= ch.from / 25;
}

/** ms after the change when a finished task's disc lands. */
export function doneDelay(ch: ProgressChange | null): number {
  if (!ch || !(ch.to > ch.from) || ch.to !== 100) return 0;
  return (Math.abs(ch.to - ch.from) / 25) * STEP + 60;
}

/* ---------- ring: four arcs, a disc and a tick ---------- */

function arc(i: number): string {
  const s = ((-81 + i * 90) * Math.PI) / 180;
  const e = ((-9 + i * 90) * Math.PI) / 180;
  const f = (v: number) => v.toFixed(2);
  return `M${f(13 + 10 * Math.cos(s))} ${f(13 + 10 * Math.sin(s))}A10 10 0 0 1 ${f(13 + 10 * Math.cos(e))} ${f(13 + 10 * Math.sin(e))}`;
}
const ARCS = [0, 1, 2, 3].map(arc);

export function Ring({
  pct,
  change,
  onToggle,
  size = 26,
  interactive = true
}: {
  pct: number;
  change: ProgressChange | null;
  onToggle?: () => void;
  size?: number;
  interactive?: boolean;
}) {
  const { f } = useFolioStrings();
  const done = pct === 100;
  const dd = doneDelay(change);
  const svg = (
    <svg viewBox="0 0 26 26" width={size} height={size} fill="none" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
      {ARCS.map((d, i) => (
        <path
          key={i}
          d={d}
          style={{
            stroke: pct >= (i + 1) * 25 ? hue(PROGRESS, "var(--f-ink)") : envelope(PROGRESS, "var(--f-line2)"),
            transition: `stroke 200ms ${cellDelay(i + 1, change)}ms`
          }}
        />
      ))}
      <circle
        cx="13"
        cy="13"
        r="11.1"
        stroke="none"
        style={{
          fill: hue(PROGRESS, "var(--f-ink)"),
          transformOrigin: "13px 13px",
          transform: `scale(${done ? 1 : 0})`,
          transition: `transform 380ms cubic-bezier(.3,1.55,.5,1) ${done ? dd + 40 : 0}ms`
        }}
      />
      <path
        d="M8.4 13.3l3 3 6.2-6.5"
        stroke="var(--f-onInk)"
        strokeWidth="2"
        strokeLinejoin="round"
        strokeDasharray="14"
        style={{ strokeDashoffset: done ? 0 : 14, transition: `stroke-dashoffset 240ms cubic-bezier(.4,0,.2,1) ${done ? dd + 220 : 0}ms` }}
      />
    </svg>
  );
  if (!interactive) return <span className="f-ring is-static">{svg}</span>;
  return (
    <button
      type="button"
      className="f-btn f-ring"
      aria-label={done ? f.row.unmarkDone : f.row.markDone}
      aria-pressed={done}
      onClick={onToggle}
    >
      {svg}
    </button>
  );
}

/* ---------- the four cells ---------- */

/** A cell's corner: square-ish in Spectrum, round in Soft Glass. */
const CELL_R = "var(--f-r-cell, 2px)";

export function Cells({
  pct,
  change,
  onPick,
  onPreview
}: {
  pct: number;
  change: ProgressChange | null;
  onPick: (value: TaskProgress) => void;
  /** The value a hovered cell would set, or null when the pointer leaves. */
  onPreview?: (value: TaskProgress | null) => void;
}) {
  const { f } = useFolioStrings();
  const [preview, setPreview] = useState<{ v: TaskProgress; j: number } | null>(null);
  const lastTip = useRef(1);
  const done = pct === 100;
  const dd = doneDelay(change);
  const parity = change && change.token % 2 ? "A" : "B";
  const up = change ? change.to > change.from : true;

  function show(v: TaskProgress | null, j: number) {
    if (v === null) {
      setPreview(null);
      onPreview?.(null);
      return;
    }
    lastTip.current = j;
    setPreview({ v, j });
    onPreview?.(v);
  }

  const tipJ = preview?.j ?? lastTip.current;
  return (
    <div
      className="f-cells"
      role="group"
      aria-label={f.row.progressGroup}
      onPointerLeave={() => preview && show(null, 0)}
    >
      <span
        className="f-cells__tip f-num"
        aria-hidden="true"
        style={{ left: (tipJ - 1) * 24 + 12, opacity: preview ? 1 : 0, transform: `translateY(${preview ? 0 : 3}px)` }}
      >
        {preview ? `→ ${preview.v}%` : ""}
      </span>
      {[1, 2, 3, 4].map((j) => {
        const now = pct >= j * 25;
        const next = preview === null ? now : preview.v >= j * 25;
        const full = hue(PROGRESS, "var(--f-ink)");
        const leaving = hueSoft(PROGRESS, 30, "var(--f-cellClear)");
        const coming = hueSoft(PROGRESS, 55, "var(--f-cellFill)");
        const bg = now && next ? full : now ? leaving : next ? coming : envelope(PROGRESS, "transparent");
        const ring = now && next ? full : now ? leaving : next ? coming : outline("var(--f-line2)");
        const target = (pct === j * 25 ? (j - 1) * 25 : j * 25) as TaskProgress;
        const delay = cellDelay(j, change);
        const style: CSSProperties = {
          margin: done ? "0" : "0 2px",
          borderRadius: done ? (j === 1 ? `${CELL_R} 0 0 ${CELL_R}` : j === 4 ? `0 ${CELL_R} ${CELL_R} 0` : "0") : CELL_R,
          background: bg,
          boxShadow: `inset 0 0 0 1.25px ${ring}`,
          animation: cellChanged(j, change) ? `f-cell${up ? "Up" : "Down"}${parity} 420ms cubic-bezier(.2,.8,.2,1) ${delay}ms both` : "none",
          transition: `background-color 180ms ${delay}ms, box-shadow 180ms ${delay}ms, margin 260ms cubic-bezier(.5,0,.2,1) ${done ? dd : 0}ms, border-radius 260ms ${done ? dd : 0}ms`
        };
        return (
          <button
            key={j}
            type="button"
            className="f-btn f-cell"
            aria-label={f.row.progressCell(j * 25)}
            aria-pressed={now}
            onClick={() => {
              onPick(target);
              setPreview(null);
              onPreview?.(null);
            }}
            onPointerEnter={(event) => {
              if (event.pointerType === "mouse") show(target, j);
            }}
            onFocus={(event) => {
              if (event.currentTarget.matches(":focus-visible")) show(target, j);
            }}
            onBlur={() => show(null, 0)}
          >
            <span style={style} />
          </button>
        );
      })}
    </div>
  );
}

/** Small read-only cells (calendar, search, project rows). */
export function MiniCells({ pct, w = 14, h = 6 }: { pct: number; w?: number; h?: number }) {
  return (
    <span className="f-minicells" aria-hidden="true">
      {[1, 2, 3, 4].map((j) => {
        const on = pct >= j * 25;
        return (
          <span
            key={j}
            style={{
              width: w,
              height: h,
              background: on ? hue(PROGRESS, "var(--f-ink)") : envelope(PROGRESS, "transparent"),
              boxShadow: `inset 0 0 0 1px ${on ? hue(PROGRESS, "var(--f-ink)") : outline("var(--f-line2)")}`
            }}
          />
        );
      })}
    </span>
  );
}

/* ---------- importance bars ---------- */

export function ImpBars({ imp, token }: { imp: TaskImportance; token?: number }) {
  const n = 4 - imp;
  const parity = token && token % 2 ? "A" : "B";
  return (
    <span className="f-impbars" aria-hidden="true">
      {[1, 2, 3].map((i) => (
        <span
          key={i}
          style={{
            height: [4.5, 7, 10][i - 1],
            background: i <= n ? hue(IMPORTANCE[imp], "var(--f-ink)") : envelope(IMPORTANCE[imp], "var(--f-line2)"),
            animation: token && i <= n ? `f-barRise${parity} 420ms cubic-bezier(.3,1.3,.5,1) ${(i - 1) * 60}ms both` : "none"
          }}
        />
      ))}
    </span>
  );
}

export function ImpLabel({ imp, token }: { imp: TaskImportance; token?: number }) {
  const { f } = useFolioStrings();
  return (
    <span className="f-imp" style={{ color: imp === 1 ? "var(--f-text)" : "var(--f-muted)" }}>
      <ImpBars imp={imp} token={token} />
      {f.imp[imp]}
    </span>
  );
}

/** Remember when importance last changed, so its bars rise once. */
export function useChangeToken(value: unknown): number {
  const ref = useRef({ value, token: 0 });
  if (ref.current.value !== value) ref.current = { value, token: ref.current.token + 1 };
  return ref.current.token;
}

/* ---------- project marks ---------- */

/** A project's mark: `p<n>` is its swatch's place in the project palette, each with a hue of its own. */
export type MarkKind = "ink" | "none" | "all" | `p${number}`;
const CYCLE = ["ink", "accent", "mark2", "mark3"] as const;

/** A stable mark per project: its swatch's place in the palette. */
export function buildMarkMap(...lists: Array<Pick<Project, "id" | "color">>[]): Map<string, MarkKind> {
  const swatches = buildSwatchMap(...lists);
  const marks = new Map<string, MarkKind>();
  let fallback = 0;
  for (const [id, color] of swatches) {
    const index = PROJECT_COLORS.findIndex((c) => c.toLowerCase() === color.toLowerCase());
    marks.set(id, `p${index >= 0 ? index : fallback++}`);
  }
  return marks;
}

/** The hue a mark stands for in the colourful palette, if it is a project's. */
export function markHue(kind: MarkKind): Hue | null {
  if (kind[0] !== "p") return null;
  return PROJECT_HUES[Number(kind.slice(1)) % PROJECT_HUES.length];
}

/** The colour a mark paints with, in the current palette. */
export function markColor(kind: MarkKind): string {
  const h = markHue(kind);
  if (!h) return "var(--f-ink)";
  return hue(h, `var(--f-${CYCLE[Number(kind.slice(1)) % CYCLE.length]})`);
}

export function Mark({ kind, size = 8 }: { kind: MarkKind; size?: number }) {
  const style: CSSProperties = { width: size, height: size };
  if (kind === "all") style.background = `conic-gradient(${markColor("p1")} 0 25%, ${markColor("p0")} 0 50%, ${markColor("p2")} 0 75%, ${markColor("p3")} 0)`;
  else if (kind === "none") style.border = "1.25px dashed var(--f-muted)";
  else style.background = markColor(kind);
  return <span className="f-mark" style={style} aria-hidden="true" />;
}
