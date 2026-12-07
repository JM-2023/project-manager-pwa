import { useCallback, useMemo, useRef, useState } from "react";
import { bucketTasksByDay, isCalendarTask, taskRecordDate } from "../lib/calendarStats";
import { addDays, formatDayLabel, weekdayLong, weekdayLongNames, weekdayShort } from "../lib/dates";
import { getTaskImportance, getTaskProgress, importancePriority, importanceWeight, summarizeProgress, type TaskProgress } from "../lib/progress";
import { useI18n } from "../lib/i18n";
import { useToday } from "../lib/useToday";
import type { Task } from "../lib/types";
import type { TaskPageProps } from "../pages/pageProps";
import { useFolio } from "./context";
import { Icon } from "./Icon";
import { flyCard } from "./motion";
import { Odometer } from "./Odometer";
import { Stable } from "./Stable";
import { hue, OUTPUT, PROGRESS } from "./hue";
import { markHue } from "./progressParts";
import { Ruler, ownerOf, type Contribution } from "./Ruler";
import { useFolioStrings } from "./strings";
import { TaskList, useRowController } from "./TaskList";
import { copyInput, progressChanges, shiftedDay } from "./taskOps";
import type { RowContext } from "./TaskRow";

export function isoWeek(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  const n = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - n);
  const y0 = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return Math.ceil(((t.getTime() - y0.getTime()) / 86400000 + 1) / 7);
}

const pts = (x: number) => String(Math.round(x * 10) / 10);

