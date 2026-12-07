import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { addDays, todayDate, toDateInput } from "../lib/dates";
import {
  getTaskImportance,
  getTaskProgress,
  importancePriority,
  parseTaskExtra,
  progressStatus,
  stringifyTaskExtra,
  worklogBlocker,
  worklogOutput,
  type TaskImportance,
  type TaskProgress
} from "../lib/progress";
import type { Task } from "../lib/types";

export type UpdateTask = (task: Task, changes: Partial<Task>) => void;

export function progressChanges(task: Task, value: TaskProgress): Partial<Task> {
  const extra = parseTaskExtra(task);
  extra.progress_percent = value;
  const status = progressStatus(value);
  return {
    status,
    completed_at: status === "done" ? (task.completed_at ?? new Date().toISOString()) : null,
    extra_json: stringifyTaskExtra(extra)
  };
}

export function importanceChanges(task: Task, value: TaskImportance): Partial<Task> {
  const extra = parseTaskExtra(task);
  extra.importance = value;
  return { priority: importancePriority(value), extra_json: stringifyTaskExtra(extra) };
}

/** Where "done" goes back to when it's taken off: the step it was at, else 75%. */
const lastOpenProgress = new Map<string, TaskProgress>();

export function toggleDoneChanges(task: Task): Partial<Task> {
  const pct = getTaskProgress(task);
  if (pct === 100) {
    const back = lastOpenProgress.get(task.id);
    return progressChanges(task, back !== undefined && back < 100 ? back : 75);
  }
  lastOpenProgress.set(task.id, pct);
  return progressChanges(task, 100);
}

export function rememberOpenProgress(task: Task, next: TaskProgress) {
  const pct = getTaskProgress(task);
  if (next === 100 && pct < 100) lastOpenProgress.set(task.id, pct);
}

export function taskDay(task: Task): string {
  return toDateInput(task.start_date) || todayDate();
}

export function copyInput(task: Task, date: string): Partial<Task> & { title: string } {
  return {
    title: task.title,
    project_id: task.project_id ?? null,
    description: task.description ?? null,
    status: task.status,
    priority: task.priority,
    due_date: task.due_date ?? null,
    start_date: date,
    next_action: task.next_action ?? null,
    notes: task.notes ?? null,
    source: "app",
    external_key: null,
    extra_json: task.extra_json ?? null
  };
}

export function shiftedDay(task: Task, offset: number): string {
  return addDays(taskDay(task), offset);
}

export function doneTime(task: Task): string {
  if (!task.completed_at) return "";
  const d = new Date(task.completed_at);
  if (Number.isNaN(d.getTime())) return "";
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/* ---------- drafts: type freely, saved on leave or after a pause ---------- */

const flushers = new Set<() => void>();
function flushAll() {
  for (const flush of flushers) flush();
}
function onHidden() {
  if (document.visibilityState === "hidden") flushAll();
}
function registerFlusher(flush: () => void) {
  if (flushers.size === 0) {
    document.addEventListener("visibilitychange", onHidden);
    window.addEventListener("pagehide", flushAll);
  }
  flushers.add(flush);
  return () => {
    flushers.delete(flush);
    if (flushers.size === 0) {
      document.removeEventListener("visibilitychange", onHidden);
      window.removeEventListener("pagehide", flushAll);
    }
  };
}

export type DraftKey = "title" | "output" | "blocker" | "next" | "notes";

function fieldsOf(task: Task): Record<DraftKey, string> {
  return {
    title: task.title,
    output: worklogOutput(task),
    blocker: worklogBlocker(task),
    next: task.next_action ?? "",
    notes: task.notes ?? ""
  };
}

/**
 * Local copies of a task's text fields. A field the user hasn't touched
 * follows the task as it changes underneath (sync, another tab); a touched
 * one is written back on blur, after 1.2 s without typing, or when the page
 * hides — never per keystroke.
 */
export function useTaskDrafts(task: Task, onUpdate: UpdateTask, frozen = false) {
  const [drafts, setDrafts] = useState(() => fieldsOf(task));
  const prev = useRef(task);
  const frozenRef = useRef(frozen);
  frozenRef.current = frozen;

  useLayoutEffect(() => {
    const before = fieldsOf(prev.current);
    const after = fieldsOf(task);
    prev.current = task;
    setDrafts((current) => {
      const next = { ...current };
      (Object.keys(after) as DraftKey[]).forEach((key) => {
        if (current[key] === before[key]) next[key] = after[key];
      });
      return next;
    });
  }, [task]);

  const draftsRef = useRef(drafts);
  draftsRef.current = drafts;
  const taskRef = useRef(task);
  taskRef.current = task;
  const updateRef = useRef(onUpdate);
  updateRef.current = onUpdate;

  const commit = useCallback(() => {
    if (frozenRef.current) return;
    const t = taskRef.current;
    const d = draftsRef.current;
    const now = fieldsOf(t);
    const changes: Partial<Task> = {};
    const extra = parseTaskExtra(t);
    if (d.title.trim() !== t.title) changes.title = d.title.trim();
    if (d.output !== now.output) extra.daily_output = d.output || undefined;
    if (d.blocker !== now.blocker) extra.blocker = d.blocker || undefined;
    if (d.next !== now.next) changes.next_action = d.next || null;
    if (d.notes !== now.notes) changes.notes = d.notes || null;
    const nextExtra = stringifyTaskExtra(extra);
    if (nextExtra !== (t.extra_json ?? null)) changes.extra_json = nextExtra;
    if (Object.keys(changes).length > 0) updateRef.current(t, changes);
  }, []);

  const dirty = (Object.keys(drafts) as DraftKey[]).some((key) =>
    key === "title" ? drafts.title.trim() !== task.title : drafts[key] !== fieldsOf(task)[key]
  );
  useEffect(() => {
    if (!dirty || frozen) return;
    const timer = window.setTimeout(commit, 1200);
    return () => window.clearTimeout(timer);
  }, [drafts, dirty, frozen, commit]);

  useEffect(() => registerFlusher(commit), [commit]);

  const set = useCallback((key: DraftKey, value: string) => setDrafts((current) => ({ ...current, [key]: value })), []);
  return { drafts, set, commit };
}

export { getTaskImportance, getTaskProgress };
