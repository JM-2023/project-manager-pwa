import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { formatDayLabel, toDateInput } from "../lib/dates";
import {
  getTaskImportance,
  getTaskProgress,
  isProjectCacheTask,
  isWorklogTask,
  summarizeProgress,
  worklogBlocker,
  worklogOutput,
  type TaskImportance,
  type TaskProgress
} from "../lib/progress";
import { useToday } from "../lib/useToday";
import { newestFirst } from "../state/appStore";
import type { NextIdea, Project, Task } from "../lib/types";
import type { TaskPageProps } from "../pages/pageProps";
import { useFolio } from "./context";
import { Fold, prefersReducedMotion, Seg, UnderlineRadio, useLayer } from "./controls";
import { hue, PAGE_HUES } from "./hue";
import { Icon } from "./Icon";
import { Odometer } from "./Odometer";
import { Cells, ImpLabel, Mark, MiniCells, useProgressChange, type MarkKind } from "./progressParts";
import { TickStrip } from "./Ruler";
import { useFolioStrings } from "./strings";
import { copyInput, progressChanges, rememberOpenProgress, taskDay } from "./taskOps";
import { boxOf, useSelectionGlide } from "./useSelectionGlide";

type Scope = "tasks" | "ideas" | "projects";
type Sort = "relevance" | "recent";
type ImpFilter = "" | "1" | "2" | "3" | "4";
const PAGE = 120;
const SEARCH_HUE = hue(PAGE_HUES.search, "var(--f-muted)");

/** The text with each hit of the query marked. */
function Hl({ text, q }: { text: string; q: string }) {
  if (!q || !text) return <>{text}</>;
  const out: ReactNode[] = [];
  const low = text.toLowerCase();
  let i = 0;
  let j: number;
  let k = 0;
  while ((j = low.indexOf(q, i)) >= 0) {
    if (j > i) out.push(text.slice(i, j));
    out.push(
      <mark key={k++} className="f-hl">
        {text.slice(j, j + q.length)}
      </mark>
    );
    i = j + q.length;
  }
  if (i < text.length) out.push(text.slice(i));
  return <>{out}</>;
}

interface TaskHit {
  kind: "task";
  id: string;
  task: Task;
  score: number;
}
interface IdeaHit {
  kind: "idea";
  id: string;
  idea: NextIdea;
  score: number;
}
interface ProjectHit {
  kind: "project";
  id: string;
  project: Project;
  score: number;
  tasks: Task[];
  pct: number;
}
type Hit = TaskHit | IdeaHit | ProjectHit;

function scoreOf(q: string, fields: Array<[string | null | undefined, number]>): number {
  if (!q) return 1;
  let score = 0;
  for (const [text, weight] of fields) {
    if (!text) continue;
    const low = text.toLowerCase();
    const at = low.indexOf(q);
    if (at < 0) continue;
    score += weight + (at === 0 ? weight / 2 : 0);
  }
  return score;
}

/** Output, blocker and next step as a two-column list; an empty one is a dash. */
function Fields({ rows, q }: { rows: Array<[string, string, boolean]>; q: string }) {
  return (
    <dl className="f-pv__dl f-land" style={{ animationDelay: "60ms" }}>
      {rows.map(([label, value, accent]) => (
        <div key={label} className="f-pv__pair">
          <dt>{label}</dt>
          <dd style={{ color: value ? (accent ? "var(--f-accent)" : undefined) : "var(--f-line2)" }}>{value ? <Hl text={value} q={q} /> : "—"}</dd>
        </div>
      ))}
    </dl>
  );
}

