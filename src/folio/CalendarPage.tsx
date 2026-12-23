import { Fragment, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import {
  bucketTasksByDay,
  importanceMixForDays,
  projectFocusForDays,
  statsForTasks,
  worklogEntriesForDays,
  type PeriodStats
} from "../lib/calendarStats";
import {
  addDays,
  addMonths,
  addYears,
  eachDayInRange,
  endOfMonth,
  endOfWeek,
  endOfYear,
  monthGridWeeks,
  startOfMonth,
  startOfWeek,
  startOfYear,
  weekdayShort
} from "../lib/dates";
import { getTaskImportance, getTaskProgress, worklogBlocker, worklogOutput, type TaskImportance } from "../lib/progress";
import { useToday } from "../lib/useToday";
import type { Task } from "../lib/types";
import type { TaskPageProps } from "../pages/pageProps";
import { useFolio } from "./context";
import { Brief } from "./Brief";
import { Seg, useRoomy } from "./controls";
import { Icon } from "./Icon";
import { Odometer } from "./Odometer";
import { Stable } from "./Stable";
import { Ruler } from "./Ruler";
import { envelope, hue, IMPORTANCE, OUTPUT, PROGRESS } from "./hue";
import { ImpLabel, Mark, markHue, MiniCells, type MarkKind } from "./progressParts";
import { useFolioStrings, type FolioStrings } from "./strings";
import { isoWeek } from "./TodayPage";
import { boxOf, useSelectionGlide } from "./useSelectionGlide";

type View = "week" | "month" | "year";
type Metric = "weighted" | "done";

const VIEW_KEY = "pm:folio-cal-view";
function readView(): View {
  try {
    const v = localStorage.getItem(VIEW_KEY);
    return v === "week" || v === "year" ? v : "month";
  } catch {
    return "month";
  }
}

const INK_PROGRESS = hue(PROGRESS, "var(--f-ink)");
const IMP_COLORS = (["var(--f-ink)", "var(--f-mark2)", "var(--f-cellClear)", "var(--f-line2)"] as const).map((base, i) =>
  hue(IMPORTANCE[(i + 1) as TaskImportance], base)
);
const STAT_TINTS: Array<string | undefined> = [undefined, hue(PROGRESS, "var(--f-text)"), hue(OUTPUT, "var(--f-text)"), undefined];

// The week's columns: a recorded day becomes a plane that deepens with its value.
const heat = (v: number, has: boolean) =>
  has ? `color-mix(in srgb, ${INK_PROGRESS} ${(3 + v * 0.075).toFixed(2)}%, var(--f-plane))` : "var(--f-heat0, transparent)";
const noHover = () => undefined;
const OUTPUT_DOT = hue(OUTPUT, "var(--f-muted)");

/** A day of the year as one tick, as tall as the day went. */
const yearTick = (rec: boolean, v: number, chosen: boolean, i: number) => ({
  height: rec ? Math.max(4, Math.round(v * 0.28)) : 2,
  background: chosen ? "var(--f-now, var(--f-accent))" : rec ? INK_PROGRESS : envelope(PROGRESS, "var(--f-line2)"),
  opacity: chosen || !rec ? 1 : 0.35 + v / 150,
  transitionDelay: `${i * 6}ms`
});

function microTicks(v: number, n: number, tall: number, on: boolean) {
  const filled = Math.round(v / (100 / n));
  return Array.from({ length: n }, (_, i) => (
    <span
      key={i}
      style={{
        height: (i + 1) % 5 === 0 ? tall : Math.round(tall * 0.55),
        background: on && i < filled ? INK_PROGRESS : envelope(PROGRESS, "var(--f-line2)"),
        transitionDelay: `${i * 14}ms`
      }}
    />
  ));
}

/** What came of a task and what is in its way, under its name in the day's list. */
function DayNote({ task, f }: { task: Task; f: FolioStrings }) {
  const out = worklogOutput(task);
  const blk = worklogBlocker(task);
  if (!out && !blk) return null;
  return (
    <span className="f-row__snippet">
      {out ? (
        <span className="f-row__sn">
          <span className="f-dot f-dot--out" />
          <span className="f-ellipsis">
            {f.row.outShort} · {out}
          </span>
        </span>
      ) : null}
      {blk ? (
        <span className="f-row__sn f-accent">
          <span className="f-dot" />
          <span className="f-ellipsis">
            {f.row.blockShort} · {blk}
          </span>
        </span>
      ) : null}
    </span>
  );
}

export function FolioCalendar(props: TaskPageProps & { onOpenDay: (date: string) => void; initialDate?: string | null }) {
  const { f, lang } = useFolioStrings();
  const { wide, marks } = useFolio();
  const roomy = useRoomy();
  const { tasks, projects, archivedProjects, onOpenDay, initialDate } = props;
  const today = useToday();
  const [view, setViewState] = useState<View>(readView);
  const [metric, setMetric] = useState<Metric>("weighted");
  const [anchor, setAnchor] = useState(initialDate || today);
  const [sel, setSel] = useState(initialDate || today);
  const [swap, setSwap] = useState(0);
  const [dir, setDir] = useState(0);
  const [dswap, setDswap] = useState(0);

  function setView(next: View) {
    if (next === view) return;
    setViewState(next);
    setAnchor(sel);
    setDir(0);
    setSwap((s) => s + 1);
    try {
      if (next === "month") localStorage.removeItem(VIEW_KEY);
      else localStorage.setItem(VIEW_KEY, next);
    } catch {
      /* private mode */
    }
  }

  const buckets = useMemo(() => bucketTasksByDay(tasks), [tasks]);
  const allProjects = useMemo(() => [...projects, ...archivedProjects], [projects, archivedProjects]);
  const dayList = (date: string) => buckets.get(date) ?? [];
  const statsCache = useMemo(() => new Map<string, PeriodStats>(), [buckets]);
  const dayStats = (date: string) => {
    let s = statsCache.get(date);
    if (!s) {
      s = statsForTasks(dayList(date));
      statsCache.set(date, s);
    }
    return s;
  };
  const val = (s: PeriodStats) => (metric === "done" ? s.doneRate : s.weightedPercent);

  const range = useMemo(() => {
    if (view === "week") return { start: startOfWeek(anchor), end: endOfWeek(anchor) };
    if (view === "month") return { start: startOfMonth(anchor), end: endOfMonth(anchor) };
    return { start: startOfYear(anchor), end: endOfYear(anchor) };
  }, [view, anchor]);
  const isCurrent = today >= range.start && today <= range.end;
  // The period's record: its days up to today.
  const recordDays = useMemo(
    () => eachDayInRange(range.start, range.end < today ? range.end : today),
    [range, today]
  );
  const periodTasks = useMemo(() => recordDays.flatMap((d) => buckets.get(d) ?? []), [recordDays, buckets]);
  const S = statsForTasks(periodTasks);
  const prevRange = useMemo(() => {
    if (view === "week") return { start: addDays(range.start, -7), end: addDays(range.end, -7) };
    if (view === "month") {
      const s = addMonths(range.start, -1);
      return { start: s, end: endOfMonth(s) };
    }
    const s = addYears(range.start, -1);
    return { start: s, end: endOfYear(s) };
  }, [view, range]);
  const prevStats = useMemo(
    () => statsForTasks(eachDayInRange(prevRange.start, prevRange.end < today ? prevRange.end : today).flatMap((d) => buckets.get(d) ?? [])),
    [prevRange, today, buckets]
  );
  const activeDays = recordDays.filter((d) => dayList(d).length > 0);

  let best: { label: string; v: number } | null = null;
  if (view === "year") {
    for (let mo = 0; mo < 12; mo++) {
      const m0 = addMonths(range.start, mo);
      const list = eachDayInRange(m0, endOfMonth(m0))
        .filter((d) => d <= today)
        .flatMap((d) => buckets.get(d) ?? []);
      if (!list.length) continue;
      const v = val(statsForTasks(list));
      if (!best || v > best.v) best = { label: f.calendar.monthName(mo + 1), v };
    }
  } else {
    for (const d of activeDays) {
      const v = val(dayStats(d));
      if (!best || v > best.v) best = { label: f.calendar.monthDay(Number(d.slice(5, 7)), Number(d.slice(8, 10))), v };
    }
  }

  // Streaks run over every recorded day up to today, not just this period.
  const streak = useMemo(() => {
    let cur = 0;
    let d = today;
    while ((buckets.get(d) ?? []).length) {
      cur += 1;
      d = addDays(d, -1);
    }
    const days = Array.from(buckets.keys()).filter((k) => k <= today).sort();
    let longest = 0;
    let run = 0;
    let prev = "";
    for (const k of days) {
      run = prev && addDays(prev, 1) === k ? run + 1 : 1;
      longest = Math.max(longest, run);
      prev = k;
    }
    return { cur, longest };
  }, [buckets, today]);

  const mix = importanceMixForDays(buckets, recordDays);
  const focus = projectFocusForDays(buckets, recordDays, allProjects, { noProject: f.noProject, unknownProject: f.noProject }).slice(0, 6);
  const outputs = worklogEntriesForDays(buckets, recordDays, "output");
  const blockers = worklogEntriesForDays(buckets, recordDays, "blocker");

  /* ---------- navigation ---------- */

  function go(step: number) {
    setDir(step);
    setSwap((s) => s + 1);
    setAnchor((a) => (view === "week" ? addDays(a, step * 7) : view === "month" ? addMonths(startOfMonth(a), step) : addYears(startOfYear(a), step)));
  }
  function jump() {
    setDir(today > range.end ? 1 : -1);
    setSwap((s) => s + 1);
    setAnchor(today);
    pickDay(today);
  }
  function pickDay(date: string) {
    if (date === sel) return;
    setSel(date);
    setDswap((s) => s + 1);
  }
  const lastClick = useRef<{ date: string; at: number } | null>(null);
  function clickDay(date: string) {
    // A second tap on the chosen day opens it on Today.
    const now = performance.now();
    if (date === sel && lastClick.current?.date === date && now - lastClick.current.at < 450) {
      onOpenDay(date);
      return;
    }
    lastClick.current = { date, at: now };
    pickDay(date);
  }

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    const tag = (event.target as HTMLElement).tagName;
    if (tag === "INPUT" || tag === "TEXTAREA") return;
    const steps: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    if (event.key in steps && view !== "year") {
      event.preventDefault();
      const next = addDays(sel, steps[event.key]);
      pickDay(next);
      if (next < range.start || next > range.end) {
        setDir(next > range.end ? 1 : -1);
        setSwap((s) => s + 1);
        setAnchor(next);
      }
      window.requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-day="${next}"]`)?.focus({ preventScroll: false }));
    } else if (event.key === "Enter" && (event.target as HTMLElement).dataset.day) {
      event.preventDefault();
      onOpenDay(sel);
    }
  }

  // Keep the chosen day inside the period shown.
  useEffect(() => {
    if (sel < range.start || sel > range.end) {
      const inside = isCurrent ? today : range.start;
      setSel(inside);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range.start, range.end]);

  /* ---------- the title ---------- */

  const y = Number(anchor.slice(0, 4));
  const mo = Number(anchor.slice(5, 7));
  const titleParts: Array<string | number> =
    view === "month" ? f.calendar.monthTitle(y, mo) : view === "week" ? f.calendar.weekTitle(Number(range.end.slice(0, 4)), isoWeek(range.start)) : f.calendar.yearTitle(y);
  const md = (d: string) => f.calendar.monthDay(Number(d.slice(5, 7)), Number(d.slice(8, 10)));
  const titleSub = view === "week" ? `${md(range.start)} – ${md(range.end)}` : "";
  const rangeText =
    view === "month" ? `${md(range.start)} – ${md(range.end)}` : view === "week" ? `${md(range.start)} – ${md(range.end)}` : `${f.calendar.monthName(1)} – ${f.calendar.monthName(12)}`;
  // A phone's title is the period alone; the line over it says which year's, or which days'.
  const shortParts: Array<string | number> = view === "month" ? f.calendar.monthOnly(mo) : view === "week" ? f.calendar.weekOnly(isoWeek(range.start)) : titleParts;
  const titleLine = (parts: Array<string | number>, sub: string) => (
    <>
      <span className="f-date-title__main">
        {parts.map((part, i) =>
          typeof part === "string" && !/^\d+$/.test(part) ? (
            <span key={i} className="f-date-title__unit">
              {part}
            </span>
          ) : (
            <Odometer key={i} value={Number(part)} digits={1} className="f-num" />
          )
        )}
      </span>
      {sub ? <span className="f-date-title__sub">{sub}</span> : null}
    </>
  );
  // The arrows follow the title, so it holds the room of the widest title
  // this view can show (Stable.tsx): every month that can be named (the
  // two-digit ones in Chinese), or a two-digit week over its widest span.
  const monthsToReserve = lang === "zh" ? [10, 11, 12] : Array.from({ length: 12 }, (_, i) => i + 1);
  const titleGhosts =
    view === "month"
      ? monthsToReserve.map((m) => titleLine(f.calendar.monthTitle(y, m), ""))
      : view === "week"
        ? monthsToReserve.map((m) => titleLine(f.calendar.weekTitle(y, 53), `${f.calendar.monthDay(m, 28)} – ${f.calendar.monthDay(m, 28)}`))
        : [];
  const shortRange =
    range.start.slice(0, 7) === range.end.slice(0, 7) ? `${md(range.start)} – ${f.calendar.dayOnly(Number(range.end.slice(8, 10)))}` : titleSub;
  const shortEyebrow = view === "month" ? f.calendar.yearOnly(y) : view === "week" ? shortRange : `${f.dayWord.today} ${md(today)}`;
  const eyebrow = `${f.dayWord.today} ${md(today)} · ${weekdayShort(today, lang)} · ${f.week(isoWeek(today))}`;
  const swapAnim = swap ? `f-swap${swap % 2 ? "A" : "B"} 380ms cubic-bezier(.22,1,.36,1) both` : undefined;
  const swapStyle = { animation: swapAnim, ["--sx" as string]: `${dir * 22}px` };

  const sumLabel = metric === "done" ? f.calendar.summary.done : f.calendar.summary.weighted;
  const delta = val(S) - val(prevStats);

  /* ---------- the selected day ---------- */

  const selTasks = dayList(sel);
  const selStats = dayStats(sel);
  const markOf = (task: Task): MarkKind => (task.project_id ? marks.get(task.project_id) ?? "ink" : "none");
  const nameOf = (task: Task) => allProjects.find((p) => p.id === task.project_id)?.name ?? f.noProject;

  const weekdays = wide ? f.calendar.weekdaysLong : f.calendar.weekdays;

  // The chosen day's mark travels from day to day, stretching a little on the
  // way; a new period brings it in with the grid instead. Spectrum draws it as
  // a ring over the cells, Soft Glass as a tint under their words.
  const gridRef = useRef<HTMLElement | null>(null);
  const glide = useSelectionGlide(
    view === "year" ? null : sel,
    () => (view === "year" ? null : boxOf(gridRef.current?.querySelector<HTMLElement>(`[data-day="${sel}"]`))),
    { scope: `${view}:${range.start}`, stretch: 0.4 }
  );
  const dayMark = <span ref={glide} className="f-glide f-glide--day" aria-hidden="true" />;

  /* ---------- the year's months ---------- */

  const months =
    view !== "year"
      ? []
      : Array.from({ length: 12 }, (_, m) => {
          const m0 = addMonths(range.start, m);
          const days = eachDayInRange(m0, endOfMonth(m0));
          return {
            m0,
            days,
            list: days.filter((d) => d <= today).flatMap((d) => buckets.get(d) ?? []),
            isCur: m0.slice(0, 7) === today.slice(0, 7),
            openMonth: () => {
              setViewState("month");
              setAnchor(m0);
              setDir(0);
              setSwap((s) => s + 1);
            }
          };
        });
  const bare = (month: (typeof months)[number]) => !month.isCur && month.list.length === 0;

  /* ---------- the period in numbers ---------- */

  const stats = [S.taskCount, S.doneCount, S.outputCount, S.blockedCount].map((value, i) => ({
    label: f.calendar.stats[i],
    value,
    color: i === 3 && value > 0 ? "var(--f-accent)" : value > 0 ? STAT_TINTS[i] : undefined
  }));
  const change =
    S.taskCount || prevStats.taskCount ? (
      <span className="f-csum__delta" style={{ color: delta < 0 ? "var(--f-accent)" : "var(--f-muted)" }}>
        {f.calendar.vsLast[view]} {delta >= 0 ? "+" : "−"}
        {Math.abs(delta)}
        {f.calendar.pt}
      </span>
    ) : null;
  const details = (
    <>
      <div className="f-csum__lines">
        <div>
          <span className="f-muted">{f.calendar.activeDays}</span>
          <span>
            <span className="f-num">
              <Odometer value={activeDays.length} digits={1} />
            </span>
            <span className="f-muted"> {f.calendar.days(activeDays.length)}</span>
          </span>
        </div>
        <div>
          <span className="f-muted">{f.calendar.best}</span>
          <span>
            {best ? (
              <>
                <span className="f-num">{best.v}</span>
                <span className="f-muted">% · {best.label}</span>
              </>
            ) : (
              <span className="f-muted">—</span>
            )}
          </span>
        </div>
        <div>
          <span className="f-muted">{f.calendar.streak}</span>
          <span>
            <span className="f-num">
              <Odometer value={streak.cur} digits={1} />
            </span>
            <span className="f-muted">
              {" "}
              {f.calendar.days(streak.cur)} · {lang === "zh" ? "最长" : "best"} {streak.longest}
            </span>
          </span>
        </div>
      </div>
      <div className="f-csum__mix">
        <span className="f-small f-muted">{f.calendar.mix}</span>
        <div className="f-mix__bar">
          {mix.map((band, i) => (
            <span
              key={band.importance}
              style={{ flexGrow: S.taskCount ? band.taskCount : 0, background: IMP_COLORS[i] }}
            />
          ))}
        </div>
        <div className="f-csum__mixkeys">
          {mix.map((band, i) => (
            <span key={band.importance}>
              <span className="f-mark" style={{ width: 7, height: 7, background: IMP_COLORS[i] }} />
              {f.imp[band.importance as TaskImportance]}
              <span className="f-num f-text">{band.taskCount}</span>
            </span>
          ))}
        </div>
      </div>
      {focus.length ? (
        <div className="f-csum__projs">
          <span className="f-small f-muted">{f.calendar.projects}</span>
          {focus.map((row) => (
            <div key={row.id} className="f-csum__proj">
              <span className="f-csum__pname">
                <Mark kind={row.id === "none" ? "none" : marks.get(row.id) ?? "ink"} />
                <span className="f-ellipsis">{row.name}</span>
              </span>
              <span className="f-csum__track">
                <span
                  style={{
                    width: `${Math.round(row.weightShare)}%`,
                    background: hue(row.id === "none" ? "slate" : markHue(marks.get(row.id) ?? "ink") ?? PROGRESS, "var(--f-ink)")
                  }}
                />
              </span>
              <span className="f-num f-small">{Math.round(row.weightShare)}%</span>
            </div>
          ))}
        </div>
      ) : null}
    </>
  );

  return (
    <main className="page-content f-page f-calendar" onKeyDown={onKeyDown}>
      <header className="f-head">
        <div className="f-head__text">
          <span className="f-eyebrow">{wide ? eyebrow : shortEyebrow}</span>
          <h1 className="f-date-title" aria-label={titleParts.join("")}>
            {wide ? <Stable ghosts={titleGhosts}>{titleLine(titleParts, titleSub)}</Stable> : titleLine(shortParts, "")}
          </h1>
        </div>
        <div className="f-today__arrows">
          <button type="button" className="f-btn f-ib f-press" aria-label={lang === "zh" ? "上一时段" : "Previous"} onClick={() => go(-1)}>
            <Icon name="left" size={17} stroke={2} />
          </button>
          <button
            type="button"
            className="f-btn f-tb f-press f-today__now"
            aria-disabled={isCurrent || undefined}
            aria-label={isCurrent ? undefined : lang === "zh" ? "回到当前时段" : "Back to Now"}
            onClick={() => {
              if (!isCurrent) jump();
            }}
          >
            {f.dayWord.today}
          </button>
          <button type="button" className="f-btn f-ib f-press" aria-label={lang === "zh" ? "下一时段" : "Next"} onClick={() => go(1)}>
            <Icon name="right" size={17} stroke={2} />
          </button>
        </div>
        <span className="f-flex" />
        <div className="f-calendar__segs">
          <Seg
            ariaLabel={f.calendar.viewAria}
            value={view}
            itemWidth={wide ? 64 : 0}
            onChange={setView}
            options={(["week", "month", "year"] as View[]).map((id) => ({ id, label: f.calendar.views[id] }))}
          />
          <Seg
            ariaLabel={f.calendar.metricAria}
            value={metric}
            itemWidth={wide ? 76 : 0}
            onChange={setMetric}
            options={(["weighted", "done"] as Metric[]).map((id) => ({ id, label: f.calendar.metrics[id] }))}
          />
        </div>
      </header>

      <div className="f-calendar__layout" data-view={view}>
        <div className="f-calendar__main">
          {view === "month" ? (
            <section className="f-month" aria-label={f.calendar.views.month}>
              <div className="f-month__head" aria-hidden="true">
                {weekdays.map((w, i) => (
                  <span key={w} style={{ color: i >= 5 ? "var(--f-muted)" : undefined }}>
                    {w}
                  </span>
                ))}
              </div>
              <div ref={(el) => { gridRef.current = el; }} className="f-month__grid f-glideHost" style={swapStyle} key={`m${range.start}`}>
                {monthGridWeeks(anchor)
                  // The empty sixth week keeps what stands beside the grid still; with the day right under it, it is only a gap.
                  .filter((days) => roomy || days.some((day) => day.inMonth))
                  .flat()
                  .map(({ date, inMonth }, ci) => {
                    const list = inMonth ? dayList(date) : [];
                    const s = dayStats(date);
                    const has = inMonth && list.length > 0 && date <= today;
                    const v = val(s);
                    const isT = date === today;
                    const isS = date === sel && inMonth;
                    const fut = date > today;
                    const wave = (Math.floor(ci / 7) + (ci % 7)) * 14;
                    const out = has && list.some((task) => worklogOutput(task));
                    const blk = has && list.some((task) => worklogBlocker(task));
                    return (
                      <button
                        key={date}
                        type="button"
                        data-day={inMonth ? date : undefined}
                        className="f-btn f-dcell f-press2"
                        aria-label={`${md(date)}${has ? ` ${sumLabel} ${v}%` : list.length ? ` ${f.calendar.taskN(list.length)}` : ""}${out ? ` · ${f.calendar.hasOutput}` : ""}${blk ? ` · ${f.calendar.hasBlocker}` : ""}`}
                        aria-pressed={isS}
                        disabled={!inMonth}
                        onClick={() => clickDay(date)}
                      >
                        <span className="f-dcell__ring" aria-hidden="true" />
                        <span className="f-dcell__top">
                          <span
                            className={`f-num f-dcell__d${isT ? " is-today" : ""}`}
                            style={{
                              background: isT ? "var(--f-ink)" : "transparent",
                              color: isT ? "var(--f-onInk)" : !inMonth ? "var(--f-line2)" : fut ? "var(--f-muted)" : "var(--f-text)",
                              fontWeight: isT ? 600 : 400
                            }}
                          >
                            {Number(date.slice(8, 10))}
                          </span>
                          <span className="f-dcell__dots" aria-hidden="true">
                            {out ? <span className="f-dot" style={{ background: OUTPUT_DOT }} /> : null}
                            {blk ? <span className="f-dot" style={{ background: "var(--f-accent)" }} /> : null}
                          </span>
                        </span>
                        <span className="f-dcell__foot" aria-hidden="true" style={{ opacity: has ? 1 : 0, transitionDelay: `${wave}ms` }}>
                          <span className="f-num f-dcell__v">
                            {has ? v : ""}
                            {has ? <span className="f-unit">%</span> : null}
                          </span>
                          <span className="f-microticks">{microTicks(v, 10, 14, has)}</span>
                        </span>
                      </button>
                    );
                  })}
                {dayMark}
              </div>
              {wide ? (
                <div className="f-month__legend" aria-hidden="true">
                  <span>
                    <span className="f-dot" style={{ background: OUTPUT_DOT }} />
                    {f.calendar.hasOutput}
                  </span>
                  <span>
                    <span className="f-dot" style={{ background: "var(--f-accent)" }} />
                    {f.calendar.hasBlocker}
                  </span>
                </div>
              ) : null}
            </section>
          ) : null}

          {view === "week" ? (
            <section ref={gridRef} className="f-wcols f-glideHost" aria-label={f.calendar.views.week} key={`w${range.start}`} style={swapStyle}>
              {eachDayInRange(range.start, range.end).map((date, i) => {
                const list = dayList(date);
                const s = dayStats(date);
                const has = list.length > 0 && date <= today;
                const v = val(s);
                const isT = date === today;
                const isS = date === sel;
                // The column's ground is a layer of its own, so the highlight can
                // pass between it and the words (Soft Glass).
                return (
                  <Fragment key={date}>
                    <button
                      type="button"
                      data-day={date}
                      className="f-btn f-wcol"
                      aria-pressed={isS}
                      aria-label={`${md(date)} ${weekdays[i]}${has ? ` ${v}%` : ""}`}
                      onClick={() => clickDay(date)}
                      style={{ gridColumn: i + 1 }}
                    >
                      <span className="f-dcell__ring" aria-hidden="true" />
                      <span className="f-wcol__top">
                        <span className="f-small f-muted">{weekdays[i]}</span>
                        <span
                          className={`f-num f-dcell__d${isT ? " is-today" : ""}`}
                          style={{ background: isT ? "var(--f-ink)" : "transparent", color: isT ? "var(--f-onInk)" : "var(--f-text)" }}
                        >
                          {Number(date.slice(8, 10))}
                        </span>
                      </span>
                      <span className="f-num f-wcol__v" style={{ color: has ? "var(--f-text)" : "var(--f-line2)" }}>
                        {has ? v : "—"}
                        {has ? <span className="f-unit">%</span> : null}
                      </span>
                      <span className="f-microticks f-microticks--tall" aria-hidden="true">
                        {microTicks(v, 20, 12, has)}
                      </span>
                      <span className="f-wcol__tasks">
                        {(wide ? list.slice(0, roomy ? 6 : 3) : []).map((task) => {
                          const pct = getTaskProgress(task);
                          return (
                            <span key={task.id} className="f-wcol__task">
                              <span className="f-clamp2" style={{ color: pct === 100 ? "var(--f-muted)" : "var(--f-text)" }}>
                                {task.title || f.untitled}
                              </span>
                              <MiniCells pct={pct} w={12} h={5} />
                            </span>
                          );
                        })}
                        {wide && !roomy && list.length > 3 ? <span className="f-num f-small f-muted">+{list.length - 3}</span> : null}
                      </span>
                    </button>
                    <span className="f-wcol__ground" aria-hidden="true" style={{ gridColumn: i + 1, background: heat(v, has) }} />
                  </Fragment>
                );
              })}
              {dayMark}
            </section>
          ) : null}

          {view === "year" ? (
            <section className="f-year" aria-label={f.calendar.views.year} key={`y${range.start}`} style={swapStyle}>
              {/* A year is twelve rulers: a tick a day, as tall as the day went. */}
              {months.map((month, m) => {
                const { m0, days, list, isCur, openMonth } = month;
                const has = list.length > 0;
                const v = has ? val(statsForTasks(list)) : 0;
                const label = `${f.calendar.monthName(m + 1)}${has ? ` ${v}%` : ""}`;
                const total = (
                  <span className="f-num f-ymonth__v" style={{ color: has ? (isCur ? "var(--f-text)" : "var(--f-muted)") : "var(--f-line2)" }}>
                    {has ? `${v}%` : "—"}
                  </span>
                );
                // A day's tick is too fine for a finger: on a phone the whole row is its month.
                if (!wide) {
                  // Months in a row with nothing in them share one line.
                  if (bare(month)) {
                    if (m > 0 && bare(months[m - 1])) return null;
                    const run = months.slice(m);
                    const end = run.findIndex((next) => !bare(next));
                    return (
                      <div key={m0} className="f-ybare">
                        {run.slice(0, end < 0 ? undefined : end).map((next) => (
                          <button key={next.m0} type="button" className="f-btn f-press2" onClick={next.openMonth}>
                            {f.calendar.monthName(Number(next.m0.slice(5, 7)))}
                          </button>
                        ))}
                      </div>
                    );
                  }
                  return (
                    <button key={m0} type="button" className={`f-btn f-ymonth f-press2${isCur ? " is-current" : ""}`} aria-label={label} onClick={openMonth}>
                      <span className="f-ymonth__head">{f.calendar.monthName(m + 1)}</span>
                      <span className="f-ymonth__ticks" aria-hidden="true">
                        {days.map((d, di) => {
                          const rec = dayList(d).length > 0 && d <= today;
                          return (
                            <span key={d} className={`f-yday${rec ? " has-day" : ""}`}>
                              <span style={yearTick(rec, val(dayStats(d)), false, di)} />
                            </span>
                          );
                        })}
                      </span>
                      {total}
                    </button>
                  );
                }
                return (
                  <div key={m0} className={`f-ymonth${isCur ? " is-current" : ""}`}>
                    <button
                      type="button"
                      className="f-btn f-ymonth__head"
                      aria-label={label}
                      onClick={openMonth}
                    >
                      {f.calendar.monthName(m + 1)}
                    </button>
                    <div className="f-ymonth__ticks">
                      {days.map((d, di) => {
                        const rec = dayList(d).length > 0 && d <= today;
                        const dv = val(dayStats(d));
                        const isS = d === sel;
                        return (
                          <button
                            key={d}
                            type="button"
                            className={`f-btn f-yday${rec ? " has-day" : ""}`}
                            aria-label={`${md(d)}${rec ? ` ${dv}%` : ""}`}
                            aria-pressed={isS}
                            onClick={() => clickDay(d)}
                          >
                            <span style={yearTick(rec, dv, isS, di)} />
                          </button>
                        );
                      })}
                    </div>
                    {total}
                  </div>
                );
              })}
            </section>
          ) : null}

          <div className="f-logs">
            <section className="f-log" aria-label={f.calendar.outputs[view]}>
              <div className="f-log__head">
                <span className="f-h3">{f.calendar.outputs[view]}</span>
                <span className="f-num f-small f-muted">{outputs.length}</span>
              </div>
              {outputs.slice(0, 8).map((entry, i) => (
                <div key={`${entry.task.id}`} className="f-log__row" style={{ animationDelay: `${120 + i * 30}ms` }}>
                  <span className="f-num f-small f-muted">{md(entry.date)}</span>
                  <span className="f-log__body">
                    <span>{entry.text}</span>
                    <span className="f-small f-muted f-ellipsis">{entry.task.title}</span>
                  </span>
                </div>
              ))}
              {outputs.length === 0 ? <span className="f-log__empty">{f.calendar.outputsEmpty}</span> : null}
            </section>
            <section className="f-log" aria-label={f.calendar.blockers}>
              <div className="f-log__head">
                <span className="f-h3">{f.calendar.blockers}</span>
                <span className="f-num f-small f-muted">{blockers.length}</span>
              </div>
              {blockers.slice(0, 8).map((entry, i) => (
                <div key={`${entry.task.id}`} className="f-log__row" style={{ animationDelay: `${120 + i * 30}ms` }}>
                  <span className="f-num f-small f-muted">{md(entry.date)}</span>
                  <span className="f-log__body">
                    <span className="f-accent f-log__blk">
                      <span className="f-dot f-dot--sm" />
                      {entry.text}
                    </span>
                    <span className="f-small f-muted f-ellipsis">{entry.task.title}</span>
                  </span>
                </div>
              ))}
              {blockers.length === 0 ? <span className="f-log__empty">{f.calendar.blockersEmpty}</span> : null}
            </section>
          </div>
        </div>

        <aside className="f-calendar__aside" aria-label={sumLabel}>
          {roomy ? (
            <section className="f-csum f-inkzone">
              <div className="f-csum__head">
                <span className="f-eyebrow">{sumLabel}</span>
                <span className="f-small f-muted">{rangeText}</span>
              </div>
              <div className="f-num f-csum__big" role="img" aria-label={`${sumLabel} ${val(S)}%`}>
                <Odometer value={val(S)} digits={1} />
                <span className="f-csum__pct">%</span>
                {change}
              </div>
              <div className="f-csum__stats">
                {stats.map((s) => (
                  <div key={s.label}>
                    <span className="f-small f-muted">{s.label}</span>
                    <span className="f-num f-csum__v" style={{ color: s.color }}>
                      <Odometer value={s.value} digits={1} />
                    </span>
                  </div>
                ))}
              </div>
              {details}
            </section>
          ) : (
            <div className="f-csum-slot">
              <Brief
                name="calendar"
                folded
                value={val(S)}
                label={sumLabel}
                valueLabel={`${sumLabel} ${val(S)}%`}
                verdict={null}
                aside={change}
                stats={stats}
                ruler={
                  <Ruler value={val(S)} contrib={[]} preview={null} liftChunk={-1} focusChunk={-1} hover={null} onHover={noHover} ariaLabel={`${sumLabel} ${val(S)}%`} />
                }
              >
                {details}
              </Brief>
            </div>
          )}

          <section className="f-cday" aria-label={md(sel)}>
            <div className="f-cday__head" key={`h${dswap}`}>
              <span className="f-cday__title">
                <span className="f-h3">{md(sel)}</span>
                <span className="f-small f-muted">
                  {weekdayShort(sel, lang)}
                  {sel === today ? ` · ${f.dayWord.today}` : ""}
                </span>
              </span>
              <span className="f-num f-cday__v">
                <Odometer value={val(selStats)} digits={1} />
                <span className="f-unit">%</span>
              </span>
            </div>
            <div key={`d${dswap}`}>
              {selTasks.map((task, i) => {
                const pct = getTaskProgress(task);
                return (
                  <div key={task.id} className="f-cday__row f-land" style={{ animationDelay: `${i * 30}ms` }}>
                    <span className="f-cday__text">
                      <span className="f-ellipsis" style={{ color: pct === 100 ? "var(--f-muted)" : "var(--f-text)" }}>
                        {task.title || f.untitled}
                      </span>
                      <span className="f-cday__meta">
                        <ImpLabel imp={getTaskImportance(task)} />
                        <span className="f-row__proj">
                          <Mark kind={markOf(task)} size={7} />
                          <span className="f-ellipsis">{nameOf(task)}</span>
                        </span>
                      </span>
                      {roomy ? null : <DayNote task={task} f={f} />}
                    </span>
                    <span className="f-cday__pct">
                      <MiniCells pct={pct} />
                      <span className="f-num f-small" style={{ color: pct === 100 ? "var(--f-muted)" : "var(--f-text)" }}>
                        {pct}%
                      </span>
                    </span>
                  </div>
                );
              })}
              {selTasks.length === 0 ? <span className="f-log__empty">{sel > today ? f.calendar.dayFuture : f.calendar.dayEmpty}</span> : null}
            </div>
            <div className="f-cday__foot">
              <button type="button" className="f-btn f-tb f-press" onClick={() => onOpenDay(sel)}>
                <Icon name="today" size={15} />
                {f.calendar.openDay}
              </button>
            </div>
          </section>
        </aside>
      </div>
    </main>
  );
}
