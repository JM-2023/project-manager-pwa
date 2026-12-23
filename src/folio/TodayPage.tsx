import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, type ReactNode } from "react";
import { bucketTasksByDay, isCalendarTask, taskRecordDate } from "../lib/calendarStats";
import { addDays, formatDayLabel, weekdayLong, weekdayLongNames, weekdayShort } from "../lib/dates";
import { getTaskImportance, getTaskProgress, importancePriority, importanceWeight, summarizeProgress, type TaskImportance, type TaskProgress } from "../lib/progress";
import { settleRegion } from "../lib/pageTransition";
import { useI18n } from "../lib/i18n";
import { useToday } from "../lib/useToday";
import type { Task } from "../lib/types";
import type { TaskPageProps } from "../pages/pageProps";
import { useFolio } from "./context";
import { Brief } from "./Brief";
import { Menu, Seg, useRoomy, useSmall } from "./controls";
import { Icon } from "./Icon";
import { flyCard } from "./motion";
import { Odometer } from "./Odometer";
import { Stable } from "./Stable";
import { envelope, hue, IMPORTANCE, OUTPUT, PROGRESS, type Hue } from "./hue";
import { ImpBars, Mark, markHue } from "./progressParts";
import { Ruler, TickStrip, ownerOf, type Contribution } from "./Ruler";
import { useFolioStrings } from "./strings";
import { TaskList, useRowController } from "./TaskList";
import { copyInput, progressChanges, shiftedDay } from "./taskOps";
import { useProjectLookup, type RowContext } from "./TaskRow";
import { taskVerdict, Verdict } from "./Verdict";

export function isoWeek(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  const n = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - n);
  const y0 = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return Math.ceil(((t.getTime() - y0.getTime()) / 86400000 + 1) / 7);
}

const pts = (x: number) => String(Math.round(x * 10) / 10);

/* ---------- grouping: by importance or by project ---------- */

type GroupBy = "imp" | "project";
const GROUP_KEY = "folio.today.groupBy";

function readGroupBy(): GroupBy {
  try {
    return localStorage.getItem(GROUP_KEY) === "project" ? "project" : "imp";
  } catch {
    return "imp";
  }
}

const MULT: Record<TaskImportance, string> = { 1: "×3", 2: "×2", 3: "×1", 4: "×½" };

interface DayGroup {
  key: string;
  label: string;
  sub: string;
  mark: ReactNode;
  tint: Hue;
  share: number;
  tasks: Task[];
}

const GROUP_LEAVE_MS = 400;

/**
 * The day's groups, each a heading over its own list. A group that empties
 * (its last row moved, deleted, or regrouped) folds away with that row
 * instead of vanishing under it; a group that appears unfolds. Keyed by the
 * day and the grouping, so a swap starts it afresh.
 */
function TaskGroups({ groups, order, children }: { groups: DayGroup[]; order: string[]; children: (group: DayGroup) => ReactNode }) {
  const last = useRef(new Map<string, DayGroup>());
  const goneAt = useRef(new Map<string, number>());
  const seen = useRef(new Set(groups.map((group) => group.key)));
  const [, tick] = useReducer((x: number) => x + 1, 0);
  const live = new Map(groups.map((group) => [group.key, group]));
  const now = performance.now();
  for (const key of last.current.keys()) {
    if (live.has(key)) goneAt.current.delete(key);
    else if (!goneAt.current.has(key)) goneAt.current.set(key, now);
  }
  for (const group of groups) last.current.set(group.key, group);

  useEffect(() => {
    if (goneAt.current.size === 0) return;
    const timer = window.setTimeout(() => {
      const cutoff = performance.now() - GROUP_LEAVE_MS + 20;
      let changed = false;
      for (const [key, at] of goneAt.current) {
        if (at > cutoff) continue;
        goneAt.current.delete(key);
        last.current.delete(key);
        seen.current.delete(key);
        changed = true;
      }
      if (changed) tick();
    }, GROUP_LEAVE_MS);
    return () => window.clearTimeout(timer);
  });

  const [opening, setOpening] = useState<Set<string>>(() => new Set());
  useLayoutEffect(() => {
    const fresh = groups.filter((group) => !seen.current.has(group.key)).map((group) => group.key);
    groups.forEach((group) => seen.current.add(group.key));
    if (fresh.length === 0) return;
    setOpening((current) => new Set([...current, ...fresh]));
    let done = false;
    const release = () => {
      if (done) return;
      done = true;
      setOpening((current) => {
        const next = new Set(current);
        fresh.forEach((key) => next.delete(key));
        return next;
      });
    };
    requestAnimationFrame(() => requestAnimationFrame(release));
    window.setTimeout(release, 120);
  }, [groups]);

  const keys = order.filter((key) => last.current.has(key)).concat([...last.current.keys()].filter((key) => !order.includes(key)));
  return (
    <>
      {keys.map((key) => {
        const gone = !live.has(key);
        const group = live.get(key) ?? { ...last.current.get(key)!, tasks: [] };
        const shut = gone || opening.has(key);
        return (
          <div
            key={key}
            className="f-slot"
            style={{
              gridTemplateRows: shut ? "0fr" : "1fr",
              opacity: shut ? 0 : 1,
              pointerEvents: gone ? "none" : undefined
            }}
          >
            <div className="f-slot__in" style={{ overflow: shut ? "hidden" : "visible" }}>
              {children(group)}
            </div>
          </div>
        );
      })}
    </>
  );
}