function TaskPreview({
  task,
  q,
  projectName,
  mark,
  onUpdate,
  onOpen,
  onCopy,
  onDelete
}: {
  task: Task;
  q: string;
  projectName: string;
  mark: MarkKind;
  onUpdate: (task: Task, changes: Partial<Task>) => void;
  onOpen: () => void;
  onCopy: () => void;
  onDelete: () => void;
}) {
  const { f, lang } = useFolioStrings();
  const { wide } = useFolio();
  const pct = getTaskProgress(task);
  const change = useProgressChange(pct);
  const rows: Array<[string, string, boolean]> = [
    [f.row.output, worklogOutput(task), false],
    [f.row.blocker, worklogBlocker(task), true],
    [f.row.nextStep, task.next_action ?? "", false]
  ];
  if (task.notes) rows.push([f.row.notes, task.notes, false]);
  const del = (
    <button type="button" className="f-btn f-ib f-press f-pv__del" aria-label={f.row.delete} title={f.row.delete} onClick={onDelete}>
      <Icon name="trash" size={16} />
    </button>
  );
  // On a phone it opens right under its own row, which already says what it is.
  return (
    <section className="f-pv" key={task.id}>
      {wide ? (
        <>
          <div className="f-pv__meta f-land">
            <Mark kind={mark} />
            <span className="f-ellipsis">
              {projectName} · {formatDayLabel(taskDay(task), lang)}
            </span>
            {del}
          </div>
          <h2 className="f-pv__title f-land" style={{ animationDelay: "20ms" }}>
            <Hl text={task.title || f.untitled} q={q} />
          </h2>
        </>
      ) : null}
      <div className="f-pv__bar f-land" style={{ animationDelay: "40ms" }}>
        <ImpLabel imp={getTaskImportance(task)} />
        <Cells
          pct={pct}
          change={change}
          onPick={(v: TaskProgress) => {
            rememberOpenProgress(task, v);
            onUpdate(task, progressChanges(task, v));
          }}
        />
        <span className="f-num f-row__pct">
          <Odometer value={pct} digits={1} />
          <span className="f-row__pctUnit">%</span>
        </span>
      </div>
      <Fields rows={rows} q={q} />
      <div className="f-pv__acts f-land" style={{ animationDelay: "80ms" }}>
        <button type="button" className="f-btn f-inkb f-press" onClick={onOpen}>
          {f.search.openDay}
          {wide ? <kbd className="f-pv__kbd">↵</kbd> : null}
        </button>
        <button type="button" className="f-btn f-fb f-press" onClick={onCopy}>
          {f.search.copyToday}
          {wide ? <kbd className="f-pv__kbd">⌘↵</kbd> : null}
        </button>
        {wide ? null : del}
      </div>
    </section>
  );
}

function IdeaPreview({ idea, q, group, onOpen }: { idea: NextIdea; q: string; group: string; onOpen: () => void }) {
  const { f } = useFolioStrings();
  const { wide } = useFolio();
  return (
    <section className="f-pv" key={idea.id}>
      {wide ? (
        <>
          <div className="f-pv__meta f-land">
            <span className="f-ellipsis">
              {f.search.group} · {group}
            </span>
          </div>
          <h2 className="f-pv__title f-land" style={{ animationDelay: "20ms" }}>
            <Hl text={idea.title || f.untitled} q={q} />
          </h2>
        </>
      ) : null}
      {idea.note ? <Fields rows={[[f.ideas.notePh, idea.note, false]]} q={q} /> : null}
      <div className="f-pv__acts f-land" style={{ animationDelay: "80ms" }}>
        <button type="button" className="f-btn f-inkb f-press" onClick={onOpen}>
          {f.search.openIdea}
          {wide ? <kbd className="f-pv__kbd">↵</kbd> : null}
        </button>
      </div>
    </section>
  );
}

function ProjectPreview({ hit, q, mark, onOpen }: { hit: ProjectHit; q: string; mark: MarkKind; onOpen: () => void }) {
  const { f } = useFolioStrings();
  const { wide } = useFolio();
  // The newest of each: what came out, what is stuck, what is next.
  const recent = newestFirst(hit.tasks);
  const out = recent.map(worklogOutput).find(Boolean) ?? "";
  const blk = recent.filter((t) => getTaskProgress(t) < 100).map(worklogBlocker).find(Boolean) ?? "";
  const next = recent.filter((t) => getTaskProgress(t) < 100).map((t) => t.next_action ?? "").find(Boolean) ?? "";
  return (
    <section className="f-pv" key={hit.id}>
      {wide ? (
        <>
          <div className="f-pv__meta f-land">
            <Mark kind={mark} />
            <span>{f.search.projectMeta(hit.tasks.length)}</span>
          </div>
          <h2 className="f-pv__title f-land" style={{ animationDelay: "20ms" }}>
            <Hl text={hit.project.name} q={q} />
          </h2>
        </>
      ) : null}
      <div className="f-pv__bar f-land" style={{ animationDelay: "40ms" }}>
        <TickStrip pct={hit.pct} n={30} tall={12} />
        <span className="f-num f-row__pct">
          <Odometer value={hit.pct} digits={1} />
          <span className="f-row__pctUnit">%</span>
        </span>
      </div>
      <Fields
        rows={[
          [f.row.output, out, false],
          [f.row.blocker, blk, true],
          [f.row.nextStep, next, false]
        ]}
        q={q}
      />
      <div className="f-pv__acts f-land" style={{ animationDelay: "80ms" }}>
        <button type="button" className="f-btn f-inkb f-press" onClick={onOpen}>
          {f.search.openProject}
          {wide ? <kbd className="f-pv__kbd">↵</kbd> : null}
        </button>
      </div>
    </section>
  );
}

