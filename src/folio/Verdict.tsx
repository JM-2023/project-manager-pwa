import { getTaskImportance, getTaskProgress, importanceWeight, worklogBlocker } from "../lib/progress";
import { useFolioPalette } from "../lib/skin";
import type { Task } from "../lib/types";
import type { FolioStrings } from "./strings";

/** A sentence that may name one thing; a long name gives way, never the words around it. */
export interface VerdictText {
  before: string;
  name?: string;
  after?: string;
}

/**
 * Soft Glass says it in words first: one line over the evidence, computed
 * from the tasks in view, that names what the numbers beside it can't (which
 * task is stuck, what is left). Spectrum lets the numbers speak.
 */
export function Verdict({ text }: { text: VerdictText | null }) {
  const glass = useFolioPalette() === "glass";
  if (!glass || !text) return null;
  return (
    <h2 key={`${text.before}|${text.name ?? ""}|${text.after ?? ""}`} className={`f-verdict f-fadein${text.before === "「" ? " is-quoted" : ""}`}>
      <span>{text.before}</span>
      {text.name ? <span className="f-ellipsis">{text.name}</span> : null}
      {text.after ? <span>{text.after}</span> : null}
    </h2>
  );
}

/**
 * What a list of tasks comes down to: what is stuck, else the core work
 * left, else what is left. A list with tasks always has a sentence, so the
 * line's place is never empty and nothing under it moves.
 */
export function taskVerdict(tasks: Task[], f: FolioStrings, untitled: string): VerdictText | null {
  if (tasks.length === 0) return null;
  const v = f.verdict;
  const open = tasks.filter((task) => getTaskProgress(task) < 100);
  if (open.length === 0) return { before: v.allDone };
  const name = (task: Task) => task.title.trim() || untitled;
  const heaviest = (list: Task[]) =>
    list.reduce((top, task) => (importanceWeight(getTaskImportance(task)) > importanceWeight(getTaskImportance(top)) ? task : top));
  const stuck = open.filter((task) => worklogBlocker(task));
  if (stuck.length > 0) return { before: v.open, name: name(heaviest(stuck)), after: v.stuck(stuck.length) };
  const core = tasks.filter((task) => getTaskImportance(task) === 1);
  const coreOpen = core.filter((task) => getTaskProgress(task) < 100);
  if (coreOpen.length === 1) return { before: v.lastCore, name: name(coreOpen[0]), after: v.close };
  if (coreOpen.length > 1) return { before: v.coreLeft(coreOpen.length) };
  if (core.length > 0) return { before: v.coreDone };
  return { before: v.left(open.length) };
}
