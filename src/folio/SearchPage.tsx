import { pageHue } from "./hue";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { formatDayLabel, toDateInput } from "../lib/dates";
import {
  getTaskImportance,
  getTaskProgress,
  isProjectCacheTask,
  worklogBlocker,
  worklogOutput,
  type TaskImportance,
  type TaskProgress
} from "../lib/progress";
import { useToday } from "../lib/useToday";
import { NO_PROJECT_FILTER, matchesProjectFilter, newestFirst } from "../state/appStore";
import type { NextIdea, Task } from "../lib/types";
import type { TaskPageProps } from "../pages/pageProps";
import { useFolio } from "./context";
import { Fold, Seg, UnderlineRadio } from "./controls";
import { Icon } from "./Icon";
import { Odometer } from "./Odometer";
import { Cells, ImpLabel, Mark, MiniCells, useProgressChange, type MarkKind } from "./progressParts";
import { useFolioStrings } from "./strings";
import { copyInput, progressChanges, rememberOpenProgress, taskDay } from "./taskOps";
import { boxOf, useSelectionGlide } from "./useSelectionGlide";

type Scope = "tasks" | "ideas";
type Sort = "relevance" | "recent";
const PAGE = 120;

function finePointer(): boolean {
  return window.matchMedia("(hover: hover) and (pointer: fine)").matches;
}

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
  day: string;
}
interface IdeaHit {
  kind: "idea";
  id: string;
  idea: NextIdea;
  score: number;
  day: string;
}
type Hit = TaskHit | IdeaHit;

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