const FOCUSABLE = 'input, button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])';

export interface SearchOverlayProps extends TaskPageProps {
  closing: boolean;
  onExited: () => void;
  onClose: () => void;
  onOpenDay: (date: string) => void;
  onOpenIdea: (id: string) => void;
  onOpenProject: (id: string) => void;
}

/**
 * Search, over whatever page is open (⌘K, or Search in the nav): the field,
 * what to look in, the results with the pick gliding between them, and the
 * pick itself beside them — its cells can be changed right there. A phone
 * gets the whole screen and opens each result in place.
 */
export function FolioSearchOverlay(props: SearchOverlayProps) {
  const { f, lang } = useFolioStrings();
  const { wide, marks, offerUndo, purgeTask } = useFolio();
  const today = useToday();
  const { projects, tasks, nextProjects, nextIdeas, filters, onFiltersChange, onCreateTask, onUpdateTask, onDeleteTask } = props;
  const { closing, onExited, onClose, onOpenDay, onOpenIdea, onOpenProject } = props;
  const [scope, setScope] = useState<Scope>("tasks");
  const [sort, setSort] = useState<Sort>("relevance");
  const [imp, setImp] = useState<ImpFilter>("");
  const [selId, setSelId] = useState<string | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const q = filters.search.trim().toLowerCase();
  useLayer(!closing);

  // In: the field takes the focus (the last query selected, so typing
  // replaces it) and the page beneath stops scrolling. Out: the focus goes
  // back where it was.
  useLayoutEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    inputRef.current?.focus({ preventScroll: true });
    inputRef.current?.select();
    document.documentElement.classList.add("f-locked");
    return () => {
      document.documentElement.classList.remove("f-locked");
      if (before && before.isConnected && before !== document.body) before.focus({ preventScroll: true });
    };
  }, []);

  const projectName = useCallback((id: string | null | undefined) => projects.find((p) => p.id === id)?.name ?? f.noProject, [projects, f]);
  const groupName = useCallback((id: string) => nextProjects.find((g) => g.id === id)?.name ?? "", [nextProjects]);
  const markOf = (id: string | null | undefined): MarkKind => (id ? marks.get(id) ?? "ink" : "none");

  /* ---------- matching ---------- */

  const taskMatches = useMemo(() => {
    const out: TaskHit[] = [];
    for (const task of tasks) {
      if (task.deleted_at || task.archived || isProjectCacheTask(task) || !task.title.trim()) continue;
      const score = scoreOf(q, [
        [task.title, 8],
        [worklogOutput(task), 4],
        [worklogBlocker(task), 4],
        [task.next_action, 3],
        [task.notes, 2],
        [projectName(task.project_id), 1]
      ]);
      if (q && score === 0) continue;
      out.push({ kind: "task", id: task.id, task, score });
    }
    return out;
  }, [tasks, q, projectName]);

  const taskHits = useMemo(() => {
    const kept = imp ? taskMatches.filter(({ task }) => String(getTaskImportance(task)) === imp) : taskMatches.slice();
    const recent = newestFirst(kept.map((h) => h.task));
    const order = new Map(recent.map((task, i) => [task.id, i]));
    return kept.sort((a, b) => (sort === "relevance" && q ? b.score - a.score : 0) || (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
  }, [taskMatches, imp, sort, q]);

  const ideaHits = useMemo(() => {
    const out: IdeaHit[] = [];
    for (const idea of nextIdeas) {
      if (idea.deleted_at || !groupName(idea.next_project_id)) continue;
      const score = scoreOf(q, [
        [idea.title, 8],
        [idea.note, 3],
        [groupName(idea.next_project_id), 1]
      ]);
      if (q && score === 0) continue;
      out.push({ kind: "idea", id: idea.id, idea, score });
    }
    return out.sort((a, b) => (sort === "relevance" && q ? b.score - a.score : 0) || b.idea.created_at.localeCompare(a.idea.created_at));
  }, [nextIdeas, q, groupName, sort]);

  const projectHits = useMemo(() => {
    const byProject = new Map<string, Task[]>();
    for (const task of tasks) {
      if (!task.project_id || !isWorklogTask(task)) continue;
      const list = byProject.get(task.project_id);
      if (list) list.push(task);
      else byProject.set(task.project_id, [task]);
    }
    const out: ProjectHit[] = [];
    for (const project of projects) {
      const own = byProject.get(project.id) ?? [];
      const score = scoreOf(q, [
        [project.name, 8],
        ...own.map((task) => [task.title, 1] as [string, number])
      ]);
      if (q && score === 0) continue;
      out.push({ kind: "project", id: project.id, project, score, tasks: own, pct: own.length ? summarizeProgress(own).weightedPercent : 0 });
    }
    const latest = (hit: ProjectHit) => hit.tasks.reduce((m, t) => (toDateInput(t.start_date) > m ? toDateInput(t.start_date) : m), "");
    return out.sort((a, b) => (sort === "relevance" && q ? b.score - a.score : 0) || latest(b).localeCompare(latest(a)));
  }, [projects, tasks, q, sort]);

  const hits: Hit[] = scope === "tasks" ? taskHits : scope === "ideas" ? ideaHits : projectHits;
  const shown = hits.slice(0, limit);
  useEffect(() => setLimit(PAGE), [q, scope, imp]);

  // The pick follows the results: the first one when the old one drops out.
  const sel = hits.find((h) => h.id === selId) ?? (wide ? hits[0] : undefined) ?? null;
  const selIndex = sel ? shown.findIndex((h) => h.id === sel.id) : -1;
  const glide = useSelectionGlide(
    wide && selIndex >= 0 && sel ? sel.id : null,
    () => (wide && selIndex >= 0 ? boxOf(listRef.current?.querySelector<HTMLElement>('.f-hit[aria-selected="true"]')) : null),
    { scope: `${scope}|${q}|${imp}|${sort}` }
  );

  /* ---------- actions ---------- */

  function open(hit: Hit) {
    onClose();
    if (hit.kind === "task") onOpenDay(taskDay(hit.task));
    else if (hit.kind === "idea") onOpenIdea(hit.idea.id);
    else onOpenProject(hit.project.id);
  }
  function copyToday(task: Task) {
    const id = onCreateTask(copyInput(task, today));
    offerUndo(f.search.copied, () => purgeTask({ ...task, id } as Task));
  }

  function move(step: number) {
    if (!shown.length) return;
    const next = shown[Math.max(0, Math.min(shown.length - 1, selIndex + step))];
    setSelId(next.id);
    window.requestAnimationFrame(() =>
      listRef.current?.querySelector<HTMLElement>(`[data-hit="${CSS.escape(next.id)}"]`)?.scrollIntoView({ block: "nearest" })
    );
  }

  function onKey(event: React.KeyboardEvent) {
    const target = event.target as HTMLElement;
    const inField = target === inputRef.current;
    const onHit = Boolean(target.dataset.hit);
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    } else if ((event.key === "ArrowDown" || event.key === "ArrowUp") && (inField || onHit)) {
      event.preventDefault();
      move(event.key === "ArrowDown" ? 1 : -1);
    } else if (event.key === "Enter" && (inField || onHit) && sel) {
      event.preventDefault();
      if (inField && !wide) {
        inputRef.current?.blur();
        return;
      }
      if ((event.metaKey || event.ctrlKey) && sel.kind === "task") copyToday(sel.task);
      else open(sel);
    } else if (event.key === "Tab") {
      // The focus stays inside the dialog.
      const items = [...(dialogRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])].filter((el) => el.offsetParent !== null);
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  }

  /* ---------- pieces ---------- */

  const preview = (hit: Hit | null) =>
    !hit ? null : hit.kind === "task" ? (
      <TaskPreview
        task={hit.task}
        q={q}
        projectName={projectName(hit.task.project_id)}
        mark={markOf(hit.task.project_id)}
        onUpdate={onUpdateTask}
        onOpen={() => open(hit)}
        onCopy={() => copyToday(hit.task)}
        onDelete={() => onDeleteTask(hit.task)}
      />
    ) : hit.kind === "idea" ? (
      <IdeaPreview idea={hit.idea} q={q} group={groupName(hit.idea.next_project_id)} onOpen={() => open(hit)} />
    ) : (
      <ProjectPreview hit={hit} q={q} mark={markOf(hit.project.id)} onOpen={() => open(hit)} />
    );

  // A phone opens the pick in place: the list scrolls along while it unfolds
  // (and while the one before folds up above it) so all of it is in view.
  useLayoutEffect(() => {
    if (wide || !selId) return;
    const block = listRef.current?.querySelector(`[data-hit="${CSS.escape(selId)}"]`)?.parentElement;
    const scroller = block?.closest<HTMLElement>(".f-sov__list");
    if (!block || !scroller) return;
    const until = performance.now() + (prefersReducedMotion() ? 0 : 460);
    let frame = 0;
    const keep = () => {
      const b = block.getBoundingClientRect();
      const s = scroller.getBoundingClientRect();
      const above = b.top - s.top - 6;
      const below = b.bottom - s.bottom + 14;
      if (above < 0) scroller.scrollTop += above;
      else if (below > 0) scroller.scrollTop += Math.min(below, above);
      frame = performance.now() < until ? requestAnimationFrame(keep) : 0;
    };
    const stop = () => cancelAnimationFrame(frame);
    frame = requestAnimationFrame(keep);
    scroller.addEventListener("pointerdown", stop, { passive: true });
    scroller.addEventListener("wheel", stop, { passive: true });
    return () => {
      stop();
      scroller.removeEventListener("pointerdown", stop);
      scroller.removeEventListener("wheel", stop);
    };
  }, [selId, wide]);

  const placeholder = scope === "tasks" ? f.search.placeholder : scope === "ideas" ? f.search.ideasPh : f.search.projectsPh;

  const results = (
    <div className="f-hits f-glideHost" ref={listRef} role="listbox" aria-label={f.search.scope[scope]}>
      <span ref={glide} className="f-glide" aria-hidden="true" />
      {shown.map((hit) => {
        const on = sel?.id === hit.id;
        const title = hit.kind === "task" ? hit.task.title : hit.kind === "idea" ? hit.idea.title : hit.project.name;
        const pct = hit.kind === "task" ? getTaskProgress(hit.task) : hit.kind === "project" ? hit.pct : 0;
        return (
          <div key={hit.id} role="presentation" className={`f-hitw${!wide && on ? " is-open" : ""}`}>
            <button
              type="button"
              role="option"
              data-hit={hit.id}
              className="f-btn f-hit"
              aria-selected={on}
              aria-expanded={wide ? undefined : on}
              onClick={() => (wide ? setSelId(hit.id) : setSelId(on ? null : hit.id))}
              onDoubleClick={() => open(hit)}
            >
              <span className="f-hit__text">
                <span className="f-hit__title" style={{ color: hit.kind === "task" && pct === 100 ? "var(--f-muted)" : undefined }}>
                  <Hl text={title || f.untitled} q={q} />
                </span>
                <span className="f-hit__meta">
                  {hit.kind === "task" ? (
                    <>
                      <span className="f-num">{formatDayLabel(taskDay(hit.task), lang)}</span>
                      <span className="f-row__proj">
                        <Mark kind={markOf(hit.task.project_id)} />
                        <span className="f-ellipsis">{projectName(hit.task.project_id)}</span>
                      </span>
                      <span>{f.imp[getTaskImportance(hit.task)]}</span>
                    </>
                  ) : hit.kind === "idea" ? (
                    <span className="f-ellipsis">
                      {f.search.group} · {groupName(hit.idea.next_project_id)}
                    </span>
                  ) : (
                    <span className="f-row__proj">
                      <Mark kind={markOf(hit.project.id)} />
                      <span>{f.search.projectMeta(hit.tasks.length)}</span>
                    </span>
                  )}
                </span>
              </span>
              {hit.kind === "task" ? (
                <MiniCells pct={pct} w={12} />
              ) : hit.kind === "project" ? (
                <span className="f-num f-hit__pct">{pct}%</span>
              ) : (
                <Icon name="external" size={15} className="f-muted" />
              )}
            </button>
            {!wide ? (
              <Fold open={on}>{on ? <div className="f-hit__inline">{preview(hit)}</div> : null}</Fold>
            ) : null}
          </div>
        );
      })}
      {hits.length > shown.length ? (
        <button type="button" className="f-btn f-hits__more f-press2" onClick={() => setLimit((n) => n + PAGE)}>
          {f.search.more(Math.min(PAGE, hits.length - shown.length))}
        </button>
      ) : null}
      {hits.length === 0 ? <div className="f-hits__none f-fadein">{q ? f.search.none(filters.search.trim()) : f.search.noneIdle}</div> : null}
    </div>
  );

  return (
    <div className={`f-sov${wide ? "" : " f-sov--phone"}${closing ? " is-closing" : ""}`} onKeyDown={onKey}>
      <div className="f-sov__scrim" aria-hidden="true" onClick={onClose} />
      <div
        ref={dialogRef}
        className="f-sov__dlg"
        role="dialog"
        aria-modal="true"
        aria-label={f.nav.search}
        onAnimationEnd={(event) => {
          if (closing && event.target === event.currentTarget) onExited();
        }}
      >
        <div className="f-sov__head">
          <span className="f-sov__icon" style={{ color: SEARCH_HUE }}>
            <Icon name="search" size={20} stroke={1.8} />
          </span>
          <input
            ref={inputRef}
            className="f-in f-sov__in"
            type="search"
            enterKeyHint="search"
            autoComplete="off"
            value={filters.search}
            placeholder={placeholder}
            aria-label={placeholder}
            onChange={(event) => {
              onFiltersChange({ search: event.target.value });
              setSelId(null);
            }}
          />
          {filters.search ? (
            <button
              type="button"
              className="f-btn f-fbox__clear f-press f-fadein"
              aria-label={f.search.clear}
              onPointerDown={(event) => event.preventDefault()}
              onClick={() => {
                onFiltersChange({ search: "" });
                inputRef.current?.focus({ preventScroll: true });
              }}
            >
              <Icon name="x" size={13} stroke={2.4} />
            </button>
          ) : null}
          {wide ? (
            <kbd className="f-sov__esc" aria-hidden="true">
              esc
            </kbd>
          ) : (
            <button type="button" className="f-btn f-tb f-press f-sov__cancel" onClick={onClose}>
              {f.search.cancel}
            </button>
          )}
        </div>

        <div className="f-sov__bar">
          <span className="f-sov__scope">
            <UnderlineRadio
              ariaLabel={f.search.scopeAria}
              value={scope}
              itemWidth={52}
              onChange={(value) => {
                setScope(value as Scope);
                setSelId(null);
              }}
              options={(["tasks", "ideas", "projects"] as Scope[]).map((id) => ({ id, label: f.search.scope[id] }))}
            />
          </span>
          {scope === "tasks" ? (
            <span className="f-sov__imp f-fadein">
              <UnderlineRadio
                ariaLabel={f.search.importance}
                value={imp}
                itemWidth={40}
                onChange={(value) => {
                  setImp(value as ImpFilter);
                  setSelId(null);
                }}
                options={[{ id: "" as ImpFilter, label: f.search.anyImp }, ...([1, 2, 3, 4] as TaskImportance[]).map((i) => ({ id: String(i) as ImpFilter, label: f.imp[i] }))]}
              />
            </span>
          ) : null}
          <span className="f-sov__sort">
            <Seg
              ariaLabel={f.search.sort}
              value={sort}
              itemWidth={wide ? 64 : 56}
              onChange={(value) => {
                setSort(value);
                setSelId(null);
              }}
              options={(["relevance", "recent"] as Sort[]).map((id) => ({ id, label: f.search.sorts[id] }))}
            />
          </span>
        </div>

        <div className="f-sov__body">
          <div className="f-sov__list">{results}</div>
          {wide ? (
            <aside className="f-sov__prev" aria-label={f.search.previewAria}>
              {preview(sel)}
            </aside>
          ) : null}
        </div>

        {wide ? (
          <div className="f-sov__foot">
            <span>
              <kbd>↑</kbd> <kbd>↓</kbd> {f.search.keysPick}
            </span>
            <span>
              <kbd>↵</kbd> {f.search.keysOpen}
            </span>
            {scope === "tasks" ? (
              <span>
                <kbd>⌘↵</kbd> {f.search.copyToday}
              </span>
            ) : null}
            <span>
              <kbd>esc</kbd> {f.search.keysClose}
            </span>
            <span className="f-flex" />
            <span className="f-num">{f.search.count(hits.length)}</span>
          </div>
        ) : null}
      </div>
    </div>
  );
}
