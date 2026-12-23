import { hue, OUTPUT, pageHue } from "./hue";
import { flushSync } from "react-dom";
import { memo, useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type MutableRefObject, type PointerEvent as ReactPointerEvent, type TextareaHTMLAttributes } from "react";
import { formatDayLabel } from "../lib/dates";
import { useSpringDisclosure } from "../lib/disclosure";
import { getTaskImportance, getTaskProgress, type TaskImportance, type TaskProgress } from "../lib/progress";
import type { Project, Task } from "../lib/types";
import { Menu, UnderlineRadio, type MenuItem } from "./controls";
import { Icon } from "./Icon";
import { Odometer } from "./Odometer";
import { Cells, ImpLabel, Mark, Ring, doneDelay, useChangeToken, useProgressChange, type MarkKind } from "./progressParts";
import { useFolioStrings } from "./strings";
import { doneTime, importanceChanges, progressChanges, rememberOpenProgress, taskDay, toggleDoneChanges, useTaskDrafts, type DraftKey, type UpdateTask } from "./taskOps";

export interface RowContext {
  projects: Project[];
  marks: Map<string, MarkKind>;
  /** A phone's width: the open row asks for one thing at a time. */
  small: boolean;
  showDate: boolean;
  /** The list is grouped by importance (or by project): the group's heading
   *  names it, so the row's meta leaves it out. */
  hideImp?: boolean;
  hideProject?: boolean;
  /** A mouse over the row (null when it leaves): the page lifts the row's
   *  stretch of its ruler. */
  onPointRow?: (id: string | null) => void;
  onUpdate: UpdateTask;
  onDelete: (task: Task) => void;
  onMove: (task: Task, offset: number) => void;
  onCopy: (task: Task, offset: number) => void;
  onPreview?: (task: Task, value: TaskProgress | null) => void;
}

export function useProjectLookup(projects: Project[], marks: Map<string, MarkKind>) {
  const { f } = useFolioStrings();
  return (projectId: string | null | undefined): { name: string; mark: MarkKind } => {
    const name = projectId ? projects.find((project) => project.id === projectId)?.name : undefined;
    return name === undefined ? { name: f.noProject, mark: "none" } : { name, mark: marks.get(projectId!) ?? "ink" };
  };
}

/* ---------- a text field: a small label over the words; no rule at rest,
   and an ink line drawn from where you pressed while you write ---------- */