export function FolioToday(props: TaskPageProps & { selectedDate: string | null; onDateChange: (date: string) => void }) {
  const { f, lang } = useFolioStrings();
  const { m } = useI18n();
  const { wide, marks, offerUndo, purgeTask } = useFolio();
  const { projects, tasks, onCreateTask, onUpdateTask, onDeleteTask, onMoveTasks, selectedDate, onDateChange } = props;
  const today = useToday();
  const viewDate = selectedDate ?? today;
  const isToday = viewDate === today;

  // Which way the day moved, for the list's slide.
  const [shown, setShown] = useState(viewDate);
  const [dir, setDir] = useState(1);
  const [swap, setSwap] = useState(0);
  if (shown !== viewDate) {
    setShown(viewDate);
    setDir(viewDate > shown ? 1 : -1);
    setSwap((s) => s + 1);
  }

  const buckets = useMemo(() => bucketTasksByDay(tasks), [tasks]);
  const dayTasks = useMemo(() => tasks.filter((task) => isCalendarTask(task) && taskRecordDate(task) === viewDate), [tasks, viewDate]);
  const sum = summarizeProgress(dayTasks);
  const value = sum.weightedPercent;
  const doneCount = dayTasks.filter((task) => getTaskProgress(task) === 100).length;
  const unfinished = dayTasks.filter((task) => getTaskProgress(task) < 100);

  const controller = useRowController(useMemo(() => dayTasks.map((task) => task.id), [dayTasks]));
  const leaveDir = useRef(new Map<string, number>()).current;
  const prevRef = useRef<HTMLButtonElement | null>(null);
  const nextRef = useRef<HTMLButtonElement | null>(null);
  const [autoFocusId, setAutoFocusId] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ id: string; v: TaskProgress } | null>(null);
  const [rh, setRh] = useState<number | null>(null);

  /* ---------- actions ---------- */

  const targetFor = (offset: number) => (offset > 0 ? nextRef.current : prevRef.current);

  const moveTask = useCallback(
    (task: Task, offset: number) => {
      leaveDir.set(task.id, offset > 0 ? 1 : -1);
      flyCard(controller.rowEls.current.get(task.id), targetFor(offset), task.title || f.untitled, offset > 0 ? 1 : -1);
      onMoveTasks([task], shiftedDay(task, offset));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [onMoveTasks, f]
  );

  const copyTask = useCallback(
    (task: Task, offset: number) => {
      const date = shiftedDay(task, offset);
      flyCard(controller.rowEls.current.get(task.id), targetFor(offset), task.title || f.untitled, offset > 0 ? 1 : -1);
      const id = onCreateTask(copyInput(task, date));
      offerUndo(f.row.copied(formatDayLabel(date, lang)), () => {
        const copy = { ...task, id } as Task;
        purgeTask(copy);
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [onCreateTask, offerUndo, purgeTask, f, lang]
  );

  const deleteTask = useCallback(
    (task: Task) => {
      leaveDir.set(task.id, -0.6);
      onDeleteTask(task);
    },
    [onDeleteTask, leaveDir]
  );

  const onPreview = useCallback((task: Task, v: TaskProgress | null) => {
    setPreview(v === null ? null : { id: task.id, v });
  }, []);

  const ctx: RowContext = useMemo(
    () => ({ projects, marks, wide, showDate: false, onUpdate: onUpdateTask, onDelete: deleteTask, onMove: moveTask, onCopy: copyTask, onPreview }),
    [projects, marks, wide, onUpdateTask, deleteTask, moveTask, copyTask, onPreview]
  );

  function addTask() {
    const id = onCreateTask({
      title: "",
      project_id: null,
      status: "todo",
      priority: importancePriority(2),
      start_date: viewDate,
      next_action: null,
      extra_json: JSON.stringify({ importance: 2, progress_percent: 0 })
    });
    setAutoFocusId(id);
    controller.setExpandedId(id);
  }

  function rollover() {
    if (unfinished.length === 0) return;
    controller.setExpandedId(null);
    const list = unfinished.slice();
    list.forEach((task, j) => {
      leaveDir.set(task.id, 1);
      window.setTimeout(() => flyCard(controller.rowEls.current.get(task.id), nextRef.current, task.title || f.untitled, 1), j * 80);
    });
    onMoveTasks(list, addDays(viewDate, 1));
  }

  /* ---------- the band: who owns which filled points ---------- */

  const live = dayTasks;
  const tw = sum.totalWeight;
  const contrib: Contribution[] = [];
  let acc = 0;
  for (const task of live) {
    const c = tw ? (importanceWeight(getTaskImportance(task)) * getTaskProgress(task)) / tw : 0;
    if (c > 0) {
      const mark = task.project_id ? marks.get(task.project_id) : undefined;
      contrib.push({ id: task.id, a: acc, b: acc + c, hue: mark ? markHue(mark) : null });
      acc += c;
    }
  }
  const hovChunk = rh != null && rh >= 1 && rh <= value && contrib.length ? ownerOf(contrib, rh) : -1;
  let gapBest: Task | null = null;
  let gapGain = 0;
  if (rh != null && rh > value) {
    for (const task of live) {
      const g = (importanceWeight(getTaskImportance(task)) * (100 - getTaskProgress(task))) / (tw || 1);
      if (g > gapGain + 0.01) {
        gapGain = g;
        gapBest = task;
      }
    }
  }
  const hoverId = hovChunk >= 0 ? contrib[hovChunk].id : gapBest ? gapBest.id : null;
  const sel = live.find((task) => task.id === controller.expandedId) ?? null;
  const share = (task: Task) => Math.round((importanceWeight(getTaskImportance(task)) / (tw || 1)) * 100);
  const previewTarget = preview ?? (gapBest ? { id: gapBest.id, v: 100 as TaskProgress } : null);
  let previewValue: number | null = null;
  if (previewTarget) {
    const pv = summarizeProgress(
      live.map((task) => (task.id === previewTarget.id ? ({ ...task, ...progressChanges(task, previewTarget.v) } as Task) : task))
    ).weightedPercent;
    previewValue = pv === value ? null : pv;
  }
  const selChunk = sel ? contrib.findIndex((c) => c.id === sel.id) : -1;
  const liftChunk = hovChunk >= 0 ? hovChunk : rh == null ? selChunk : -1;
  const dayWord = f.today.dayHere(isToday);
  const titleOf = (task: Task) => task.title || f.untitled;

  let caption: string;
  let capKey: string;
  if (hovChunk >= 0) {
    const hc = contrib[hovChunk];
    const task = live.find((t) => t.id === hc.id)!;
    caption = f.today.chunk(titleOf(task), pts(hc.b - hc.a), getTaskProgress(task), share(task));
    capKey = `h${hc.id}`;
  } else if (rh != null && rh > value) {
    caption = gapBest ? f.today.gap(100 - value, titleOf(gapBest), pts(gapGain)) : f.today.full(dayWord);
    capKey = "gap";
  } else if (previewValue != null) {
    caption = f.today.preview(value, previewValue);
    capKey = "pv";
  } else if (sel) {
    caption = f.today.selected(titleOf(sel), dayWord, share(sel), pts((importanceWeight(getTaskImportance(sel)) / (tw || 1)) * 25));
    capKey = `s${sel.id}`;
  } else {
    caption = f.today.caption;
    capKey = "";
  }

  /* ---------- last 7 days ---------- */

  const week = Array.from({ length: 7 }, (_, i) => {
    const date = addDays(viewDate, i - 6);
    const list = buckets.get(date) ?? [];
    const v = list.length ? summarizeProgress(list).weightedPercent : null;
    return { date, v, on: date === viewDate, label: date === today ? f.today.todayShort : weekdayShort(date, lang).replace("周", "") };
  });

  /* ---------- header ---------- */

  const [, month, day] = viewDate.split("-").map(Number);
  const eyebrow = `${weekdayLong(viewDate, lang)} · ${f.week(isoWeek(viewDate))}`;
  const monthAbbr = (mo: number) => new Date(2026, mo - 1, 1).toLocaleDateString("en-US", { month: "short" });
  const titleLine = (mo: number, d: number) =>
    lang === "zh" ? (
      <>
        <span className="f-num">{mo}</span>
        <span className="f-date-title__unit">月</span>
        <Odometer value={d} digits={1} className="f-num" />
        <span className="f-date-title__unit">日</span>
      </>
    ) : (
      <>
        <span className="f-date-title__word">{monthAbbr(mo)}</span>
        <Odometer value={d} digits={1} className="f-num" />
      </>
    );
  // The arrows follow the title, so the title holds the room of its widest
  // day: every month that can be named (the two-digit ones in Chinese) with a
  // two-digit day, and every weekday over the eyebrow (Stable.tsx).
  const titleGhosts = (lang === "zh" ? [10, 11, 12] : Array.from({ length: 12 }, (_, i) => i + 1)).map((mo) => titleLine(mo, 28));
  const eyebrowGhosts = weekdayLongNames(lang).map((name) => <span className="f-eyebrow">{`${name} · ${f.week(53)}`}</span>);
  const dateTitle = (
    <h1 className="f-date-title" aria-label={formatDayLabel(viewDate, lang)}>
      <Stable ghosts={titleGhosts}>{titleLine(month, day)}</Stable>
    </h1>
  );

  const arrows = (
    <div className="f-today__arrows">
      <button ref={prevRef} type="button" className="f-btn f-ib f-press" aria-label={m.today.prevDay} onClick={() => onDateChange(addDays(viewDate, -1))}>
        <Icon name="left" size={17} stroke={2} />
      </button>
      {/* Always there, between the arrows (as in a desk calendar app): a
          button that only appeared away from today pushed the header about. */}
      <button
        type="button"
        className="f-btn f-tb f-press f-today__now"
        aria-disabled={isToday || undefined}
        aria-label={isToday ? undefined : m.today.backToToday}
        onClick={() => {
          if (!isToday) onDateChange(today);
        }}
      >
        {f.dayWord.today}
      </button>
      <button ref={nextRef} type="button" className="f-btn f-ib f-press" aria-label={m.today.nextDay} onClick={() => onDateChange(addDays(viewDate, 1))}>
        <Icon name="right" size={17} stroke={2} />
      </button>
    </div>
  );

  const rolloverButton = (
    <button type="button" className="f-btn f-ob f-press" aria-label={m.today.rolloverAria} onClick={rollover} disabled={unfinished.length === 0}>
      <Icon name="rollover" size={16} />
      {wide ? (
        <>
          <span className="f-today__rollLong">{f.today.rollover}</span>
          <span className="f-today__rollShort">{f.today.rolloverShort}</span>
        </>
      ) : (
        f.today.rolloverShort
      )}
      <span className="f-num f-muted">
        <Odometer value={unfinished.length} digits={1} />
      </span>
    </button>
  );
  const addButton = (
    <button type="button" className="f-btn f-inkb f-press" onClick={addTask}>
      <Icon name="plus" size={16} stroke={2.2} />
      {f.today.addTask}
    </button>
  );

  const judgeBlocked = sum.judgement === "blocked";

  return (
    <main className="page-content f-page f-today">
      <header className="f-head f-today__head">
        <div className="f-head__text">
          <Stable ghosts={eyebrowGhosts}>
            <span key={`e${swap}`} className="f-eyebrow f-fadein">
              {eyebrow}
            </span>
          </Stable>
          {dateTitle}
        </div>
        {arrows}
        <span className="f-flex" />
        {wide ? (
          <>
            {rolloverButton}
            {addButton}
          </>
        ) : null}
      </header>

      <div className="f-today__top">
        <section className="f-band" aria-label={f.today.weighted}>
          <div className="f-band__top">
            <span className="f-band__label">{f.today.weighted}</span>
            <span key={sum.judgement} className="f-band__judge f-fadein" style={{ color: judgeBlocked ? "var(--f-accentOnInk)" : "var(--f-onInk)" }}>
              <span className="f-dot" />
              {m.judgement[sum.judgement]}
            </span>
          </div>
          <div className="f-band__mid">
            <div className="f-band__hero f-num" role="img" aria-label={m.progress.heroAria(value)}>
              <Odometer value={value} digits={1} delay={160} />
              <span className="f-band__pct">%</span>
            </div>
            <div className="f-band__stats">
              {[
                { label: f.today.core, v: sum.corePercent, unit: "%", d: 200, n: 1 },
                { label: f.today.output, v: sum.outputCount, unit: "", d: 240, n: 1, tint: sum.outputCount ? hue(OUTPUT, "var(--f-onInk)", true) : undefined },
                {
                  label: f.today.blocked,
                  v: sum.blockedCount,
                  unit: "",
                  d: 280,
                  n: 1,
                  tint: sum.blockedCount ? `color-mix(in srgb, var(--f-accentOnInk) calc(var(--f-chroma) * 100%), var(--f-onInk))` : undefined
                }
              ].map((s) => (
                <div key={s.label} className="f-band__stat">
                  <span>{s.label}</span>
                  <span className="f-num f-band__statv" aria-label={`${s.label} ${s.v}${s.unit}`} style={s.tint ? { color: s.tint } : undefined}>
                    <Odometer value={s.v} digits={s.n} delay={s.d} />
                    <span className="f-band__unit">{s.unit}</span>
                  </span>
                </div>
              ))}
            </div>
          </div>
          <Ruler
            value={value}
            contrib={contrib}
            preview={previewValue}
            liftChunk={liftChunk}
            focusChunk={hovChunk}
            hover={rh}
            onHover={setRh}
            ariaLabel={f.today.rulerAria(value)}
          />
          <span key={capKey} className="f-band__caption f-fadein">
            {caption}
          </span>
        </section>

        {wide ? (
          <section className="f-week" aria-label={f.today.last7}>
            <div className="f-week__head">
              <span className="f-h3">{f.today.last7}</span>
              <span className="f-muted f-small">{f.today.last7Sub}</span>
            </div>
            <div className="f-week__plot">
              <div className="f-week__area">
                <span className="f-week__grid" style={{ top: 0 }} />
                <span className="f-week__grid" style={{ top: "50%" }} />
                <span className="f-week__base" />
                <span className="f-week__max f-num">100</span>
                <div className="f-week__bars">
                  {week.map((w) => (
                    <button
                      key={w.date}
                      type="button"
                      className="f-btn f-week__col"
                      aria-label={`${formatDayLabel(w.date, lang)} ${w.v ?? 0}%`}
                      onClick={() => !w.on && onDateChange(w.date)}
                    >
                      <span className="f-week__bar" style={{ height: `${Math.max(2, w.v ?? 0)}%`, background: w.on ? hue(PROGRESS, "var(--f-ink)") : "var(--f-line2)" }} />
                      <span
                        className="f-week__val f-num"
                        style={{ bottom: `calc(${Math.max(2, w.v ?? 0)}% + 6px)`, color: w.on ? "var(--f-text)" : "var(--f-muted)" }}
                      >
                        {w.v ?? ""}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <div className="f-week__days">
              {week.map((w) => (
                <span key={w.date} style={{ color: w.on ? "var(--f-text)" : "var(--f-muted)", fontWeight: w.on ? 600 : 400 }}>
                  {w.label}
                </span>
              ))}
            </div>
          </section>
        ) : null}
      </div>

      <section className="f-tasks" aria-label={f.today.tasks}>
        {wide ? (
          <div className="f-tasks__head" aria-hidden="true">
            <span />
            <span className="f-tasks__count">
              <span className="f-num f-text">
                <Odometer value={dayTasks.length} digits={1} />
              </span>
              {lang === "zh" ? " 个任务 · 完成 " : dayTasks.length === 1 ? " Task · " : " Tasks · "}
              <span className="f-num f-text">
                <Odometer value={doneCount} digits={1} />
              </span>
              {lang === "zh" ? "" : " Done"}
            </span>
            <span className="f-col-h">{f.row.output}</span>
            <span className="f-col-h">{f.row.blocker}</span>
            <span className="f-col-h">{f.row.nextStep}</span>
            <span>{f.row.progress}</span>
            <span />
          </div>
        ) : (
          <div className="f-tasks__phonehead">
            <div className="f-tasks__title">
              <h2 className="f-h2">{f.today.tasks}</h2>
              <span className="f-num f-muted">
                {dayTasks.length} · {lang === "zh" ? "完成" : "Done"} {doneCount}
              </span>
            </div>
            <div className="f-tasks__actions">
              {rolloverButton}
              {addButton}
            </div>
          </div>
        )}
        <div key={viewDate} className="f-tasks__body" style={{ animation: swap ? `f-swap${swap % 2 ? "A" : "B"} 380ms cubic-bezier(.22,1,.36,1) both` : undefined, ["--sx" as string]: `${dir * 22}px` }}>
          <TaskList tasks={dayTasks} ctx={ctx} controller={controller} hoverId={hoverId} autoFocusId={autoFocusId} leaveDir={leaveDir} />
        </div>
      </section>

      {wide ? (
        <div className="f-keys" aria-label="keyboard">
          <span>{f.today.keysLead}</span>
          <span>
            <kbd>0</kbd> – <kbd>4</kbd> {f.today.keysProgress}
          </span>
          <span>
            <kbd>{f.today.space}</kbd> {f.today.keysDone}
          </span>
          <span>
            <kbd>{f.today.enter}</kbd> {f.today.keysExpand}
          </span>
          <span>
            <kbd>⌘</kbd> <kbd>→</kbd> {f.today.keysMove}
          </span>
          <span>
            <kbd>↑</kbd> <kbd>↓</kbd> {f.today.keysRows}
          </span>
        </div>
      ) : null}
    </main>
  );
}
