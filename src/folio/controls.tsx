import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { Icon, type IconName } from "./Icon";
import { Mark, type MarkKind } from "./progressParts";

/* ---------- layers: one dismiss per tap, one per Escape ----------
 * A menu, a popover or a sheet registers itself while open. A tap on empty
 * space or an Escape closes the topmost thing only: an expanded row under
 * an open menu stays expanded when the tap just closes the menu. */

let openLayers = 0;
let layersAtPointerDown = 0;
if (typeof window !== "undefined") {
  window.addEventListener("pointerdown", () => (layersAtPointerDown = openLayers), true);
}

export function useLayer(open: boolean): void {
  useEffect(() => {
    if (!open) return;
    openLayers += 1;
    return () => {
      openLayers -= 1;
    };
  }, [open]);
}

/** Something above the page (a menu, a dialog) is open, or was when this tap began. */
export function layerBusy(): boolean {
  return openLayers > 0 || layersAtPointerDown > 0 || Boolean(document.querySelector("dialog[open]"));
}

function insideKeep(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (!target.isConnected) return true;
  return Boolean(target.closest("[data-f-layer], dialog, .f-toast"));
}

/**
 * Close an expanded thing when the tap lands outside it, or on Escape —
 * not only through its own collapse button. The click (not the press) is
 * what counts, so a tap on another row's control still lands on that
 * control before this row folds away.
 */