export function FolioToday(props: TaskPageProps & { selectedDate: string | null; onDateChange: (date: string) => void }) {
  const { f, lang } = useFolioStrings();
  const { m } = useI18n();
  const { wide, marks, offerUndo, purgeTask } = useFolio();
  const roomy = useRoomy();
  const small = useSmall();
  const byRef = useRef<HTMLButtonElement | null>(null);
  const [byOpen, setByOpen] = useState(false);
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
  const lookup = useProjectLookup(projects, marks);
  const [groupBy, setGroupBy] = useState<GroupBy>(readGroupBy);
  function pickGroupBy(next: GroupBy) {
    if (next === groupBy) return;
    setGroupBy(next);
    try {
      if (next === "imp") localStorage.removeItem(GROUP_KEY);
      else localStorage.setItem(GROUP_KEY, next);
    } catch {
      /* private mode */
    }
  }
  const leaveDir = useRef(new Map<string, number>()).current;
  const prevRef = useRef<HTMLButtonElement | null>(null);
  const nextRef = useRef<HTMLButtonElement | null>(null);
  const [autoFocusId, setAutoFocusId] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ id: string; v: TaskProgress } | null>(null);
  const [rh, setRh] = useState<number | null>(null);
  // The row under the mouse, whose stretch of the ruler lifts.
  const [pointed, setPointed] = useState<string | null>(null);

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
    () => ({
      projects,
      marks,
      small,
      showDate: false,
      hideImp: groupBy === "imp",
      hideProject: groupBy === "project",
      onPointRow: setPointed,
      onUpdate: onUpdateTask,
      onDelete: deleteTask,
      onMove: moveTask,
      onCopy: copyTask,
      onPreview
    }),
    [projects, marks, small, groupBy, onUpdateTask, deleteTask, moveTask, copyTask, onPreview, setPointed]
  );

  /* ---------- the groups ---------- */

  const projectIds = useMemo(() => new Set(projects.map((project) => project.id)), [projects]);
  const keyOf = (task: Task) =>
    groupBy === "imp" ? `i${getTaskImportance(task)}` : `p${task.project_id && projectIds.has(task.project_id) ? task.project_id : ""}`;
  // The open row stays in the group it opened in until it shuts, so a new
  // importance or project doesn't pull it out from under the pointer; it
  // moves to its new group as it folds shut.
  const frozen = useRef<{ id: string; key: string; by: GroupBy } | null>(null);
  const openId = controller.expandedId;
  if (!openId) frozen.current = null;
  else if (!frozen.current || frozen.current.id !== openId || frozen.current.by !== groupBy) {
    const open = dayTasks.find((task) => task.id === openId);
    frozen.current = open ? { id: openId, key: keyOf(open), by: groupBy } : null;
  }
  const groupKey = (task: Task) => (frozen.current && frozen.current.id === task.id ? frozen.current.key : keyOf(task));
  const groupOrder = groupBy === "imp" ? ["i1", "i2", "i3", "i4"] : [...projects.map((project) => `p${project.id}`), "p"];
  const byKey = new Map<string, Task[]>();
  for (const task of dayTasks) {
    const key = groupKey(task);
    const list = byKey.get(key);
    if (list) list.push(task);
    else byKey.set(key, [task]);
  }
  const totalWeight = sum.totalWeight || 1;
  const groups: DayGroup[] = groupOrder
    .filter((key) => byKey.has(key))
    .map((key) => {
      const list = byKey.get(key)!;
      const weight = list.reduce((acc, task) => acc + importanceWeight(getTaskImportance(task)), 0);
      const share = Math.round((weight / totalWeight) * 100);
      if (groupBy === "imp") {
        const imp = Number(key.slice(1)) as TaskImportance;
        return { key, label: f.imp[imp], sub: `${MULT[imp]} · ${f.today.groupSub(list.length)}`, mark: <ImpBars imp={imp} />, tint: IMPORTANCE[imp], share, tasks: list };
      }
      const project = lookup(key.slice(1) || null);
      return { key, label: project.name, sub: f.today.groupSub(list.length), mark: <Mark kind={project.mark} />, tint: markHue(project.mark) ?? "slate", share, tasks: list };
    });
  const ordered = groups.flatMap((group) => group.tasks);
  controller.orderRef.current = ordered.map((task) => task.id);

  // Another grouping is a swap in place: the groups land the way a page does.
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const settledBy = useRef(groupBy);
  useLayoutEffect(() => {
    if (settledBy.current === groupBy) return;
    settledBy.current = groupBy;
    settleRegion(bodyRef.current);
  }, [groupBy]);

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

  // The ruler's chunks run in the order the rows are shown.
  const live = ordered;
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
  const pointChunk = pointed ? contrib.findIndex((c) => c.id === pointed) : -1;
  const liftChunk = hovChunk >= 0 ? hovChunk : rh != null ? -1 : pointChunk >= 0 ? pointChunk : selChunk;
  const dayWord = f.today.dayHere(isToday);
  const titleOf = (task: Task) => task.title || f.untitled;

  let caption: string;
  let capKey: string;
  // The ruler is answering a question right now (hovered, or a cell is).
  const asked = hovChunk >= 0 || (rh != null && rh > value) || previewValue != null;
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
    <button type="button" className="f-btn f-ob f-press f-today__roll" aria-label={m.today.rolloverAria} onClick={rollover} disabled={unfinished.length === 0}>
      <Icon name="rollover" size={16} />
      {wide ? (
        <>
          <span className="f-today__rollLong">{f.today.rollover}</span>
          <span className="f-today__rollShort">{f.today.rolloverShort}</span>
        </>
      ) : (
        <span className="f-today__rollWord">{f.today.rolloverShort}</span>
      )}
      <span className="f-num f-muted">
        <Odometer value={unfinished.length} digits={1} />
      </span>
    </button>
  );
  const addButton = (
    <button type="button" className="f-btn f-inkb f-press f-today__add" aria-label={f.today.addTask} onClick={addTask}>
      <Icon name="plus" size={16} stroke={2.2} />
      {wide ? (
        f.today.addTask
      ) : (
        <>
          <span>{f.today.addTask}</span>
          <span className="f-today__addShort">{f.today.addShort}</span>
        </>
      )}
    </button>
  );

  const stats = [
    { label: f.today.core, value: sum.corePercent, unit: "%", delay: 200, color: undefined },
    { label: f.today.output, value: sum.outputCount, unit: "", delay: 240, color: sum.outputCount ? hue(OUTPUT, "var(--f-onInk)", true) : undefined },
    {
      label: f.today.blocked,
      value: sum.blockedCount,
      unit: "",
      delay: 280,
      color: sum.blockedCount ? `color-mix(in srgb, var(--f-accentOnInk) calc(var(--f-chroma) * 100%), var(--f-onInk))` : undefined
    }
  ];
  // A day still to come has nothing to sum up yet.
  const verdict = viewDate > today ? null : taskVerdict(dayTasks, f, f.untitled);
  const ruler = (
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
  );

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

      {roomy ? (
        <section className="f-band" aria-label={f.today.weighted}>
          <div className="f-band__top">
            <span className="f-band__label">{f.today.weighted}</span>
          </div>
          <div className="f-band__mid">
            <div className="f-band__hero f-num" role="img" aria-label={m.progress.heroAria(value)}>
              <Odometer value={value} digits={1} delay={160} />
              <span className="f-band__pct">%</span>
            </div>
            <div className="f-band__stats">
              <Verdict text={verdict} />
              {stats.map((s) => (
                <div key={s.label} className="f-band__stat">
                  <span>{s.label}</span>
                  <span className="f-num f-band__statv" aria-label={`${s.label} ${s.value}${s.unit}`} style={s.color ? { color: s.color } : undefined}>
                    <Odometer value={s.value} digits={1} delay={s.delay} />
                    <span className="f-band__unit">{s.unit}</span>
                  </span>
                </div>
              ))}
            </div>
            {wide ? (
              <div className="f-band__week" role="group" aria-label={f.today.last7}>
                <span className="f-band__weekLabel">{f.today.last7}</span>
                <div className="f-band__days">
                  {week.map((w) => {
                    const lit = Math.round((w.v ?? 0) / 10);
                    return (
                      <button
                        key={w.date}
                        type="button"
                        className="f-btn f-band__day"
                        aria-label={`${formatDayLabel(w.date, lang)} ${w.v ?? 0}%`}
                        aria-current={w.on ? "date" : undefined}
                        onClick={() => !w.on && onDateChange(w.date)}
                      >
                        <span className="f-band__dayv f-num" style={{ color: w.on ? "var(--f-onInk)" : undefined }}>
                          {w.v ?? ""}
                        </span>
                        <span className="f-band__ticks" aria-hidden="true">
                          {Array.from({ length: 10 }, (_, j) => (
                            <span
                              key={j}
                              style={{
                                background: j < lit ? (w.on ? hue(PROGRESS, "var(--f-onInk)", true) : "var(--f-cellFill)") : envelope(PROGRESS, "var(--f-tickOff)", true),
                                transitionDelay: w.on ? `${j * 18}ms` : "0ms"
                              }}
                            />
                          ))}
                        </span>
                        <span className="f-band__dayl" style={w.on ? { color: "var(--f-onInk)", fontWeight: 600 } : undefined}>
                          {w.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </div>
          {ruler}
          <span key={capKey} className="f-band__caption f-fadein">
            {caption}
          </span>
        </section>
      ) : (
        <Brief
          name="today"
          value={value}
          label={f.today.weighted}
          valueLabel={m.progress.heroAria(value)}
          verdict={verdict}
          note={asked ? { key: capKey, text: caption } : null}
          stats={stats}
          ruler={ruler}
        >
          <p className="f-brief__foot">{f.today.caption}</p>
        </Brief>
      )}

      <section className="f-tasks" aria-label={f.today.tasks}>
        {wide ? (
          <div className="f-tasks__bar">
            <div className="f-tasks__title">
              <h2 className="f-h2">{f.today.tasks}</h2>
              <span className="f-tasks__count">
                <span className="f-num f-text">
                  <Odometer value={dayTasks.length} digits={1} />
                </span>
                {lang === "zh" ? " 项 · 完成 " : " Total · "}
                <span className="f-num f-text">
                  <Odometer value={doneCount} digits={1} />
                </span>
                {lang === "zh" ? "" : " Done"}
              </span>
            </div>
            {dayTasks.length ? (
              <Seg
                ariaLabel={f.today.groupBy}
                value={groupBy}
                onChange={pickGroupBy}
                itemWidth={84}
                options={[
                  { id: "imp", label: f.today.byImportance },
                  { id: "project", label: f.today.byProject }
                ]}
              />
            ) : null}
          </div>
        ) : (
          // A phone: one line. What the list is (tap it for how it is grouped), and the two things to do with it.
          <div className="f-tasks__bar">
            <button
              ref={byRef}
              type="button"
              className="f-btn f-tasks__by f-press"
              aria-haspopup="menu"
              aria-expanded={byOpen}
              aria-label={`${f.today.tasks} ${doneCount}/${dayTasks.length} · ${f.today.groupBy}`}
              onClick={() => setByOpen((v) => !v)}
            >
              <span className="f-h2">{f.today.tasks}</span>
              <span className="f-num f-muted">
                <Odometer value={doneCount} digits={1} />/<Odometer value={dayTasks.length} digits={1} />
              </span>
              <Icon name="down" size={14} stroke={2.2} className="f-tasks__chev f-muted" />
            </button>
            <span className="f-flex" />
            {rolloverButton}
            {addButton}
            {byOpen ? (
              <Menu
                anchor={byRef.current}
                label={f.today.groupBy}
                align="start"
                width={176}
                items={(["imp", "project"] as GroupBy[]).map((id) => ({
                  label: id === "imp" ? f.today.byImportance : f.today.byProject,
                  checked: id === groupBy,
                  onSelect: () => id !== groupBy && pickGroupBy(id)
                }))}
                onClose={() => setByOpen(false)}
              />
            ) : null}
          </div>
        )}
        <div
          key={viewDate}
          ref={bodyRef}
          className="f-tasks__body"
          style={{ animation: swap ? `f-swap${swap % 2 ? "A" : "B"} 380ms cubic-bezier(.22,1,.36,1) both` : undefined, ["--sx" as string]: `${dir * 22}px` }}
        >
          <TaskGroups key={groupBy} groups={groups} order={groupOrder}>
            {(group) => (
              <section className="f-tgroup" aria-label={group.label}>
                <div className="f-tgroup__head">
                  <span className="f-tgroup__mark">{group.mark}</span>
                  <span className="f-tgroup__name f-ellipsis">{group.label}</span>
                  <span className="f-tgroup__sub">{group.sub}</span>
                  <span className="f-flex" />
                  <TickStrip pct={group.share} n={20} tall={12} tint={group.tint} />
                  <span className="f-tgroup__share f-num">{f.today.groupShare(group.share)}</span>
                </div>
                <TaskList tasks={group.tasks} ctx={ctx} controller={controller} hoverId={hoverId} autoFocusId={autoFocusId} leaveDir={leaveDir} />
              </section>
            )}
          </TaskGroups>
        </div>
      </section>
    </main>
  );
}
