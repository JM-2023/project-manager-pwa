import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, type ReactNode } from "react";
import type { Task } from "../lib/types";
import { useDismiss } from "./controls";
import { TaskRow, type RowContext } from "./TaskRow";

/**
 * One list's row state: which row is open (one at a time), which row's menu
 * is open, and where each row element is. An open row folds shut on a tap
 * anywhere outside it, on Escape, or from its own Collapse.
 */
export function useRowController(order: string[]) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ id: string; kind: "more" | "project"; anchor: HTMLElement | null } | null>(null);
  const rowEls = useRef(new Map<string, HTMLElement>());
  const orderRef = useRef(order);
  orderRef.current = order;
  const expandedRef = useRef(expandedId);
  expandedRef.current = expandedId;

  const openRow = useMemo(
    () => ({
      get current() {
        return expandedRef.current ? rowEls.current.get(expandedRef.current) ?? null : null;
      }
    }),
    []
  );
  // A row opened by a click outside the open one (Add Task, with another
  // task open) must not be shut again by that same click on its way to
  // the document.
  const justOpened = useRef(false);
  const markOpened = useCallback(() => {
    justOpened.current = true;
    window.setTimeout(() => {
      justOpened.current = false;
    }, 0);
  }, []);
  useDismiss(expandedId !== null, [openRow], () => {
    if (!justOpened.current) setExpandedId(null);
  });
  const openOrShut = useCallback(
    (id: string | null) => {
      if (id) markOpened();
      setExpandedId(id);
    },
    [markOpened]
  );

  // A row that leaves the list (moved, deleted) takes its open state along.
  useEffect(() => {
    if (expandedId && !order.includes(expandedId)) setExpandedId(null);
    if (menu && !order.includes(menu.id)) setMenu(null);
  }, [order, expandedId, menu]);

  const toggleExpand = useCallback(
    (task: Task) => {
      setMenu(null);
      if (expandedRef.current !== task.id) markOpened();
      setExpandedId((current) => (current === task.id ? null : task.id));
    },
    [markOpened]
  );
  const collapse = useCallback(() => setExpandedId(null), []);
  const focusRow = useCallback((task: Task, dir: 1 | -1) => {
    const ids = orderRef.current;
    const next = ids[ids.indexOf(task.id) + dir];
    if (next) rowEls.current.get(next)?.focus();
  }, []);
  const rowRef = useCallback((task: Task, el: HTMLElement | null) => {
    if (el) rowEls.current.set(task.id, el);
    else rowEls.current.delete(task.id);
  }, []);
  const onMenu = useCallback((task: Task | null, kind?: "more" | "project", anchor?: HTMLElement | null) => {
    setMenu(task ? { id: task.id, kind: kind ?? "more", anchor: anchor ?? null } : null);
  }, []);

  // A page that shows the rows in another order than it passed (grouped)
  // sets orderRef to what is on screen, so ↑ / ↓ walk the rows as seen.
  return { expandedId, setExpandedId: openOrShut, menu, rowEls, orderRef, toggleExpand, collapse, focusRow, rowRef, onMenu };
}

export type RowController = ReturnType<typeof useRowController>;

/* ---------- a flat list (one day) whose rows fold in and out ---------- */

interface Slot {
  id: string;
  task: Task;
}

const LEAVE_MS = 400;

