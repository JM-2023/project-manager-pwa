import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type RefObject } from "react";
import { createPortal } from "react-dom";
import { formatDayLabel, todayDate, toDateInput, weekdayShort, addDays } from "../lib/dates";
import {
  getTaskImportance,
  getTaskProgress,
  importancePriority,
  importanceWeight,
  isWorklogTask,
  summarizeProgress,
  worklogBlocker,
  worklogOutput,
  type TaskImportance
} from "../lib/progress";
import { NO_PROJECT_FILTER, newestFirst } from "../state/appStore";
import type { Project, Task } from "../lib/types";
import type { TaskPageProps } from "../pages/pageProps";
import { Brief } from "./Brief";
import { useFolio } from "./context";
import { Fold, Menu, UnderlineRadio, useRoomy, useSmall, type MenuItem } from "./controls";
import { Icon } from "./Icon";
import { landIn } from "./motion";
import { Odometer } from "./Odometer";
import { hue, IMPORTANCE, OUTPUT, PROGRESS } from "./hue";
import { Mark, markHue, type MarkKind } from "./progressParts";
import { Ruler, TickStrip, ownerOf, type Contribution } from "./Ruler";
import { useFolioStrings } from "./strings";
import { boxOf, useSelectionGlide } from "./useSelectionGlide";
import { GroupedTaskList, useRowController, type TaskGroup } from "./TaskList";
import { copyInput, shiftedDay } from "./taskOps";
import { AutoText, type RowContext } from "./TaskRow";
import { useStepBack } from "./useStepBack";
import { taskVerdict, Verdict, type VerdictText } from "./Verdict";

interface Sum {
  n: number;
  w: number;
  done: number;
  out: number;
  blk: number;
  last: string | null;
  mix: [number, number, number, number];
}

function sumOf(list: Task[]): Sum {
  const mix: [number, number, number, number] = [0, 0, 0, 0];
  let done = 0;
  let out = 0;
  let blk = 0;
  let last: string | null = null;
  const today = todayDate();
  for (const task of list) {
    if (getTaskProgress(task) === 100) done += 1;
    if (worklogOutput(task)) out += 1;
    if (worklogBlocker(task)) blk += 1;
    mix[getTaskImportance(task) - 1] += 1;
    const day = toDateInput(task.start_date);
    if (day && day <= today && (!last || day > last)) last = day;
  }
  return { n: list.length, w: list.length ? summarizeProgress(list).weightedPercent : 0, done, out, blk, last, mix };
}

const MIX_COLORS = (["var(--f-ink)", "var(--f-mark2)", "var(--f-line2)", "var(--f-sunkenMark, var(--f-line))"] as const).map((base, i) =>
  hue(IMPORTANCE[(i + 1) as TaskImportance], base)
);
/** 完成 and 有产出 take their hues in the colourful palette. */
const STAT_TINTS: Array<string | undefined> = [undefined, hue(PROGRESS, "var(--f-text)"), hue(OUTPUT, "var(--f-text)"), undefined];