function RailGroup<T extends string>({
  title,
  items,
  value,
  onPick
}: {
  title: string;
  items: Array<{ id: T; label: string; n: number; mark?: MarkKind }>;
  value: T;
  onPick: (id: T) => void;
}) {
  return (
    <div className="f-rail__group" role="radiogroup" aria-label={title}>
      <span className="f-rail__title">{title}</span>
      {items.map((item) => {
        const on = item.id === value;
        return (
          <button
            key={item.id || "any"}
            type="button"
            role="radio"
            aria-checked={on}
            className="f-btn f-frow f-press2"
            onClick={() => onPick(on && item.id ? ("" as T) : item.id)}
          >
            <span className="f-rad" style={{ boxShadow: `inset 0 0 0 ${on ? 4.5 : 1.25}px ${on ? pageHue("var(--f-ink)") : "var(--f-line2)"}` }} />
            {item.mark ? <Mark kind={item.mark} /> : null}
            <span className="f-frow__label" style={{ fontWeight: on ? 600 : 400, color: on ? "var(--f-text)" : undefined }}>
              {item.label}
            </span>
            <span className="f-num f-small f-muted">{item.n}</span>
          </button>
        );
      })}
    </div>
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
  const pct = getTaskProgress(task);
  const change = useProgressChange(pct);
  const fields: Array<[string, string, boolean]> = [
    [f.row.output, worklogOutput(task), false],
    [f.row.blocker, worklogBlocker(task), true],
    [f.row.nextStep, task.next_action ?? "", false],
    [f.row.notes, task.notes ?? "", false]
  ];
  return (
    <section className="f-preview" key={task.id}>
      <div className="f-preview__meta f-land">
        <Mark kind={mark} />
        <span>{projectName}</span>
        <span aria-hidden="true">·</span>
        <span>{formatDayLabel(taskDay(task), lang)}</span>
        <button type="button" className="f-btn f-ib f-press f-preview__del" aria-label={f.row.delete} title={f.row.delete} onClick={onDelete}>
          <Icon name="trash" size={16} />
        </button>
      </div>
      <span className="f-preview__title f-land" style={{ animationDelay: "30ms" }}>
        <Hl text={task.title || f.untitled} q={q} />
      </span>
      <div className="f-preview__bar f-land" style={{ animationDelay: "60ms" }}>
        <ImpLabel imp={getTaskImportance(task)} />
        <span className="f-preview__cells">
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
        </span>
      </div>
      <div className="f-preview__fields">
        {fields.map(([label, value, accent], i) => (
          <div key={label} className="f-land" style={{ animationDelay: `${90 + i * 30}ms` }}>
            <span className="f-small" style={{ color: accent && value ? "var(--f-accent)" : "var(--f-muted)" }}>
              {label}
            </span>
            <span className="f-preview__v" style={{ color: value ? (accent ? "var(--f-accent)" : "var(--f-text)") : "var(--f-line2)" }}>
              {value ? <Hl text={value} q={q} /> : "—"}
            </span>
          </div>
        ))}
      </div>
      <div className="f-preview__acts f-land" style={{ animationDelay: "210ms" }}>
        <button type="button" className="f-btn f-inkb f-press" onClick={onOpen}>
          <Icon name="today" size={15} />
          {f.search.openToday}
        </button>
        <button type="button" className="f-btn f-ob f-press" onClick={onCopy}>
          {f.search.copyToday}
        </button>
      </div>
    </section>
  );
}

function IdeaPreview({ idea, q, group, onOpen }: { idea: NextIdea; q: string; group: string; onOpen: () => void }) {
  const { f } = useFolioStrings();
  return (
    <section className="f-preview" key={idea.id}>
      <div className="f-preview__meta f-land">
        <span>{group}</span>
      </div>
      <span className="f-preview__title f-land" style={{ animationDelay: "30ms" }}>
        <Hl text={idea.title || f.untitled} q={q} />
      </span>
      {idea.note ? (
        <div className="f-preview__fields">
          <div className="f-land" style={{ animationDelay: "60ms" }}>
            <span className="f-small f-muted">{f.ideas.notePh}</span>
            <span className="f-preview__v">
              <Hl text={idea.note} q={q} />
            </span>
          </div>
        </div>
      ) : null}
      <div className="f-preview__acts f-land" style={{ animationDelay: "90ms" }}>
        <button type="button" className="f-btn f-inkb f-press" onClick={onOpen}>
          <Icon name="external" size={15} />
          {f.search.openIdea}
        </button>
      </div>
    </section>
  );
}

export function FolioSearch(props: TaskPageProps & { onOpenDay: (date: string) => void; onOpenIdea: (id: string) => void }) {
  const { f, lang } = useFolioStrings();
  const { wide, marks, offerUndo, purgeTask } = useFolio();
  const today = useToday();
  const { projects, tasks, nextProjects, nextIdeas, filters, onFiltersChange, onCreateTask, onUpdateTask, onDeleteTask, onOpenDay, onOpenIdea } = props;
  const [scope, setScope] = useState<Scope>("tasks");
  const [sort, setSort] = useState<Sort>("relevance");
  const [groupId, setGroupId] = useState("");
  const [selId, setSelId] = useState<string | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const [railOpen, setRailOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const q = filters.search.trim().toLowerCase();

  useLayoutEffect(() => {
    if (finePointer()) inputRef.current?.focus({ preventScroll: true });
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
      out.push({ kind: "task", id: task.id, task, score, day: toDateInput(task.start_date) });
    }
    return out;
  }, [tasks, q, projectName]);

  const ideaMatches = useMemo(() => {
    const out: IdeaHit[] = [];
    for (const idea of nextIdeas) {
      if (idea.deleted_at || !groupName(idea.next_project_id)) continue;
      const score = scoreOf(q, [
        [idea.title, 8],
        [idea.note, 3],
        [groupName(idea.next_project_id), 1]
      ]);
      if (q && score === 0) continue;
      out.push({ kind: "idea", id: idea.id, idea, score, day: idea.created_at.slice(0, 10) });
    }
    return out;
  }, [nextIdeas, q, groupName]);

  const taskHits = useMemo(() => {
    const kept = taskMatches.filter(({ task }) => {
      if (!matchesProjectFilter(filters.projectId, task.project_id)) return false;
      if (filters.status && String(getTaskProgress(task)) !== filters.status) return false;
      if (filters.priority && String(getTaskImportance(task)) !== filters.priority) return false;
      return true;
    });
    const recent = newestFirst(kept.map((h) => h.task));
    const order = new Map(recent.map((task, i) => [task.id, i]));
    return kept.sort((a, b) => (sort === "relevance" && q ? b.score - a.score : 0) || (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
  }, [taskMatches, filters.projectId, filters.status, filters.priority, sort, q]);

  const ideaHits = useMemo(() => {
    const kept = ideaMatches.filter(({ idea }) => !groupId || idea.next_project_id === groupId);
    return kept.sort((a, b) => (sort === "relevance" && q ? b.score - a.score : 0) || b.idea.created_at.localeCompare(a.idea.created_at));
  }, [ideaMatches, groupId, sort, q]);

  const hits: Hit[] = scope === "tasks" ? taskHits : ideaHits;
  const shown = hits.slice(0, limit);
  useEffect(() => setLimit(PAGE), [q, scope, filters.projectId, filters.status, filters.priority, groupId]);

  // The selection follows the results: the first one when the old one drops out.
  const sel = hits.find((h) => h.id === selId) ?? (wide ? hits[0] : undefined) ?? null;
  const selIndex = sel ? shown.findIndex((h) => h.id === sel.id) : -1;
  // On a wide screen the picked result carries the light; a new query or
  // filter brings it in with the list instead of sending it across.
  const glide = useSelectionGlide(
    wide && selIndex >= 0 && sel ? sel.id : null,
    () => (wide && selIndex >= 0 ? boxOf(listRef.current?.querySelector<HTMLElement>('.f-res[aria-current="true"]')) : null),
    `${scope}|${q}|${filters.projectId}|${filters.status}|${filters.priority}|${groupId}|${sort}`
  );

  /* ---------- rail counts (over the query's matches) ---------- */

  const count = <T,>(list: T[], pred: (item: T) => boolean) => list.reduce((n, item) => (pred(item) ? n + 1 : n), 0);
  const projectItems = [
    { id: "", label: f.search.anyProject, n: taskMatches.length, mark: "all" as MarkKind },
    ...projects.map((p) => ({ id: p.id, label: p.name, n: count(taskMatches, (h) => h.task.project_id === p.id), mark: markOf(p.id) })),
    { id: NO_PROJECT_FILTER, label: f.noProject, n: count(taskMatches, (h) => !h.task.project_id), mark: "none" as MarkKind }
  ];
  const impItems = [
    { id: "", label: lang === "zh" ? "全部" : "Any", n: taskMatches.length },
    ...([1, 2, 3, 4] as TaskImportance[]).map((i) => ({ id: String(i), label: f.imp[i], n: count(taskMatches, (h) => getTaskImportance(h.task) === i) }))
  ];
  const progressItems = [
    { id: "", label: lang === "zh" ? "全部" : "Any", n: taskMatches.length },
    ...[0, 25, 50, 75, 100].map((v) => ({ id: String(v), label: `${v}%`, n: count(taskMatches, (h) => getTaskProgress(h.task) === v) }))
  ];
  const groupItems = [
    { id: "", label: f.search.allGroups, n: ideaMatches.length },
    ...nextProjects.map((g) => ({ id: g.id, label: g.name, n: count(ideaMatches, (h) => h.idea.next_project_id === g.id) }))
  ];
  const anyFilter = scope === "tasks" ? Boolean(filters.projectId || filters.status || filters.priority) : Boolean(groupId);
  function clearFilters() {
    if (scope === "tasks") onFiltersChange({ projectId: "", status: "", priority: "" });
    else setGroupId("");
  }

  /* ---------- actions ---------- */

  function open(hit: Hit) {
    if (hit.kind === "task") onOpenDay(taskDay(hit.task));
    else onOpenIdea(hit.idea.id);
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

  // ⌘K returns to the field from anywhere on the page.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  function onListKey(event: React.KeyboardEvent) {
    const tag = (event.target as HTMLElement).tagName;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (tag === "BUTTON" && !(event.target as HTMLElement).dataset.hit) return;
      event.preventDefault();
      move(event.key === "ArrowDown" ? 1 : -1);
    } else if (event.key === "Enter" && sel && (tag === "INPUT" || (event.target as HTMLElement).dataset.hit)) {
      if (event.nativeEvent.isComposing) return;
      event.preventDefault();
      if (tag === "INPUT" && !wide) {
        (event.target as HTMLInputElement).blur();
        return;
      }
      open(sel);
    } else if (event.key === "Escape" && tag === "INPUT") {
      event.preventDefault();
      if (filters.search) onFiltersChange({ search: "" });
      else (event.target as HTMLInputElement).blur();
    }
  }

  /* ---------- pieces ---------- */

  const rail = (
    <aside className="f-rail" aria-label={f.search.filtersAria}>
      {scope === "tasks" ? (
        <>
          <RailGroup title={f.search.rail.project} items={projectItems} value={filters.projectId} onPick={(projectId) => onFiltersChange({ projectId })} />
          <RailGroup title={f.search.rail.importance} items={impItems} value={filters.priority} onPick={(priority) => onFiltersChange({ priority })} />
          <RailGroup title={f.search.rail.progress} items={progressItems} value={filters.status} onPick={(status) => onFiltersChange({ status })} />
        </>
      ) : (
        <RailGroup title={f.search.rail.group} items={groupItems} value={groupId} onPick={setGroupId} />
      )}
      {anyFilter ? (
        <button type="button" className="f-btn f-tb f-press f-tb--accent f-fadein" onClick={clearFilters}>
          {f.search.clearFilters}
        </button>
      ) : null}
    </aside>
  );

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
    ) : (
      <IdeaPreview idea={hit.idea} q={q} group={groupName(hit.idea.next_project_id)} onOpen={() => open(hit)} />
    );

  const results = (
    <div className="f-results f-glideHost" ref={listRef}>
      <span ref={glide.slabRef} className="f-glide" aria-hidden="true">
        <span ref={glide.blobRef} className="f-glide__blob">
          <span ref={glide.glowRef} className="f-glide__glow" />
        </span>
      </span>
      {shown.map((hit) => {
        const on = sel?.id === hit.id;
        const snippet =
          hit.kind === "task"
            ? (() => {
                const pairs: Array<[string, string, boolean]> = [
                  [f.row.output, worklogOutput(hit.task), false],
                  [f.row.blocker, worklogBlocker(hit.task), true],
                  [f.row.nextStep, hit.task.next_action ?? "", false],
                  [f.row.notes, hit.task.notes ?? "", false]
                ];
                return pairs.find(([, text]) => q && text.toLowerCase().includes(q)) ?? pairs.find(([, text]) => text) ?? null;
              })()
            : hit.idea.note
              ? ([f.ideas.notePh, hit.idea.note, false] as [string, string, boolean])
              : null;
        const pct = hit.kind === "task" ? getTaskProgress(hit.task) : 0;
        return (
          <div key={hit.id}>
            <button
              type="button"
              data-hit={hit.id}
              className="f-btn f-res"
              aria-current={on ? "true" : undefined}
              aria-expanded={wide ? undefined : on}
              onClick={() => (wide ? setSelId(hit.id) : setSelId(on ? null : hit.id))}
              onDoubleClick={() => open(hit)}
            >
              <span className="f-res__text">
                <span className="f-res__title" style={{ color: pct === 100 ? "var(--f-muted)" : undefined }}>
                  <Hl text={(hit.kind === "task" ? hit.task.title : hit.idea.title) || f.untitled} q={q} />
                </span>
                <span className="f-res__meta">
                  {hit.kind === "task" ? (
                    <>
                      <span className="f-row__proj">
                        <Mark kind={markOf(hit.task.project_id)} />
                        <span className="f-ellipsis">{projectName(hit.task.project_id)}</span>
                      </span>
                      <span>{formatDayLabel(taskDay(hit.task), lang)}</span>
                      <ImpLabel imp={getTaskImportance(hit.task)} />
                    </>
                  ) : (
                    <span>
                      {f.search.group} · {groupName(hit.idea.next_project_id)}
                    </span>
                  )}
                </span>
                {snippet ? (
                  <span className="f-res__snip">
                    <span style={{ color: snippet[2] ? "var(--f-accent)" : undefined }}>{snippet[0]} · </span>
                    <span style={{ color: snippet[2] ? "var(--f-accent)" : undefined }}>
                      <Hl text={snippet[1]} q={q} />
                    </span>
                  </span>
                ) : null}
              </span>
              {hit.kind === "task" ? (
                <span className="f-res__pct">
                  <MiniCells pct={pct} />
                  <span className="f-num f-small" style={{ color: pct === 100 ? "var(--f-muted)" : "var(--f-text)" }}>
                    {pct}%
                  </span>
                </span>
              ) : (
                <Icon name="external" size={15} className="f-muted" />
              )}
            </button>
            {!wide ? (
              <Fold open={on}>
                <div className="f-res__inline">{on ? preview(hit) : null}</div>
              </Fold>
            ) : null}
          </div>
        );
      })}
      {hits.length > shown.length ? (
        <button type="button" className="f-btn f-res__more f-press2" onClick={() => setLimit((n) => n + PAGE)}>
          {lang === "zh" ? `再显示 ${Math.min(PAGE, hits.length - shown.length)} 条` : `Show ${Math.min(PAGE, hits.length - shown.length)} more`}
        </button>
      ) : null}
      {hits.length === 0 ? <div className="f-results__none f-fadein">{q || anyFilter ? f.search.none : f.search.noneIdle}</div> : null}
    </div>
  );

  return (
    <main className="page-content f-page f-search" onKeyDown={onListKey}>
      <header className="f-head">
        <div className="f-head__text">
          <span className="f-eyebrow">{f.search.eyebrow}</span>
          <h1 className="f-h1">{f.nav.search}</h1>
        </div>
      </header>

      <div className="f-fbox">
        <Icon name="search" size={18} className="f-muted" />
        <input
          ref={inputRef}
          className="f-in f-fbox__in"
          type="search"
          enterKeyHint="search"
          autoComplete="off"
          value={filters.search}
          placeholder={scope === "tasks" ? f.search.placeholder : f.search.ideasPh}
          aria-label={scope === "tasks" ? f.search.placeholder : f.search.ideasPh}
          onChange={(event) => onFiltersChange({ search: event.target.value })}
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
          <span className="f-fbox__kbd" aria-hidden="true">
            <kbd>⌘</kbd>
            <kbd>K</kbd>
          </span>
        ) : null}
      </div>

      <div className="f-search__bar">
        <Seg
          ariaLabel={f.search.scopeAria}
          value={scope}
          itemWidth={wide ? 96 : 88}
          onChange={(value) => {
            setScope(value);
            setSelId(null);
          }}
          options={(["tasks", "ideas"] as Scope[]).map((id) => ({
            id,
            label: (
              <>
                {f.search.scope[id]}
                <span className="f-num f-seg__n">
                  <Odometer value={id === "tasks" ? taskHits.length : ideaHits.length} digits={1} />
                </span>
              </>
            )
          }))}
        />
        {wide ? <span className="f-small f-muted">{f.search.count(hits.length)}</span> : null}
        <span className="f-flex" />
        {!wide ? (
          <button type="button" className="f-btn f-tb f-press" aria-expanded={railOpen} onClick={() => setRailOpen((v) => !v)} style={{ color: anyFilter ? "var(--f-text)" : undefined }}>
            {f.search.filtersAria}
            {anyFilter ? <span className="f-dot f-dot--sm" style={{ background: "var(--f-accent)" }} /> : null}
            <Icon name="down" size={13} stroke={2} className="f-rot" />
          </button>
        ) : (
          <span className="f-small f-muted">{f.search.sort}</span>
        )}
        <UnderlineRadio
          ariaLabel={f.search.sort}
          value={sort}
          itemWidth={56}
          onChange={(value) => setSort(value as Sort)}
          options={(["relevance", "recent"] as Sort[]).map((id) => ({ id, label: f.search.sorts[id] }))}
        />
      </div>

      {wide ? (
        <div className="f-search__layout">
          {rail}
          <section className="f-search__list" aria-label={scope === "tasks" ? f.search.scope.tasks : f.search.scope.ideas}>
            {results}
            <div className="f-keys">
              <span>
                <kbd>↑</kbd> <kbd>↓</kbd> {f.search.keysPick}
              </span>
              <span>
                <kbd>{f.today.enter}</kbd> {f.search.keysOpen}
              </span>
              <span>
                <kbd>esc</kbd> {f.search.keysClear}
              </span>
              <span>
                <kbd>⌘</kbd> <kbd>K</kbd> {f.search.keysFocus}
              </span>
            </div>
          </section>
          <aside className="f-search__preview" aria-label={f.search.previewAria}>
            {preview(sel)}
          </aside>
        </div>
      ) : (
        <>
          <Fold open={railOpen}>
            <div className="f-search__railPhone">{rail}</div>
          </Fold>
          {results}
        </>
      )}
    </main>
  );
}