export function TaskList({
  tasks,
  ctx,
  controller,
  hoverId,
  autoFocusId,
  flash,
  leaveDir
}: {
  tasks: Task[];
  ctx: RowContext;
  controller: RowController;
  hoverId?: string | null;
  autoFocusId?: string | null;
  flash?: Map<string, number>;
  /** Which way each departing row slides out: +1 right (later day), −1 left, −0.6 a delete. */
  leaveDir: Map<string, number>;
}) {
  const slotsRef = useRef<Slot[] | null>(null);
  const goneAt = useRef(new Map<string, number>());
  const [, tick] = useReducer((x: number) => x + 1, 0);
  const live = new Map(tasks.map((task) => [task.id, task]));

  // Keep each row in its place while the day is on screen: new rows join at
  // the end, departing rows stay (folding out) until their exit is over.
  if (!slotsRef.current) {
    slotsRef.current = tasks.map((task) => ({ id: task.id, task }));
  } else {
    const known = new Set(slotsRef.current.map((slot) => slot.id));
    slotsRef.current = slotsRef.current
      .map((slot) => (live.has(slot.id) ? { id: slot.id, task: live.get(slot.id)! } : slot))
      .concat(tasks.filter((task) => !known.has(task.id)).map((task) => ({ id: task.id, task })));
  }
  const slots = slotsRef.current;
  const now = performance.now();
  for (const slot of slots) {
    if (live.has(slot.id)) goneAt.current.delete(slot.id);
    else if (!goneAt.current.has(slot.id)) goneAt.current.set(slot.id, now);
  }

  // Drop rows whose exit has finished.
  useEffect(() => {
    if (goneAt.current.size === 0) return;
    const timer = window.setTimeout(() => {
      const cutoff = performance.now() - LEAVE_MS + 20;
      const before = slotsRef.current?.length ?? 0;
      slotsRef.current = (slotsRef.current ?? []).filter((slot) => {
        const at = goneAt.current.get(slot.id);
        if (at !== undefined && at <= cutoff) {
          goneAt.current.delete(slot.id);
          return false;
        }
        return true;
      });
      if ((slotsRef.current?.length ?? 0) !== before) tick();
    }, LEAVE_MS);
    return () => window.clearTimeout(timer);
  });

  // New rows mount shut and open on the next frame.
  const [opening, setOpening] = useState<Set<string>>(() => new Set());
  const seen = useRef(new Set(tasks.map((task) => task.id)));
  useLayoutEffect(() => {
    const fresh = tasks.filter((task) => !seen.current.has(task.id)).map((task) => task.id);
    tasks.forEach((task) => seen.current.add(task.id));
    if (fresh.length === 0) return;
    setOpening((current) => new Set([...current, ...fresh]));
    // Not tied to this effect's cleanup: the list re-renders (a new array)
    // right after, and the opening must still happen. A timer backs up the
    // frames, which a background tab doesn't run.
    let done = false;
    const release = () => {
      if (done) return;
      done = true;
      setOpening((current) => {
        const next = new Set(current);
        fresh.forEach((id) => next.delete(id));
        return next;
      });
    };
    requestAnimationFrame(() => requestAnimationFrame(release));
    window.setTimeout(release, 120);
  }, [tasks]);

  return (
    <div className="f-list">
      {slots.map((slot) => {
        const gone = !live.has(slot.id);
        const enter = opening.has(slot.id);
        const shut = gone || enter;
        const off = gone ? leaveDir.get(slot.id) ?? 0 : 0;
        return (
          <div
            key={slot.id}
            className="f-slot"
            style={{
              gridTemplateRows: shut ? "0fr" : "1fr",
              opacity: shut ? 0 : 1,
              transform: `translateX(${Math.round(off * 28)}px)`,
              visibility: gone ? "hidden" : "visible",
              transitionDelay: gone ? `0ms, 0ms, 0ms, ${LEAVE_MS - 20}ms` : "0ms",
              pointerEvents: gone ? "none" : undefined
            }}
          >
            <div className="f-slot__in" style={{ overflow: shut ? "hidden" : "visible" }}>
              <TaskRow
                task={slot.task}
                ctx={ctx}
                expanded={!gone && controller.expandedId === slot.id}
                hovered={hoverId === slot.id}
                leaving={gone}
                autoFocusTitle={autoFocusId === slot.id}
                flashToken={flash?.get(slot.id)}
                onToggleExpand={controller.toggleExpand}
                onCollapse={controller.collapse}
                onFocusRow={controller.focusRow}
                rowRef={controller.rowRef}
                menuOpen={!gone && controller.menu?.id === slot.id}
                menuKind={controller.menu?.id === slot.id ? controller.menu.kind : undefined}
                menuAnchor={controller.menu?.id === slot.id ? controller.menu.anchor : undefined}
                onMenu={controller.onMenu}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

/* ---------- a worklog: rows grouped by day, newest first ---------- */

export interface TaskGroup {
  key: string;
  label: ReactNode;
  sub?: ReactNode;
  tasks: Task[];
}

export function GroupedTaskList({
  groups,
  ctx,
  controller,
  flash,
  hoverId,
  footer
}: {
  groups: TaskGroup[];
  ctx: RowContext;
  controller: RowController;
  flash?: Map<string, number>;
  hoverId?: string | null;
  footer?: ReactNode;
}) {
  return (
    <div className="f-list">
      {groups.map((group) => (
        <div key={group.key} className="f-group">
          <div className="f-group__head">
            <span className="f-group__label">{group.label}</span>
            {group.sub ? <span>{group.sub}</span> : null}
          </div>
          <div className="f-group__rows">
            {group.tasks.map((task) => (
              <TaskRow
                key={task.id}
                task={task}
                ctx={ctx}
                expanded={controller.expandedId === task.id}
                hovered={hoverId === task.id}
                flashToken={flash?.get(task.id)}
                onToggleExpand={controller.toggleExpand}
                onCollapse={controller.collapse}
                onFocusRow={controller.focusRow}
                rowRef={controller.rowRef}
                menuOpen={controller.menu?.id === task.id}
                menuKind={controller.menu?.id === task.id ? controller.menu.kind : undefined}
                menuAnchor={controller.menu?.id === task.id ? controller.menu.anchor : undefined}
                onMenu={controller.onMenu}
              />
            ))}
          </div>
        </div>
      ))}
      {footer}
    </div>
  );
}
