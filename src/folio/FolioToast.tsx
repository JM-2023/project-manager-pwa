import { useEffect, useRef, useState } from "react";
import type { UndoNotice } from "../components/UndoToast";
import { useI18n } from "../lib/i18n";
import { Icon } from "./Icon";

const UNDO_MS = 5000;
/** After the pointer leaves a held bar it gives the reader a little longer. */
const RELEASE_MS = 2500;

function isEditable(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT";
}

/**
 * Folio's undo bar: an ink slab with the message and one Undo. No countdown
 * line — it waits five seconds, holds while the pointer, a finger or the
 * focus is on it, and gives 2.5 s more after it is let go. A newer notice
 * replaces it (the bar springs in again). ⌘Z takes it back from anywhere
 * but a text field.
 */
export function FolioToast({
  notice,
  hidden,
  onUndo,
  onExpire
}: {
  notice: UndoNotice | null;
  hidden: boolean;
  onUndo: () => void;
  onExpire: (id: number) => void;
}) {
  const { m } = useI18n();
  const [shown, setShown] = useState<UndoNotice | null>(notice);
  const [leaving, setLeaving] = useState(false);
  const [spin, setSpin] = useState(false);
  const [held, setHeld] = useState(false);
  const live = notice !== null && !hidden;
  if (notice && notice !== shown) {
    setShown(notice);
    setLeaving(false);
    setSpin(false);
  }
  const expireRef = useRef(onExpire);
  expireRef.current = onExpire;
  const undoRef = useRef(onUndo);
  undoRef.current = onUndo;

  // Leave with an exit animation when the notice goes (expired, undone, replaced by nothing).
  useEffect(() => {
    if (live || !shown) return;
    setLeaving(true);
    const timer = window.setTimeout(() => {
      setShown(null);
      setLeaving(false);
    }, 260);
    return () => window.clearTimeout(timer);
  }, [live, shown]);

  const id = notice?.id ?? null;
  const remaining = useRef(UNDO_MS);
  const wasHeld = useRef(false);
  useEffect(() => {
    remaining.current = UNDO_MS;
    wasHeld.current = false;
  }, [id]);
  useEffect(() => {
    if (id === null || held || hidden) {
      if (held) wasHeld.current = true;
      return;
    }
    if (wasHeld.current) remaining.current = Math.max(remaining.current, RELEASE_MS);
    const started = performance.now();
    const timer = window.setTimeout(() => expireRef.current(id), remaining.current);
    return () => {
      window.clearTimeout(timer);
      remaining.current = Math.max(0, remaining.current - (performance.now() - started));
    };
  }, [id, held, hidden]);

  useEffect(() => {
    if (id === null) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key.toLowerCase() !== "z" || event.shiftKey || event.altKey || !(event.metaKey || event.ctrlKey)) return;
      if (isEditable(event.target)) return;
      event.preventDefault();
      undo();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  function undo() {
    if (spin) return;
    setSpin(true);
    // The arrow turns back once, then the change is taken back.
    window.setTimeout(() => undoRef.current(), 200);
  }

  if (!shown) return null;
  return (
    <div
      key={shown.id}
      className={`f-toast${leaving ? " is-leaving" : ""}`}
      role="status"
      aria-live="polite"
      data-f-layer=""
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setHeld(false);
      }}
    >
      <span className="f-toast__text">{shown.message}</span>
      <button type="button" className="f-btn f-toast__undo" onClick={undo} disabled={leaving}>
        <Icon name="undo" size={15} stroke={2} className={spin ? "is-spinning" : undefined} />
        {m.undo.action}
      </button>
    </div>
  );
}