export function useDismiss(active: boolean, refs: Array<RefObject<Element | null>>, onDismiss: () => void, options: { escape?: boolean } = {}) {
  const dismissRef = useRef(onDismiss);
  dismissRef.current = onDismiss;
  const refsRef = useRef(refs);
  refsRef.current = refs;
  const escape = options.escape ?? true;
  useEffect(() => {
    if (!active) return;
    function onClick(event: MouseEvent) {
      if (layerBusy() || insideKeep(event.target)) return;
      const target = event.target as Node | null;
      if (refsRef.current.some((ref) => ref.current && target && ref.current.contains(target))) return;
      dismissRef.current();
    }
    function onKey(event: KeyboardEvent) {
      if (!escape || event.key !== "Escape" || openLayers > 0 || document.querySelector("dialog[open]")) return;
      dismissRef.current();
    }
    // Armed a tick later, so the click that opened it doesn't close it.
    const timer = window.setTimeout(() => {
      document.addEventListener("click", onClick);
      document.addEventListener("keydown", onKey);
    }, 0);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("click", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [active, escape]);
}

/* ---------- menu ---------- */

export interface MenuItem {
  label: string;
  /** Hangs in the gutter before the label, in its meaning's colour. */
  icon?: IconName;
  hint?: string;
  /** A keyboard shortcut; hidden where there is no keyboard to press it. */
  keys?: string;
  danger?: boolean;
  strong?: boolean;
  separatorBefore?: boolean;
  mark?: MarkKind;
  checked?: boolean;
  /** Stay open after choosing (a two-step confirm). */
  keepOpen?: boolean;
  onSelect: () => void;
}

export function Menu({
  anchor,
  items,
  label,
  width = 212,
  align = "end",
  onClose
}: {
  anchor: HTMLElement | null;
  items: MenuItem[];
  label: string;
  width?: number;
  align?: "start" | "end";
  onClose: () => void;
}) {
  useLayer(true);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ x: number; y: number; up: boolean } | null>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  // An item can change its words while the menu is open (Delete → Confirm
  // Delete, with what goes along): the menu may widen, so it is placed again.
  const words = items.map((item) => `${item.label} ${item.hint ?? ""}`).join("|");

  useLayoutEffect(() => {
    function place() {
      if (!anchor || !menuRef.current) return;
      const r = anchor.getBoundingClientRect();
      const h = menuRef.current.offsetHeight;
      // At least `width`, wider when a language needs it (no clipped labels).
      const w = menuRef.current.offsetWidth;
      const vw = document.documentElement.clientWidth;
      const vh = window.innerHeight;
      let x = align === "end" ? r.right - w : r.left;
      x = Math.max(8, Math.min(vw - w - 8, x));
      const up = r.bottom + 6 + h > vh - 8 && r.top - 6 - h > 8;
      const y = up ? r.top - 6 - h : r.bottom + 6;
      setPos({ x, y, up });
    }
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [anchor, align, width, words]);

  useEffect(() => {
    menuRef.current?.focus({ preventScroll: true });
    function onDown(event: PointerEvent) {
      const t = event.target as Node;
      if (menuRef.current?.contains(t) || anchor?.contains(t)) return;
      closeRef.current();
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        closeRef.current();
        anchor?.focus({ preventScroll: true });
      }
    }
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("keydown", onKey);
    };
  }, [anchor]);

  function onMenuKey(event: ReactKeyboardEvent) {
    const buttons = Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>("[role=menuitem], [role=menuitemradio]") ?? []);
    if (!buttons.length) return;
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const n = event.key === "ArrowDown" ? (i + 1) % buttons.length : (i - 1 + buttons.length) % buttons.length;
      buttons[i < 0 ? (event.key === "ArrowDown" ? 0 : buttons.length - 1) : n].focus();
    } else if (event.key === "Tab") {
      closeRef.current();
    }
  }

  // Icons and marks hang in a gutter of their own, so every label starts on
  // one line whether or not its item has one.
  const gutter = items.some((item) => item.icon || item.mark);
  let n = 0;
  return createPortal(
    <div
      ref={menuRef}
      className={`f-menu${gutter ? " has-gutter" : ""}`}
      role="menu"
      aria-label={label}
      tabIndex={-1}
      data-f-layer=""
      onKeyDown={onMenuKey}
      style={{
        minWidth: width,
        left: pos?.x ?? -9999,
        top: pos?.y ?? 0,
        transformOrigin: `${align === "end" ? "100%" : "0"} ${pos?.up ? "100%" : "0"}`,
        visibility: pos ? "visible" : "hidden"
      }}
    >
      {items.map((item, index) => {
        const delay = n++ * 18;
        return (
          <div key={index}>
            {item.separatorBefore ? <div className="f-menu__sep" /> : null}
            <button
              type="button"
              role={item.checked !== undefined ? "menuitemradio" : "menuitem"}
              aria-checked={item.checked !== undefined ? item.checked : undefined}
              className={`f-btn f-menu__item${item.danger ? " is-danger" : ""}${item.strong ? " is-strong" : ""}`}
              style={{ animationDelay: `${delay}ms` }}
              onClick={() => {
                item.onSelect();
                if (!item.keepOpen) closeRef.current();
              }}
            >
              {gutter ? (
                <span className="f-menu__lead" aria-hidden="true">
                  {item.icon ? <Icon name={item.icon} size={16} stroke={1.8} /> : item.mark ? <Mark kind={item.mark} size={10} /> : null}
                </span>
              ) : null}
              <span className="f-menu__label">{item.label}</span>
              {item.checked ? (
                <span className="f-menu__check" aria-label="✓">
                  <Icon name="check" size={15} stroke={2.1} />
                </span>
              ) : item.hint ? (
                <span className="f-menu__hint">{item.hint}</span>
              ) : item.keys ? (
                <kbd className="f-menu__hint f-menu__keys">{item.keys}</kbd>
              ) : null}
            </button>
          </div>
        );
      })}
    </div>,
    document.body
  );
}

/* ---------- segmented control: padding 4, thumb r4 ---------- */