/** As tall as its words. */
export function AutoText({ fieldRef, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement> & { fieldRef?: MutableRefObject<HTMLInputElement | HTMLTextAreaElement | null> }) {
  const own = useRef<HTMLTextAreaElement | null>(null);
  const ref = (fieldRef as MutableRefObject<HTMLTextAreaElement | null> | undefined) ?? own;
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${el.scrollHeight}px`;
  }, [props.value]);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    let width = -1;
    const ro = new ResizeObserver(() => {
      if (el.clientWidth === width) return;
      width = el.clientWidth;
      el.style.height = "0px";
      el.style.height = `${el.scrollHeight}px`;
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return <textarea rows={1} {...props} ref={ref} />;
}

function Field({
  name,
  label,
  value,
  accent,
  placeholder,
  arriving,
  onChange,
  onCommit
}: {
  name: DraftKey;
  label: string;
  value: string;
  accent?: boolean;
  placeholder?: string;
  /** Just asked for (its "+" was tapped). */
  arriving?: boolean;
  onChange: (value: string) => void;
  onCommit: () => void;
}) {
  const [focus, setFocus] = useState(false);
  const [ox, setOx] = useState(0);
  const downX = useRef<number | null>(null);
  return (
    <label
      className={arriving ? "f-fld f-fadein" : "f-fld"}
      data-field={name}
      onPointerDown={(event) => {
        const r = event.currentTarget.getBoundingClientRect();
        downX.current = event.clientX - r.left;
      }}
    >
      <span className="f-fld__label" style={{ color: accent && value ? "var(--f-accent)" : focus ? "var(--f-text)" : "var(--f-muted)" }}>
        {label}
      </span>
      <AutoText
        value={value}
        placeholder={placeholder ?? "—"}
        onChange={(event) => onChange(event.target.value)}
        onFocus={(event) => {
          setOx(downX.current ?? event.currentTarget.offsetWidth / 2);
          downX.current = null;
          setFocus(true);
        }}
        onBlur={() => {
          setFocus(false);
          onCommit();
        }}
      />
      <span
        className="f-fld__ul"
        aria-hidden="true"
        style={{
          background: accent ? "var(--f-accent)" : pageHue("var(--f-ink)"),
          transform: `scaleX(${focus ? 1 : 0})`,
          transformOrigin: `${Math.round(ox)}px 50%`
        }}
      />
    </label>
  );
}

/* ---------- the row ---------- */

export type RowMenu = "more" | "project" | "imp";

export interface TaskRowProps {
  task: Task;
  ctx: RowContext;
  expanded: boolean;
  hovered?: boolean;
  /** A row that is folding out (moved away or deleted): it no longer edits. */
  leaving?: boolean;
  autoFocusTitle?: boolean;
  flashToken?: number;
  onToggleExpand: (task: Task) => void;
  onCollapse: () => void;
  onFocusRow: (task: Task, dir: 1 | -1) => void;
  rowRef: (task: Task, el: HTMLElement | null) => void;
  /** Overflow menu control from the list, so only one is open at a time. */
  menuOpen: boolean;
  onMenu: (task: Task | null, kind?: RowMenu, anchor?: HTMLElement | null) => void;
  menuKind?: RowMenu;
  menuAnchor?: HTMLElement | null;
}

function TaskRowImpl({
  task,
  ctx,
  expanded,
  hovered,
  leaving,
  autoFocusTitle,
  flashToken,
  onToggleExpand,
  onCollapse,
  onFocusRow,
  rowRef,
  menuOpen,
  menuKind,
  menuAnchor,
  onMenu
}: TaskRowProps) {
  const { f, lang } = useFolioStrings();
  const pct = getTaskProgress(task);
  const imp = getTaskImportance(task);
  const change = useProgressChange(pct);
  const impToken = useChangeToken(imp);
  const done = pct === 100;
  const dd = doneDelay(change);
  const lookup = useProjectLookup(ctx.projects, ctx.marks);
  const project = lookup(task.project_id);
  const { drafts, set, commit } = useTaskDrafts(task, ctx.onUpdate, leaving);
  const titleRef = useRef<HTMLTextAreaElement | null>(null);
  const moreRef = useRef<HTMLButtonElement | null>(null);
  const projRef = useRef<HTMLButtonElement | null>(null);
  const elRef = useRef<HTMLDivElement | null>(null);
  // One ref callback for the row's life: an inline one is detached and
  // attached again on every commit, which leaves the spring without its
  // block while the commit that closes the row is laid out.
  const taskRef = useRef(task);
  taskRef.current = task;
  const setRowEl = useCallback(
    (el: HTMLDivElement | null) => {
      elRef.current = el;
      rowRef(taskRef.current, el);
    },
    [rowRef]
  );
  const panelRef = useRef<HTMLDivElement | null>(null);
  const snipRef = useRef<HTMLDivElement | null>(null);
  const detailId = useId();
  // Open and close run on the app's one spring (lib/disclosure): the
  // detail's height, the snippet folding away, the plane, the columns and
  // the detail's parts (CSS, from --disclose), and the page's scroll. A
  // close from the row itself (Collapse, Enter) brings its top back into
  // view; a close by a tap elsewhere leaves the page with that tap.
  const selfClose = useRef(false);
  const [followShut] = useState(() => () => {
    const self = selfClose.current;
    selfClose.current = false;
    return self;
  });
  // The whole title's height, for the row to unroll it to (.f-row__ttl).
  // Written ahead of the disclosure, which measures where the row will land.
  useLayoutEffect(() => {
    const field = titleRef.current;
    if (!expanded || !field) return;
    const fit = () => {
      field.style.height = "0px";
      const h = field.scrollHeight;
      field.style.height = `${h}px`;
      elRef.current?.style.setProperty("--h", `${h}px`);
    };
    fit();
    if (typeof ResizeObserver === "undefined") return;
    let width = field.clientWidth;
    const ro = new ResizeObserver(() => {
      if (field.clientWidth === width) return;
      width = field.clientWidth;
      fit();
    });
    ro.observe(field);
    return () => ro.disconnect();
  }, [expanded, drafts.title]);
  const disclosure = useSpringDisclosure(expanded, { block: elRef, panel: panelRef, fold: snipRef }, { followShut });
  // A title is shown whole while the row is open: it stays wrapped until the
  // row has shut, so its lines roll back up.
  const unrolled = useRef(false);
  if (expanded) unrolled.current = true;
  else if (!disclosure.mounted) unrolled.current = false;
  function warmDetail(event: ReactPointerEvent<HTMLElement>) {
    if (event.isPrimary && event.button === 0) disclosure.warm();
  }
  function closeFromRow() {
    selfClose.current = true;
    commit();
    onCollapse();
    elRef.current?.focus({ preventScroll: true });
  }

  // A new task opens with its title field focused.
  useEffect(() => {
    if (!expanded || !autoFocusTitle) return;
    const timer = window.setTimeout(() => titleRef.current?.focus({ preventScroll: false }), 80);
    return () => window.clearTimeout(timer);
  }, [expanded, autoFocusTitle]);

  // Folding shut saves what was typed.
  const wasExpanded = useRef(expanded);
  useEffect(() => {
    if (wasExpanded.current && !expanded) commit();
    wasExpanded.current = expanded;
  }, [expanded, commit]);

  // On a phone an open row shows what has been written; an empty field is a
  // small "+", and tapping it brings the field with the cursor in it. The
  // field has to be there within the tap, or iOS keeps its keyboard down.
  // A field once shown stays until the row has shut, even emptied.
  const [asked, setAsked] = useState<ReadonlySet<DraftKey>>(NO_FIELDS);
  const kept = useRef(new Set<DraftKey>());
  if (!disclosure.mounted) {
    kept.current.clear();
    if (asked.size) setAsked(NO_FIELDS);
  }
  function askField(key: DraftKey) {
    flushSync(() => setAsked((current) => new Set(current).add(key)));
    panelRef.current?.querySelector<HTMLTextAreaElement>(`[data-field="${key}"] textarea`)?.focus();
  }

  function setProgress(value: TaskProgress) {
    if (value === pct) return;
    rememberOpenProgress(task, value);
    ctx.onUpdate(task, progressChanges(task, value));
  }
  function toggleDone() {
    ctx.onUpdate(task, toggleDoneChanges(task));
  }
  function setImportance(value: TaskImportance) {
    if (value === imp) return;
    ctx.onUpdate(task, importanceChanges(task, value));
  }

  function onKey(event: KeyboardEvent<HTMLDivElement>) {
    const target = event.target as HTMLElement;
    const tag = target.tagName;
    const k = event.key;
    if (tag === "INPUT" || tag === "TEXTAREA") {
      if (k === "Enter" && !event.nativeEvent.isComposing && (tag === "INPUT" || target === titleRef.current || event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        (target as HTMLInputElement).blur();
        elRef.current?.focus({ preventScroll: true });
      } else if (k === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        (target as HTMLInputElement).blur();
        elRef.current?.focus({ preventScroll: true });
      }
      return;
    }
    if (tag === "BUTTON" && (k === " " || k === "Enter")) return;
    if (event.altKey) return;
    if (k.length === 1 && k >= "0" && k <= "4" && !event.metaKey && !event.ctrlKey) {
      event.preventDefault();
      setProgress((Number(k) * 25) as TaskProgress);
    } else if (k === " ") {
      event.preventDefault();
      toggleDone();
    } else if (k === "Enter") {
      event.preventDefault();
      if (expanded) selfClose.current = true;
      onToggleExpand(task);
    } else if ((event.metaKey || event.ctrlKey) && (k === "ArrowRight" || k === "ArrowLeft")) {
      event.preventDefault();
      ctx.onMove(task, k === "ArrowRight" ? 1 : -1);
    } else if (k === "ArrowDown" || k === "ArrowUp") {
      event.preventDefault();
      onFocusRow(task, k === "ArrowDown" ? 1 : -1);
    } else if (k === "Backspace" || k === "Delete") {
      event.preventDefault();
      ctx.onDelete(task);
    }
  }

  const titleText = drafts.title.trim() || task.title || f.untitled;
  const titleColor = done ? "var(--f-muted)" : task.title ? "var(--f-text)" : "var(--f-muted)";
  // Only while a change runs: a title at rest needs no style of its own.
  const strikeDelay = done && change ? { transitionDelay: `${dd + 260}ms` } : undefined;
  const output = drafts.output;
  const blocker = drafts.blocker;
  const stamp = done ? doneTime(task) : "";
  const dayLabel = formatDayLabel(taskDay(task), lang);

  const meta = (
    <span className="f-row__meta">
      {ctx.hideImp ? null : <ImpLabel imp={imp} token={impToken} />}
      {ctx.hideProject ? null : (
        <span className="f-row__proj">
          <Mark kind={project.mark} />
          <span className="f-ellipsis">{project.name}</span>
        </span>
      )}
      {ctx.showDate ? <span>{dayLabel}</span> : null}
      {!expanded && task.notes ? (
        <span className="f-row__note" title={task.notes}>
          <Icon name="note" size={13} />
          {f.row.note}
        </span>
      ) : null}
    </span>
  );

  // Built when the menu opens: a page holds a hundred rows and one menu.
  const moreItems = (): MenuItem[] => [
    { label: f.row.copyPrev, icon: "copy", onSelect: () => ctx.onCopy(task, -1) },
    { label: f.row.copyNext, icon: "copy", onSelect: () => ctx.onCopy(task, 1) },
    { label: f.row.movePrev, icon: "movePrev", keys: "⌘←", separatorBefore: true, onSelect: () => ctx.onMove(task, -1) },
    { label: f.row.moveNext, icon: "moveNext", keys: "⌘→", onSelect: () => ctx.onMove(task, 1) },
    { label: f.row.delete, icon: "trash", keys: "⌫", danger: true, separatorBefore: true, onSelect: () => ctx.onDelete(task) }
  ];
  const projectItems = (): MenuItem[] => [
    ...ctx.projects.map((p) => ({
      label: p.name,
      mark: ctx.marks.get(p.id) ?? ("ink" as MarkKind),
      checked: p.id === task.project_id,
      onSelect: () => {
        if (p.id !== task.project_id) ctx.onUpdate(task, { project_id: p.id });
      }
    })),
    {
      label: f.noProject,
      mark: "none" as MarkKind,
      checked: !task.project_id,
      separatorBefore: ctx.projects.length > 0,
      onSelect: () => {
        if (task.project_id) ctx.onUpdate(task, { project_id: null });
      }
    }
  ];

  const impItems = (): MenuItem[] =>
    ([1, 2, 3, 4] as TaskImportance[]).map((i) => ({ label: f.imp[i], checked: i === imp, onSelect: () => setImportance(i) }));

  const pctNumber = (
    <span className={done || pct === 0 ? "f-row__pct f-num is-quiet" : "f-row__pct f-num"} aria-hidden="true">
      <Odometer value={pct} digits={1} />
      <span className="f-row__pctUnit">%</span>
    </span>
  );

  const projectPick = (
    <button
      ref={projRef}
      type="button"
      className="f-btn f-tb f-prop__pick"
      aria-haspopup="menu"
      aria-expanded={menuOpen && menuKind === "project"}
      onClick={() => (menuOpen && menuKind === "project" ? onMenu(null) : onMenu(task, "project", projRef.current))}
    >
      <Mark kind={project.mark} />
      <span className="f-prop__name">{project.name}</span>
      <Icon name="down" size={13} stroke={2} className="f-muted" />
    </button>
  );
  const datePick = (
    <label className="f-date">
      <span>{dayLabel}</span>
      <Icon name="down" size={13} stroke={2} className="f-muted" />
      <input
        type="date"
        value={taskDay(task)}
        aria-label={f.row.date}
        onChange={(event) => {
          if (event.target.value && event.target.value !== taskDay(task)) ctx.onUpdate(task, { start_date: event.target.value });
        }}
      />
    </label>
  );
  const fields: Array<[DraftKey, string]> = [
    ["output", f.row.output],
    ["blocker", f.row.blocker],
    ["next", f.row.nextStep],
    ["notes", f.row.notes]
  ];
  for (const [key] of fields) if (drafts[key].trim() || asked.has(key)) kept.current.add(key);
  const unasked = fields.filter(([key]) => !kept.current.has(key));

  // What came of the day and what is in the way, under the title: they fold
  // away as the fields that hold them open.
  const hasSnippet = Boolean(output.trim() || blocker.trim());

  return (
    <div
      ref={setRowEl}
      className={`f-row${expanded ? " is-open" : ""}${hovered ? " is-hover" : ""}`}
      tabIndex={0}
      role="group"
      aria-label={f.row.rowAria(task.title || f.untitled, pct)}
      onKeyDown={onKey}
      onPointerEnter={ctx.onPointRow ? (event) => event.pointerType === "mouse" && ctx.onPointRow?.(task.id) : undefined}
      onPointerLeave={ctx.onPointRow ? (event) => event.pointerType === "mouse" && ctx.onPointRow?.(null) : undefined}
      data-task-id={task.id}
      style={flashToken ? { animation: `f-flash${flashToken % 2 ? "A" : "B"} 1400ms ease-out 200ms` } : undefined}
    >
      <div className="f-row__main">
        <Ring pct={pct} change={change} onToggle={toggleDone} />

        <div className="f-row__title">
          {expanded ? (
            <div className="f-row__titleOpen">
              <div className="f-row__ttl">
                <textarea
                  ref={titleRef}
                  className="f-ttl-in"
                  rows={1}
                  style={{ color: titleColor }}
                  value={drafts.title}
                  placeholder={f.row.placeholder}
                  aria-label={f.row.titleAria}
                  // One line of words, however many lines it takes to show them.
                  onChange={(event) => set("title", event.target.value.replace(/\s*\n\s*/g, " "))}
                  onBlur={commit}
                />
              </div>
              {meta}
            </div>
          ) : (
            <button
              type="button"
              className="f-btn f-row__titleBtn"
              aria-expanded={false}
              aria-controls={disclosure.mounted ? detailId : undefined}
              onPointerDown={warmDetail}
              onPointerCancel={disclosure.cool}
              onClick={() => onToggleExpand(task)}
            >
              <span className={unrolled.current ? "f-row__ttl" : "f-row__ttlShut"}>
                <span className={`f-row__titleText${done ? " is-done" : task.title ? "" : " is-blank"}`} style={strikeDelay}>
                  {titleText}
                  <span className="f-row__strike" aria-hidden="true" style={strikeDelay} />
                </span>
              </span>
              {meta}
            </button>
          )}
          {hasSnippet ? (
            <div ref={snipRef} className="f-row__snip" onClick={expanded ? undefined : () => onToggleExpand(task)}>
              <span className="f-row__snippet">
                {output.trim() ? (
                  <span className="f-row__sn">
                    <span className="f-dot f-dot--out" />
                    <span className="f-ellipsis">
                      {f.row.outShort} · {output}
                    </span>
                  </span>
                ) : null}
                {blocker.trim() ? (
                  <span className="f-row__sn f-accent">
                    <span className="f-dot" />
                    <span className="f-ellipsis">
                      {f.row.blockShort} · {blocker}
                    </span>
                  </span>
                ) : null}
              </span>
            </div>
          ) : null}
        </div>

        <div className="f-row__progress">
          <Cells pct={pct} change={change} onPick={setProgress} onPreview={(v) => ctx.onPreview?.(task, v)} />
          {pctNumber}
        </div>
        <span className="f-row__pctOnly">{pctNumber}</span>

        <div className="f-row__tools">
          <button type="button" className="f-btn f-tool" aria-label={f.row.moveNext} title={f.row.moveNext} onClick={() => ctx.onMove(task, 1)}>
            <Icon name="moveNext" size={17} stroke={1.8} />
          </button>
          <button
            ref={moreRef}
            type="button"
            className="f-btn f-tool"
            aria-label={f.row.actions}
            aria-haspopup="menu"
            aria-expanded={menuOpen && menuKind === "more"}
            onClick={() => (menuOpen && menuKind === "more" ? onMenu(null) : onMenu(task, "more", moreRef.current))}
          >
            <Icon name="more" size={17} />
          </button>
        </div>
      </div>

      {disclosure.mounted ? (
        <div ref={panelRef} id={detailId} className="f-row__more">
          <div className="f-row__detail">
            {ctx.small ? (
              <div className="f-row__quick f-row__part">
                <div className="f-prop__cells">
                  <Cells pct={pct} change={change} onPick={setProgress} />
                </div>
                <div className="f-row__picks">
                  <button
                    type="button"
                    className="f-btn f-tb f-prop__pick"
                    aria-haspopup="menu"
                    aria-label={`${f.row.importance} ${f.imp[imp]}`}
                    aria-expanded={menuOpen && menuKind === "imp"}
                    onClick={(event) => (menuOpen && menuKind === "imp" ? onMenu(null) : onMenu(task, "imp", event.currentTarget))}
                  >
                    <ImpLabel imp={imp} token={impToken} />
                    <Icon name="down" size={13} stroke={2} className="f-muted" />
                  </button>
                  {projectPick}
                  {datePick}
                </div>
              </div>
            ) : (
              <div className="f-row__props f-row__part">
                <div className="f-prop f-prop--progress">
                  <span className="f-lab">{f.row.progress}</span>
                  <div className="f-prop__cells">
                    <Cells pct={pct} change={change} onPick={setProgress} />
                  </div>
                </div>
                <div className="f-prop f-prop--imp">
                  <span className="f-lab">{f.row.importance}</span>
                  <UnderlineRadio
                    ariaLabel={f.row.importance}
                    value={imp}
                    itemWidth={0}
                    onChange={(value) => setImportance(value as TaskImportance)}
                    options={([1, 2, 3, 4] as TaskImportance[]).map((i) => ({ id: i, label: f.imp[i] }))}
                  />
                </div>
                <div className="f-prop">
                  <span className="f-lab">{f.row.project}</span>
                  {projectPick}
                </div>
                <div className="f-prop">
                  <span className="f-lab">{f.row.date}</span>
                  {datePick}
                </div>
              </div>
            )}

            <div className="f-row__fields f-row__part">
              {fields
                .filter(([key]) => !ctx.small || kept.current.has(key))
                .map(([key, label]) => (
                  <Field
                    key={key}
                    name={key}
                    label={label}
                    value={drafts[key]}
                    accent={key === "blocker"}
                    placeholder={key === "blocker" ? f.row.blockerPh : undefined}
                    arriving={asked.has(key)}
                    onChange={(value) => set(key, value)}
                    onCommit={commit}
                  />
                ))}
              {ctx.small && unasked.length ? (
                <div className="f-row__ask">
                  {unasked.map(([key, label]) => (
                    <button key={key} type="button" className="f-btn f-tb f-press" aria-label={label} onClick={() => askField(key)}>
                      <Icon name="plus" size={14} stroke={2.2} />
                      {f.row.add[key as keyof typeof f.row.add]}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>

            <div className="f-row__foot f-row__part">
              <button type="button" className="f-btn f-tb f-press f-row__copy" onClick={() => ctx.onCopy(task, 1)}>
                <Icon name="copy" size={16} stroke={1.8} />
                {f.row.copyNext}
              </button>
              <button type="button" className="f-btn f-tb f-press" onClick={() => ctx.onMove(task, 1)}>
                <Icon name="moveNext" size={16} stroke={1.8} />
                {f.row.moveNext}
              </button>
              <button
                type="button"
                className="f-btn f-tb f-press f-row__footMore"
                aria-label={f.row.actions}
                aria-haspopup="menu"
                onClick={(event) => (menuOpen && menuKind === "more" ? onMenu(null) : onMenu(task, "more", event.currentTarget))}
              >
                <Icon name="more" size={16} />
              </button>
              <span className="f-flex" />
              {stamp ? <span className="f-row__stamp">{f.row.doneAt(stamp)}</span> : null}
              <button type="button" className="f-btn f-tb f-press" onClick={closeFromRow}>
                {f.row.collapse}
                <Icon name="up" size={14} stroke={2} />
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {menuOpen && menuAnchor ? (
        <Menu
          anchor={menuAnchor}
          label={menuKind === "project" ? f.row.project : menuKind === "imp" ? f.row.importance : f.row.actions}
          items={menuKind === "project" ? projectItems() : menuKind === "imp" ? impItems() : moreItems()}
          width={menuKind === "project" ? 196 : menuKind === "imp" ? 148 : 212}
          align={menuKind === "more" ? "end" : "start"}
          onClose={() => onMenu(null)}
        />
      ) : null}
    </div>
  );
}

const NO_FIELDS: ReadonlySet<DraftKey> = new Set();

export const TaskRow = memo(TaskRowImpl);