export function FolioProjects(props: TaskPageProps & { projectTaskCounts: ReadonlyMap<string, number> }) {
  const { f, lang } = useFolioStrings();
  const { wide, topSlot, marks, offerUndo, purgeTask } = useFolio();
  // Without room for the list beside a project, they are two pages: the list, and one step in, the project.
  const roomy = useRoomy();
  const small = useSmall();
  const {
    projects,
    archivedProjects,
    tasks,
    filters,
    onFiltersChange,
    onCreateTask,
    onUpdateTask,
    onDeleteTask,
    onMoveTasks,
    onCreateProject,
    onArchiveProject,
    onUnarchiveProject,
    onDeleteProject,
    onRenameProject,
    projectTaskCounts
  } = props;

  const rawSel = filters.projectId;
  const selProject = projects.find((p) => p.id === rawSel) ?? null;
  const sel = selProject ? selProject.id : rawSel === NO_PROJECT_FILTER ? NO_PROJECT_FILTER : "";
  const single = sel !== "";

  const worklog = useMemo(() => tasks.filter(isWorklogTask), [tasks]);
  const byProject = useMemo(() => {
    const map = new Map<string, Task[]>();
    for (const task of worklog) {
      const key = task.project_id ?? NO_PROJECT_FILTER;
      const list = map.get(key);
      if (list) list.push(task);
      else map.set(key, [task]);
    }
    return map;
  }, [worklog]);
  const liveIds = useMemo(() => new Set(projects.map((p) => p.id)), [projects]);
  // "All" is every task in an active project or in none (archived projects' tasks are archived with them).
  const openTasks = useMemo(() => worklog.filter((task) => !task.project_id || liveIds.has(task.project_id)), [worklog, liveIds]);
  const selTasks = useMemo(
    () => newestFirst(single ? byProject.get(sel) ?? [] : openTasks),
    [single, sel, byProject, openTasks]
  );
  const sum = useMemo(() => sumOf(selTasks), [selTasks]);

  const select = useCallback((id: string) => onFiltersChange({ projectId: id }), [onFiltersChange]);

  // Another project's detail lands in the way a page does. One step in, the
  // project comes from the right and the list back from the left, each at
  // its own scroll: a project at its top, the list where it was left.
  const pageRef = useRef<HTMLElement | null>(null);
  const detailRef = useRef<HTMLElement | null>(null);
  const shown = useRef({ sel, roomy });
  const listY = useRef(0);
  useLayoutEffect(() => {
    const was = shown.current;
    shown.current = { sel, roomy };
    if (was.sel === sel || was.roomy !== roomy) return;
    if (roomy) {
      detailRef.current?.querySelectorAll(":scope > *").forEach((el, i) => landIn(el, Math.min(i, 4)));
      return;
    }
    window.scrollTo({ top: sel ? 0 : listY.current, behavior: "instant" });
    const from = !was.sel ? "translateX(24px)" : sel ? undefined : "translateX(-24px)";
    pageRef.current?.querySelectorAll(":scope > *").forEach((el, i) => landIn(el, from ? 0 : Math.min(i, 4), from));
  }, [sel, roomy]);
  const enter = useCallback(
    (id: string) => {
      listY.current = window.scrollY;
      select(id);
    },
    [select]
  );
  const back = useStepBack(!roomy, sel, select);

  /* ---------- the list: rows and the sliding selection slab ---------- */

  const listRows: Array<{ id: string; name: string; mark: MarkKind; s: Sum }> = useMemo(
    () => [
      { id: "", name: f.projects.all, mark: "all", s: sumOf(openTasks) },
      ...projects.map((p) => ({ id: p.id, name: p.name, mark: marks.get(p.id) ?? ("ink" as MarkKind), s: sumOf(byProject.get(p.id) ?? []) })),
      { id: NO_PROJECT_FILTER, name: f.noProject, mark: "none" as MarkKind, s: sumOf(byProject.get(NO_PROJECT_FILTER) ?? []) }
    ],
    [f, openTasks, projects, marks, byProject]
  );
  const rowH = roomy ? 76 : wide ? 64 : 68;
  // The highlight travels to the picked row the way the nav's pill does.
  const listRef = useRef<HTMLElement | null>(null);
  const glide = useSelectionGlide(sel || "all", () => boxOf(listRef.current?.querySelector<HTMLElement>('[aria-current="page"]')));

  /* ---------- new project ---------- */

  const [newName, setNewName] = useState("");
  const newRef = useRef<HTMLInputElement | null>(null);
  function createProject() {
    const clean = newName.trim();
    if (!clean) return;
    const id = onCreateProject(clean);
    setNewName("");
    select(id);
  }

  /* ---------- archived ---------- */

  const [archOpen, setArchOpen] = useState(false);

  /* ---------- the project's actions ---------- */

  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const moreRef = useRef<HTMLButtonElement | null>(null);
  const nameRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
  const [nameDraft, setNameDraft] = useState(selProject?.name ?? "");
  useEffect(() => setNameDraft(selProject?.name ?? ""), [selProject?.id, selProject?.name]);
  function commitName() {
    if (!selProject) return;
    const clean = nameDraft.trim();
    if (clean && clean !== selProject.name) onRenameProject(selProject, clean);
    else setNameDraft(selProject.name);
  }

  const purgeCount = selProject ? projectTaskCounts.get(selProject.id) ?? 0 : 0;
  const menuItems: MenuItem[] = selProject
    ? [
        {
          label: f.projects.rename,
          icon: "pen",
          onSelect: () => {
            window.setTimeout(() => {
              nameRef.current?.focus();
              nameRef.current?.select();
            }, 0);
          }
        },
        {
          label: f.projects.archive,
          icon: "archive",
          hint: f.projects.archiveHint,
          onSelect: () => {
            onArchiveProject(selProject);
            select("");
            setArchOpen(true);
          }
        },
        {
          label: confirmDelete ? f.projects.confirmDelete : f.projects.delete,
          icon: "trash",
          hint: confirmDelete ? f.projects.deleteHint(purgeCount) : undefined,
          danger: true,
          strong: confirmDelete,
          separatorBefore: true,
          keepOpen: !confirmDelete,
          onSelect: () => {
            if (!confirmDelete) {
              setConfirmDelete(true);
              return;
            }
            setConfirmDelete(false);
            onDeleteProject(selProject);
            select("");
          }
        }
      ]
    : [];

  /* ---------- the task rows ---------- */

  const controller = useRowController(useMemo(() => selTasks.map((task) => task.id), [selTasks]));
  const moveTask = useCallback((task: Task, offset: number) => onMoveTasks([task], shiftedDay(task, offset)), [onMoveTasks]);
  const copyTask = useCallback(
    (task: Task, offset: number) => {
      const date = shiftedDay(task, offset);
      const id = onCreateTask(copyInput(task, date));
      offerUndo(f.row.copied(formatDayLabel(date, lang)), () => purgeTask({ ...task, id } as Task));
    },
    [onCreateTask, offerUndo, purgeTask, f, lang]
  );
  // The row under the mouse, and the point of the ruler under it.
  const [pointed, setPointed] = useState<string | null>(null);
  const [rh, setRh] = useState<number | null>(null);
  const ctx: RowContext = useMemo(
    () => ({
      projects,
      marks,
      small,
      showDate: false,
      // Inside one project its name on every row says nothing.
      hideProject: single,
      onPointRow: setPointed,
      onUpdate: onUpdateTask,
      onDelete: onDeleteTask,
      onMove: moveTask,
      onCopy: copyTask
    }),
    [projects, marks, small, single, onUpdateTask, onDeleteTask, moveTask, copyTask]
  );

  const today = todayDate();
  const groups: TaskGroup[] = useMemo(() => {
    const out: TaskGroup[] = [];
    for (const task of selTasks) {
      const day = toDateInput(task.start_date) || today;
      let group = out[out.length - 1];
      if (!group || group.key !== day) {
        const near = day === today || day === addDays(today, -1) || day === addDays(today, 1);
        group = {
          key: day,
          label: near ? f.dayWord[day === today ? "today" : day < today ? "yesterday" : "tomorrow"] : formatDayLabel(day, lang),
          sub: `${near ? `${formatDayLabel(day, lang)} ` : ""}${weekdayShort(day, lang)}`,
          tasks: []
        };
        out.push(group);
      }
      group.tasks.push(task);
    }
    return out;
  }, [selTasks, today, f, lang]);

  /* ---------- new task in this project ---------- */

  const [taskTitle, setTaskTitle] = useState("");
  const [taskImp, setTaskImp] = useState<TaskImportance>(2);
  const [flash, setFlash] = useState(() => new Map<string, number>());
  function createTask() {
    const title = taskTitle.trim();
    if (!title || !single) return;
    const id = onCreateTask({
      title,
      project_id: selProject ? selProject.id : null,
      status: "todo",
      priority: importancePriority(taskImp),
      start_date: today,
      extra_json: JSON.stringify({ importance: taskImp, progress_percent: 0 })
    });
    setTaskTitle("");
    setFlash((current) => new Map(current).set(id, (current.get(id) ?? 0) + 1));
  }

  const detailName = selProject ? selProject.name : sel === NO_PROJECT_FILTER ? f.noProject : f.projects.all;
  const detailMark: MarkKind = selProject ? marks.get(selProject.id) ?? "ink" : sel === NO_PROJECT_FILTER ? "none" : "all";
  const detailHue = markHue(detailMark);
  const meta = single
    ? sum.last
      ? f.projects.lastMove(sum.last === today ? f.dayWord.today : formatDayLabel(sum.last, lang))
      : ""
    : f.projects.overviewMeta(projects.length, openTasks.length);
  const eyebrow = f.projects.eyebrow(projects.length, archivedProjects.length);

  // Each task owns a stretch of the filled points, in the order the rows
  // are shown, in its project's hue; the row under the mouse lifts its own.
  const contrib: Contribution[] = [];
  {
    const tw = selTasks.reduce((acc, task) => acc + importanceWeight(getTaskImportance(task)), 0);
    let at = 0;
    for (const task of selTasks) {
      const c = tw ? (importanceWeight(getTaskImportance(task)) * getTaskProgress(task)) / tw : 0;
      if (c <= 0) continue;
      const mark = task.project_id ? marks.get(task.project_id) : undefined;
      contrib.push({ id: task.id, a: at, b: at + c, hue: mark ? markHue(mark) : null });
      at += c;
    }
  }
  const hovChunk = rh != null && rh >= 1 && rh <= sum.w && contrib.length ? ownerOf(contrib, rh) : -1;
  const pointChunk = pointed ? contrib.findIndex((c) => c.id === pointed) : -1;
  const openChunk = controller.expandedId ? contrib.findIndex((c) => c.id === controller.expandedId) : -1;
  const liftChunk = hovChunk >= 0 ? hovChunk : rh != null ? -1 : pointChunk >= 0 ? pointChunk : openChunk;
  const rulerHover = hovChunk >= 0 ? contrib[hovChunk].id : null;
  const mixTotal = sum.mix.reduce((a, b) => a + b, 0);

  // The overview in words: whose project is stuck, else which one moved last.
  const overviewVerdict = (): VerdictText | null => {
    const v = f.verdict;
    const stuck = projects.filter((p) => (byProject.get(p.id) ?? []).some((task) => getTaskProgress(task) < 100 && worklogBlocker(task)));
    if (stuck.length) return { before: v.open, name: stuck[0].name, after: v.stuckProjects(stuck.length) };
    const lastOf = (p: Project) => sumOf(byProject.get(p.id) ?? []).last ?? "";
    const latest = projects.filter(lastOf).sort((a, b) => lastOf(b).localeCompare(lastOf(a)))[0];
    return latest ? { before: v.moving, name: latest.name, after: v.close } : null;
  };

  const nameKeys = (event: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.nativeEvent.isComposing) {
      event.preventDefault();
      event.currentTarget.blur();
    } else if (event.key === "Escape") {
      setNameDraft(selProject?.name ?? "");
      window.setTimeout(() => nameRef.current?.blur(), 0);
    }
  };

  /* ---------- the parts, laid out below for the room there is ---------- */

  const verdict = single ? taskVerdict(selTasks, f, f.untitled) : overviewVerdict();
  const stats = [sum.n, sum.done, sum.out, sum.blk].map((value, i) => ({
    label: f.projects.stats[i],
    value,
    color: i === 3 && value > 0 ? "var(--f-accent)" : value > 0 ? STAT_TINTS[i] : undefined
  }));
  const hueStyle = detailHue ? ({ "--f-ph": `var(--f-h-${detailHue})`, "--f-phi": `var(--f-hi-${detailHue})` } as CSSProperties) : undefined;

  const eyebrowLine = (
    <span className="f-eyebrow">
      <span className="f-num f-eyebrow__num">
        <Odometer value={projects.length} digits={1} />
      </span>
      {eyebrow[1]}
      <span className="f-num f-eyebrow__num">
        <Odometer value={archivedProjects.length} digits={1} />
      </span>
      {eyebrow[3]}
    </span>
  );
  const list = (
    <nav
      ref={listRef}
      className="f-plist f-glideHost"
      aria-label={f.projects.listAria}
      style={{ "--f-ph": `var(--f-h-${markHue(detailMark) ?? "blue"})` } as CSSProperties}
    >
      <span ref={glide} className="f-glide" aria-hidden="true" />
      {(roomy ? listRows : listRows.slice(1)).map((row) => {
        const on = row.id === sel;
        return (
          <button
            key={row.id || "all"}
            type="button"
            className="f-btn f-prow f-press2"
            aria-current={on ? "page" : undefined}
            style={{ height: rowH }}
            onClick={() => (roomy ? select(row.id) : enter(row.id))}
          >
            <Mark kind={row.mark} size={10} />
            <span className="f-prow__text">
              <span className="f-prow__line">
                <span className="f-prow__name" style={{ fontWeight: on ? 700 : 600 }}>
                  {row.name}
                </span>
                <span className="f-prow__meta">
                  <span>{f.projects.tasksN(row.s.n)}</span>
                  {row.s.blk ? (
                    <span className="f-accent">
                      <span className="f-dot f-dot--sm" />
                      {f.projects.blockedN(row.s.blk)}
                    </span>
                  ) : null}
                </span>
              </span>
              <TickStrip pct={row.s.w} n={wide ? 40 : 30} tall={12} tint={markHue(row.mark) ?? PROGRESS} />
            </span>
            <span className="f-num f-prow__pct">
              <Odometer value={row.s.w} digits={1} />
              <span className="f-unit">%</span>
            </span>
          </button>
        );
      })}
      <label className="f-plist__new">
        <Icon name="plus" size={16} className="f-muted" />
        <input
          ref={newRef}
          className="f-in"
          value={newName}
          placeholder={f.projects.namePh}
          aria-label={f.projects.namePh}
          onChange={(event) => setNewName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing) {
              event.preventDefault();
              createProject();
            } else if (event.key === "Escape") {
              setNewName("");
              event.currentTarget.blur();
            }
          }}
        />
        <button
          type="button"
          className="f-btn f-minib f-press"
          onClick={createProject}
          disabled={!newName.trim()}
          style={{ opacity: newName.trim() ? 1 : 0, transform: `scale(${newName.trim() ? 1 : 0.9})` }}
        >
          {f.projects.create}
        </button>
      </label>
    </nav>
  );
  const archive = archivedProjects.length ? (
    <div className="f-arch">
      <button type="button" className="f-btn f-arch__toggle f-press2" aria-expanded={archOpen} onClick={() => setArchOpen((v) => !v)}>
        <span className="f-flex f-left">{f.projects.archived}</span>
        <span className="f-num">
          <Odometer value={archivedProjects.length} digits={1} />
        </span>
        <span className="f-arch__chev" style={{ transform: `rotate(${archOpen ? 180 : 0}deg)` }}>
          <Icon name="down" size={15} />
        </span>
      </button>
      <Fold open={archOpen}>
        {archivedProjects.map((p: Project) => (
          <div key={p.id} className="f-arch__row">
            <Mark kind={marks.get(p.id) ?? "ink"} size={10} />
            <span className="f-arch__text">
              <span>{p.name}</span>
              <span className="f-muted f-small">{f.projects.archivedRow(projectTaskCounts.get(p.id) ?? 0)}</span>
            </span>
            <button
              type="button"
              className="f-btn f-tb f-press"
              title={f.projects.restoreTitle}
              onClick={() => {
                onUnarchiveProject(p);
                select(p.id);
              }}
            >
              {f.projects.restore}
            </button>
          </div>
        ))}
      </Fold>
    </div>
  ) : null;
  const more = (
    <>
      {selProject ? (
        <button
          ref={moreRef}
          type="button"
          className="f-btn f-ib f-press"
          aria-label={f.projects.actions}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          onClick={() => {
            setConfirmDelete(false);
            setMenuOpen((v) => !v);
          }}
        >
          <Icon name="more" size={17} />
        </button>
      ) : null}
      {menuOpen && selProject ? (
        <Menu
          anchor={moreRef.current}
          label={f.projects.actions}
          items={menuItems}
          width={216}
          align="end"
          onClose={() => {
            setMenuOpen(false);
            setConfirmDelete(false);
          }}
        />
      ) : null}
    </>
  );
  const ruler = (
    <Ruler
      value={sum.w}
      contrib={contrib}
      preview={null}
      liftChunk={liftChunk}
      focusChunk={hovChunk}
      hover={rh}
      onHover={setRh}
      ariaLabel={`${f.projects.weighted} ${sum.w}%`}
    />
  );
  const mix = (
    <div className="f-mix">
      <span>{f.projects.mix}</span>
      <div className="f-mix__bar">
        {sum.mix.map((n, i) => (
          <span key={i} style={{ flexGrow: mixTotal ? n : 0, background: MIX_COLORS[i] }} />
        ))}
      </div>
      <span className="f-mix__keys">
        {sum.mix.map((n, i) => (
          <span key={i} className="f-mix__key">
            <span className="f-mark" style={{ width: 8, height: 8, background: MIX_COLORS[i] }} />
            {f.imp[(i + 1) as TaskImportance]}
            <span className="f-num f-text">{n}</span>
          </span>
        ))}
      </span>
    </div>
  );
  const taskSection = (
    <section className="f-ptasks" aria-label={f.projects.tasks}>
      {roomy ? (
        <div className="f-ptasks__head">
          <span className="f-h3">{f.projects.tasks}</span>
          <span className="f-small f-muted">{f.projects.tasksSub}</span>
        </div>
      ) : null}
      <div className="f-newtask">
        <span className="f-newtask__icon">
          <Icon name="plus" size={16} />
        </span>
        <input
          className="f-in"
          value={taskTitle}
          placeholder={wide ? f.projects.newTaskPh(detailName) : f.projects.newTaskShort}
          aria-label={f.projects.newTaskPh(detailName)}
          onChange={(event) => setTaskTitle(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing) {
              event.preventDefault();
              createTask();
            } else if (event.key === "Escape") {
              setTaskTitle("");
              event.currentTarget.blur();
            }
          }}
        />
        {wide ? (
          <UnderlineRadio
            ariaLabel={f.row.importance}
            value={taskImp}
            onChange={(value) => setTaskImp(value as TaskImportance)}
            options={([1, 2, 3, 4] as TaskImportance[]).map((i) => ({ id: i, label: f.imp[i] }))}
          />
        ) : null}
        <button type="button" className="f-btn f-ob f-press" onClick={createTask} disabled={!taskTitle.trim()}>
          {f.projects.createTask}
        </button>
      </div>
      {/* Keyed: another project's rows go in as one built piece, not one by one among the old. */}
      <div key={sel} className="f-ptasks__list">
        <GroupedTaskList groups={groups} ctx={ctx} controller={controller} flash={flash} hoverId={rulerHover} />
      </div>
    </section>
  );
  const newButton = (focus: boolean) => (
    <button
      type="button"
      className="f-btn f-inkb f-press f-head__add"
      aria-label={f.projects.newProject}
      onClick={() => {
        newRef.current?.focus({ preventScroll: focus });
        newRef.current?.scrollIntoView({ block: focus ? "center" : "nearest", behavior: "smooth" });
      }}
    >
      <Icon name="plus" size={16} stroke={2.2} />
      <span>{f.projects.newProject}</span>
    </button>
  );

  if (!roomy && !single) {
    return (
      <main ref={pageRef} className="page-content f-page f-projects">
        <header className="f-head">
          <div className="f-head__text">
            {eyebrowLine}
            <h1 className="f-h1">{f.nav.projects}</h1>
          </div>
          <span className="f-flex" />
          {newButton(true)}
        </header>
        <Brief name="projects" value={sum.w} label={f.projects.weighted} valueLabel={`${f.projects.weighted} ${sum.w}%`} verdict={verdict} stats={stats} ruler={ruler}>
          {mix}
        </Brief>
        <div className="f-projects__side">
          {list}
          {archive}
        </div>
      </main>
    );
  }

  if (!roomy) {
    const backButton = (
      <button type="button" className="f-btn f-topbar__back f-press f-fadein" aria-label={f.projects.back} onClick={back}>
        <Icon name="left" size={18} stroke={2.2} />
      </button>
    );
    return (
      <main ref={pageRef} className="page-content f-page f-projects" style={hueStyle} aria-label={detailName}>
        <header className="f-head f-head--in">
          {wide ? backButton : topSlot ? createPortal(backButton, topSlot) : null}
          <Mark kind={detailMark} size={12} />
          {selProject ? (
            <AutoText
              fieldRef={nameRef}
              className="f-in f-pdetail__name"
              value={nameDraft}
              aria-label={f.projects.nameAria}
              // One line of words, however many lines it takes to show them.
              onChange={(event) => setNameDraft(event.target.value.replace(/\s*\n\s*/g, " "))}
              onBlur={commitName}
              onKeyDown={nameKeys}
            />
          ) : (
            <h1 className="f-pdetail__name">{detailName}</h1>
          )}
          {more}
        </header>
        <Brief
          name="project"
          value={sum.w}
          label={f.projects.weighted}
          valueLabel={`${f.projects.weighted} ${sum.w}%`}
          verdict={verdict}
          stats={stats}
          ruler={ruler}
        >
          {mix}
          {meta ? <p className="f-brief__foot">{meta}</p> : null}
        </Brief>
        {taskSection}
      </main>
    );
  }

  return (
    <main ref={pageRef} className="page-content f-page f-projects">
      <header className="f-head">
        <div className="f-head__text">
          {eyebrowLine}
          <h1 className="f-h1">{f.nav.projects}</h1>
        </div>
        <span className="f-flex" />
        {newButton(false)}
      </header>

      <div className="f-projects__layout">
        <div className="f-projects__side">
          {list}
          {archive}
        </div>

        <section
          ref={detailRef}
          className="f-projects__detail"
          aria-label={detailName}
          // One project open: its page takes the project's own hue.
          style={hueStyle}
        >
          <div className="f-pdetail__head">
            <Mark kind={detailMark} size={14} />
            {selProject ? (
              <input
                ref={nameRef as RefObject<HTMLInputElement>}
                className="f-in f-pdetail__name"
                value={nameDraft}
                aria-label={f.projects.nameAria}
                onChange={(event) => setNameDraft(event.target.value)}
                onBlur={commitName}
                onKeyDown={nameKeys}
              />
            ) : (
              <span className="f-pdetail__name">{detailName}</span>
            )}
            <span className="f-muted f-small f-pdetail__meta">{meta}</span>
            {more}
          </div>

          <div className="f-psum f-inkzone">
            <div className="f-psum__top">
              <div className="f-psum__big">
                <span className="f-eyebrow">{f.projects.weighted}</span>
                <div className="f-num f-psum__num" role="img" aria-label={`${f.projects.weighted} ${sum.w}%`}>
                  <Odometer value={sum.w} digits={1} />
                  <span className="f-psum__pct">%</span>
                </div>
              </div>
              <div className="f-psum__stats">
                <Verdict text={verdict} />
                {stats.map((s) => (
                  <div key={s.label} className="f-psum__stat">
                    <span className="f-small f-muted">{s.label}</span>
                    <span className="f-num f-psum__v" style={{ color: s.color }}>
                      <Odometer value={s.value} digits={1} />
                    </span>
                  </div>
                ))}
              </div>
            </div>
            {ruler}
            {mix}
          </div>

          {single ? (
            taskSection
          ) : (
            <section className="f-otable" aria-label={f.projects.overviewAria}>
              <div className="f-orow f-orow--head" aria-hidden="true">
                {f.projects.tableHead.map((h) => (
                  <span key={h}>{h}</span>
                ))}
              </div>
              {projects.map((p) => {
                const s = sumOf(byProject.get(p.id) ?? []);
                return (
                  <button key={p.id} type="button" className="f-btn f-orow f-press2" onClick={() => select(p.id)}>
                    <span className="f-orow__name">
                      <Mark kind={marks.get(p.id) ?? "ink"} size={10} />
                      <span>{p.name}</span>
                    </span>
                    <span className="f-num">{s.n}</span>
                    <span className="f-num">{s.done}</span>
                    <span className="f-num">{s.out}</span>
                    <span className="f-num" style={{ color: s.blk ? "var(--f-accent)" : undefined }}>
                      {s.blk}
                    </span>
                    <span className="f-muted">{s.last ? (s.last === today ? f.dayWord.today : formatDayLabel(s.last, lang)) : "—"}</span>
                    <span className="f-orow__w">
                      <TickStrip pct={s.w} n={40} tall={14} tint={markHue(marks.get(p.id) ?? "ink") ?? PROGRESS} />
                      <span className="f-num">{s.w}%</span>
                    </span>
                  </button>
                );
              })}
            </section>
          )}
        </section>
      </div>
    </main>
  );
}