export function Seg<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  itemWidth
}: {
  options: Array<{ id: T; label: ReactNode }>;
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
  itemWidth?: number;
}) {
  const index = Math.max(0, options.findIndex((option) => option.id === value));
  return (
    <div
      className="f-seg"
      role="radiogroup"
      aria-label={ariaLabel}
      // Equal columns, each at least itemWidth and as wide as the widest label
      // (an English label can outgrow the width set for Chinese).
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(${itemWidth ? `${itemWidth}px` : "0"}, 1fr))` }}
    >
      <span
        className="f-seg__thumb"
        aria-hidden="true"
        style={{ width: `calc((100% - 8px) / ${options.length})`, transform: `translateX(${index * 100}%)` }}
      />
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          role="radio"
          aria-checked={option.id === value}
          className="f-btn"
          onClick={() => onChange(option.id)}
        >
          {typeof option.label === "string" ? <BoldSafe text={option.label} /> : option.label}
        </button>
      ))}
    </div>
  );
}

/** A label that is always as wide as its bold self, so picking an option
 *  (which bolds it) doesn't nudge its neighbours. */
function BoldSafe({ text }: { text: string }) {
  return (
    <span className="f-boldsafe" data-label={text}>
      {text}
    </span>
  );
}

/* ---------- radio row with a sliding underline (importance, sort) ---------- */

export function UnderlineRadio<T extends string | number>({
  options,
  value,
  onChange,
  ariaLabel,
  itemWidth = 44
}: {
  options: Array<{ id: T; label: string }>;
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
  /** The narrowest an option gets; longer labels (English) widen theirs. */
  itemWidth?: number;
}) {
  const index = Math.max(0, options.findIndex((option) => option.id === value));
  const rootRef = useRef<HTMLDivElement | null>(null);
  const barRef = useRef<HTMLSpanElement | null>(null);
  const indexRef = useRef(index);
  indexRef.current = index;
  const placedAt = useRef(-1);
  // The bar sits under the picked option's measured box, so options can be as
  // wide as their labels need. It springs over only when the pick changes; a
  // first placement or a resize just puts it there.
  const place = () => {
    const bar = barRef.current;
    const option = rootRef.current?.querySelectorAll<HTMLElement>('[role="radio"]')[indexRef.current];
    if (!bar || !option) return;
    const glide = placedAt.current !== -1 && placedAt.current !== indexRef.current;
    placedAt.current = indexRef.current;
    const to = `translateX(${option.offsetLeft + (option.offsetWidth - 24) / 2}px)`;
    // Soft Glass draws the bar as a pill as wide as the option (glass.css).
    bar.style.setProperty("--w", `${option.offsetWidth}px`);
    if (bar.style.transform === to) return;
    if (!glide) bar.style.transition = "none";
    bar.style.transform = to;
    if (!glide) {
      void bar.offsetWidth;
      bar.style.transition = "";
    }
  };
  useLayoutEffect(place);
  useEffect(() => {
    const root = rootRef.current;
    if (!root || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => place());
    ro.observe(root);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div ref={rootRef} className="f-uradio" role="radiogroup" aria-label={ariaLabel}>
      <span ref={barRef} className="f-uradio__bar" aria-hidden="true" />
      {options.map((option) => (
        <button
          key={String(option.id)}
          type="button"
          role="radio"
          aria-checked={option.id === value}
          className="f-btn"
          style={{ minWidth: itemWidth }}
          onClick={() => onChange(option.id)}
        >
          <BoldSafe text={option.label} />
        </button>
      ))}
    </div>
  );
}

/* ---------- a fold that springs open/closed via grid rows ---------- */

export function Fold({ open, children, className }: { open: boolean; children: ReactNode; className?: string }) {
  // What it held stays in it while it shuts: emptied at once, it would snap.
  const held = useRef(children);
  if (open || children) held.current = children;
  return (
    <div className={`f-fold${className ? ` ${className}` : ""}`} style={{ gridTemplateRows: open ? "1fr" : "0fr" }} aria-hidden={open ? undefined : true}>
      <div style={{ visibility: open ? "visible" : "hidden", transition: `visibility 0s linear ${open ? 0 : 380}ms` }}>{held.current}</div>
    </div>
  );
}

export function useMedia(query: string): boolean {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const update = () => setMatches(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, [query]);
  return matches;
}

/** Wide enough for the sidebar layout. */
export const useWide = () => useMedia("(min-width: 900px)");

/** A phone's width: one column, a finger, and room for one thing at a time. */
export const useSmall = () => useMedia("(max-width: 639px)");

/** Room for a page's whole summary, and for a list beside what it opens. */
export const ROOMY = "(min-width: 1200px)";
export const useRoomy = () => useMedia(ROOMY);

export const prefersReducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
