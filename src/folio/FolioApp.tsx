import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { isCalendarTask, taskRecordDate } from "../lib/calendarStats";
import { formatDayLabel, weekdayShort } from "../lib/dates";
import { getTaskProgress } from "../lib/progress";
import { useToday } from "../lib/useToday";
import type { NextIdea, Task } from "../lib/types";
import type { TaskPageProps } from "../pages/pageProps";
import type { SyncStatus, TabId } from "../state/appStore";
import { FolioContext, type FolioShared } from "./context";
import { prefersReducedMotion, ROOMY, useLayer, useWide } from "./controls";
import { FolioNav } from "./FolioNav";
import { FolioToast, type UndoNotice } from "./FolioToast";
import { Icon } from "./Icon";
import { Logo } from "./Logo";
import { buildMarkMap } from "./progressParts";
import { useFolioStrings } from "./strings";
import { FolioToday } from "./TodayPage";
import { FolioProjects } from "./ProjectsPage";
import { FolioCalendar } from "./CalendarPage";
import { FolioIdeas, type HeldIdeaDelete } from "./IdeasPage";
import { FolioSearchOverlay } from "./SearchPage";
import { usePresence } from "../lib/usePresence";
import { FolioSettings, type FolioSettingsProps } from "./SettingsPage";

export interface FolioAppProps {
  tab: TabId;
  /**
   * A nav pick (a reselect goes to the page's start). `leftAt` is where the old page was scrolled when the
   * window itself can't say (the phone page is pinned while the drawer is out). `atTop` forgets where the
   * new tab was left: what it is about to show is something else.
   */
  onNav: (tab: TabId, leftAt?: number, atTop?: boolean) => void;
  /** Where a tab was left, so the drawer can bring the page back there. */
  rememberedScroll: (tab: TabId) => number;
  pageProps: TaskPageProps;
  selectedDate: string | null;
  onDateChange: (date: string) => void;
  onOpenDay: (date: string) => void;
  projectTaskCounts: Map<string, number>;
  initialIdeaId: string | null;
  onOpenIdea: (id: string) => void;
  settings: FolioSettingsProps;
  undoNotice: UndoNotice | null;
  typing: boolean;
  onUndo: () => void;
  onExpireUndo: (id: number) => void;
  offerUndo: (message: string, undo: () => void, settle?: () => void) => void;
  purgeTask: (task: Task) => void;
  status: { online: boolean; pendingCount: number; syncStatus: SyncStatus; error: string | null; conflicts: number };
  onSync: () => void;
}

/* ---------- the status line: only when something needs a look ---------- */

type StatusKind = "error" | "conflict" | "offline" | "pending" | null;

/** A state has to hold a moment before it shows, so a routine sync never flickers. */
function useSettled<T>(value: T, delay: number, immediate: (value: T) => boolean): T {
  const [shown, setShown] = useState(value);
  useEffect(() => {
    if (Object.is(value, shown)) return;
    if (immediate(value)) {
      setShown(value);
      return;
    }
    const timer = window.setTimeout(() => setShown(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, shown, delay, immediate]);
  return shown;
}

const showAtOnce = (kind: StatusKind) => kind === null || kind === "error" || kind === "conflict";

interface StatusNote {
  kind: Exclude<StatusKind, null>;
  syncing: boolean;
  text: string;
}

function useStatusNote(status: FolioAppProps["status"]): StatusNote | null {
  const { f } = useFolioStrings();
  const offline = !status.online || status.syncStatus === "offline";
  const raw: StatusKind = status.error || status.syncStatus === "error"
    ? "error"
    : status.conflicts > 0
      ? "conflict"
      : offline
        ? "offline"
        : status.pendingCount > 0
          ? "pending"
          : null;
  const kind = useSettled(raw, raw === "offline" ? 700 : 1600, showAtOnce);
  if (!kind) return null;
  const syncing = status.syncStatus === "syncing" || status.syncStatus === "loading";
  const text =
    kind === "error"
      ? f.status.error
      : kind === "conflict"
        ? f.status.conflict(status.conflicts)
        : kind === "offline"
          ? f.status.offline(status.pendingCount)
          : syncing
            ? f.status.syncing
            : f.status.pending(status.pendingCount);
  return { kind, syncing, text };
}

function StatusLine({ note, onSync, onOpenSettings }: { note: StatusNote | null; onSync: () => void; onOpenSettings: () => void }) {
  if (!note) return null;
  const { kind, syncing, text } = note;
  const accent = kind !== "pending";
  const action = kind === "error" || kind === "conflict" ? onOpenSettings : kind === "pending" ? onSync : undefined;
  const body = (
    <>
      {kind === "pending" && syncing ? (
        <Icon name="sync" size={13} stroke={2} className="f-spin" />
      ) : (
        <span className={`f-status__dot${kind === "offline" ? " is-ring" : ""}`} />
      )}
      <span>{text}</span>
    </>
  );
  return action ? (
    <button type="button" className={`f-btn f-status f-fadein${accent ? " is-accent" : ""}`} role="status" onClick={action}>
      {body}
    </button>
  ) : (
    <span className={`f-status f-fadein${accent ? " is-accent" : ""}`} role="status">
      {body}
    </span>
  );
}

/* ---------- the phone drawer: the page lifts aside, the nav is beneath ---------- */

const OPEN_MS = 560;
const CLOSE_MS = 460;
const LIFT = 90;
const SLIVER = 72;
/** The lifted page tips toward you at its free (left) edge, as a sheet does when picked up by it. */
const TILT = 7;
const PERSPECTIVE = 1200;

/** How far the page has gone under the top bar, 0 to 1 in steps of .05 (so a long scroll re-renders nothing). */
function underTop(y: number): number {
  return Math.min(20, Math.max(0, Math.ceil((y - 4) / 3))) / 20;
}

function useDrawer() {
  const [open, setOpen] = useState(false);
  // The page is pinned (position: fixed) while it is lifted aside or on its
  // way back, holding the spot it was scrolled to.
  const [pinned, setPinned] = useState(false);
  const savedY = useRef(0);
  const restoreY = useRef<number | null>(null);
  const closeTimer = useRef(0);

  const show = useCallback(() => {
    window.clearTimeout(closeTimer.current);
    if (!pinned) savedY.current = window.scrollY;
    setPinned(true);
    setOpen(true);
  }, [pinned]);

  const hide = useCallback((options: { toY?: number } = {}) => {
    if (options.toY !== undefined) savedY.current = options.toY;
    setOpen(false);
    window.clearTimeout(closeTimer.current);
    closeTimer.current = window.setTimeout(
      () => {
        restoreY.current = savedY.current;
        setPinned(false);
      },
      prefersReducedMotion() ? 200 : CLOSE_MS + 20
    );
  }, []);

  useLayoutEffect(() => {
    if (pinned || restoreY.current === null) return;
    window.scrollTo({ top: restoreY.current, behavior: "instant" });
    restoreY.current = null;
  }, [pinned]);

  useEffect(() => () => window.clearTimeout(closeTimer.current), []);
  return { open, pinned, savedY, show, hide };
}

/* ---------- the shell ---------- */

/**
 * The same values with every function given one identity for the app's life,
 * always running the latest version. The app makes its handlers afresh on each
 * render; passed on as they are, every row of every list would draw itself
 * again whenever anything at all changed.
 */
function useSteadyHandlers<T extends object>(values: T): T {
  const latest = useRef(values);
  latest.current = values;
  const [steady] = useState(() => {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(values)) {
      if (typeof value === "function") out[key] = (...args: unknown[]) => (latest.current as Record<string, (...a: unknown[]) => unknown>)[key](...args);
    }
    return out as Partial<T>;
  });
  return { ...values, ...steady };
}

export function FolioApp(incoming: FolioAppProps) {
  const steadyPage = useSteadyHandlers(incoming.pageProps);
  const props = { ...useSteadyHandlers(incoming), pageProps: steadyPage };
  const { f, lang } = useFolioStrings();
  const wide = useWide();
  const today = useToday();
  const { tab, onNav, pageProps, status, onSync } = props;
  const navRoot = useRef<HTMLDivElement | null>(null);

  // Ideas leave the board at once on delete; the delete itself lands when
  // its undo lapses (the same hold-back as tasks).
  const [hiddenIdeas, setHiddenIdeas] = useState<ReadonlySet<string>>(() => new Set());
  const nextIdeas = useMemo(
    () => (hiddenIdeas.size ? pageProps.nextIdeas.filter((idea) => !hiddenIdeas.has(idea.id)) : pageProps.nextIdeas),
    [pageProps.nextIdeas, hiddenIdeas]
  );
  const ideasRef = useRef(pageProps.nextIdeas);
  ideasRef.current = pageProps.nextIdeas;
  const { offerUndo } = props;
  // Taking back a copy or a promote deletes the new task as it is now (it may
  // have been edited since), not as it was made.
  const tasksRef = useRef(pageProps.tasks);
  tasksRef.current = pageProps.tasks;
  const rawPurge = props.purgeTask;
  const purgeTask = useCallback(
    (task: Task) => {
      const live = tasksRef.current.find((candidate) => candidate.id === task.id);
      if (live) rawPurge(live);
    },
    [rawPurge]
  );
  const deleteIdeaHeld = useCallback(
    (idea: NextIdea, message: string, alsoUndo?: () => void) => {
      const hide = (on: boolean) =>
        setHiddenIdeas((current) => {
          const next = new Set(current);
          if (on) next.add(idea.id);
          else next.delete(idea.id);
          return next;
        });
      hide(true);
      offerUndo(
        message,
        () => {
          hide(false);
          alsoUndo?.();
        },
        () => {
          const live = ideasRef.current.find((candidate) => candidate.id === idea.id);
          if (live && !live.deleted_at) pageProps.onDeleteNextIdea(live);
          hide(false);
        }
      );
    },
    [offerUndo, pageProps]
  );

  const marks = useMemo(() => buildMarkMap(pageProps.projects, pageProps.archivedProjects), [pageProps.projects, pageProps.archivedProjects]);
  const [topSlot, setTopSlot] = useState<HTMLElement | null>(null);
  const shared: FolioShared = useMemo(
    () => ({
      wide,
      topSlot: wide ? null : topSlot,
      marks,
      offerUndo,
      purgeTask,
      navEl: (id: TabId) =>
        navRoot.current?.querySelectorAll<HTMLElement>(".f-nav__item")[["today", "projects", "calendar", "next", "search", "settings"].indexOf(id)] ?? null
    }),
    [wide, topSlot, marks, offerUndo, purgeTask]
  );
  const note = useStatusNote(status);

  const counts = useMemo(() => {
    let todayOpen = 0;
    for (const task of pageProps.tasks) {
      if (isCalendarTask(task) && taskRecordDate(task) === today && getTaskProgress(task) < 100) todayOpen += 1;
    }
    return { today: todayOpen, projects: pageProps.projects.length, next: nextIdeas.length } as Partial<Record<TabId, number>>;
  }, [pageProps.tasks, pageProps.projects.length, nextIdeas.length, today]);

  const drawer = useDrawer();
  useLayer(!wide && drawer.open);
  const drawerOpen = !wide && drawer.open;

  // Wide again (a rotated tablet, a resized window): the drawer has no place.
  useEffect(() => {
    if (wide && drawer.pinned) drawer.hide();
  }, [wide, drawer]);

  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      drawer.hide();
      // The page can take focus again once it is no longer inert.
      requestAnimationFrame(() => document.querySelector<HTMLElement>(".f-topbar__menu")?.focus({ preventScroll: true }));
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [drawerOpen, drawer]);

  const pickTimer = useRef(0);
  useEffect(() => () => window.clearTimeout(pickTimer.current), []);
  function pickFromDrawer(id: TabId) {
    window.clearTimeout(pickTimer.current);
    if (id === tab) {
      // Inside one project, Projects means the list of them.
      const out = id === "projects" && stepOut();
      drawer.hide(out ? { toY: 0 } : {});
      return;
    }
    // Search comes up at once, in the same tap, so a phone raises its keyboard.
    if (id === "search") {
      drawer.hide();
      setSearchOpen(true);
      return;
    }
    // The pill lands first; the page comes back with the new tab a beat later.
    pickTimer.current = window.setTimeout(
      () => {
        // The swap runs first (it may forget the new tab's spot), then the
        // page comes back where that tab was left.
        onNav(id, drawer.savedY.current);
        drawer.hide({ toY: props.rememberedScroll(id) });
      },
      prefersReducedMotion() ? 0 : 340
    );
  }

  /* ---------- search: a layer over whatever page is open ---------- */

  const [searchOpen, setSearchOpen] = useState(false);
  const search = usePresence(searchOpen, 400);
  // ⌘K opens it from anywhere and closes it again.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "k" || event.altKey || event.shiftKey) return;
      if (document.querySelector("dialog[open]")) return;
      event.preventDefault();
      setSearchOpen((open) => !open);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  // The tab itself is no longer a page (an old link, a stale state): its layer instead.
  useEffect(() => {
    if (tab !== "search") return;
    onNav("today");
    setSearchOpen(true);
  }, [tab, onNav]);
  const { onFiltersChange } = pageProps;
  const projectRef = useRef(pageProps.filters.projectId);
  projectRef.current = pageProps.filters.projectId;
  /** Where a project fills the page (no room beside the list): back to the list. False when there is nothing to leave. */
  const stepOut = useCallback(() => {
    if (!projectRef.current || window.matchMedia(ROOMY).matches) return false;
    onFiltersChange({ projectId: "" });
    return true;
  }, [onFiltersChange]);
  const nav = useCallback(
    (id: TabId) => {
      if (id === "search") setSearchOpen(true);
      else if (id !== "projects" || tab !== "projects" || !stepOut()) onNav(id);
    },
    [onNav, stepOut, tab]
  );
  const openProject = useCallback(
    (id: string) => {
      const other = projectRef.current !== id && !window.matchMedia(ROOMY).matches;
      onFiltersChange({ projectId: id });
      if (tab !== "projects") onNav("projects", undefined, other);
    },
    [onFiltersChange, onNav, tab]
  );
  const searchLayer = search.mounted ? (
    <FolioSearchOverlay
      {...pageProps}
      nextIdeas={nextIdeas}
      closing={search.closing}
      onExited={search.onExited}
      onClose={() => setSearchOpen(false)}
      onOpenDay={props.onOpenDay}
      onOpenIdea={props.onOpenIdea}
      onOpenProject={openProject}
    />
  ) : null;

  const settingsTab = () => onNav("settings");
  const page = renderPage(props, nextIdeas, deleteIdeaHeld);

  if (wide) {
    return (
      <FolioContext.Provider value={shared}>
        <div className="f-app f-app--wide">
          <aside className="f-side" ref={navRoot}>
            <div className="f-side__brand">
              <Logo size={34} />
              <span className="f-side__name">{f.appName}</span>
            </div>
            <FolioNav current={tab} onPick={nav} counts={counts} variant="side" />
            <span className="f-flex" />
            <StatusLine note={note} onSync={onSync} onOpenSettings={settingsTab} />
          </aside>
          <div className="f-content">{page}</div>
          {searchLayer}
          <FolioToast notice={props.undoNotice} hidden={props.typing} onUndo={props.onUndo} onExpire={props.onExpireUndo} />
        </div>
      </FolioContext.Provider>
    );
  }

  return (
    <FolioContext.Provider value={shared}>
      <PhoneShell
        drawer={drawer}
        open={drawerOpen}
        tab={tab}
        counts={counts}
        onPick={pickFromDrawer}
        navRoot={navRoot}
        dateLine={`${formatDayLabel(today, lang)} ${weekdayShort(today, lang)}`}
        note={note}
        statusLine={<StatusLine note={note} onSync={onSync} onOpenSettings={() => pickFromDrawer("settings")} />}
        slotRef={setTopSlot}
      >
        {page}
      </PhoneShell>
      {searchLayer}
      <FolioToast notice={props.undoNotice} hidden={props.typing || drawerOpen} onUndo={props.onUndo} onExpire={props.onExpireUndo} />
    </FolioContext.Provider>
  );
}

function renderPage(props: FolioAppProps, nextIdeas: NextIdea[], deleteIdeaHeld: HeldIdeaDelete): ReactNode {
  const pageProps = { ...props.pageProps, nextIdeas };
  switch (props.tab) {
    case "today":
      return <FolioToday {...pageProps} selectedDate={props.selectedDate} onDateChange={props.onDateChange} />;
    case "projects":
      return <FolioProjects {...pageProps} projectTaskCounts={props.projectTaskCounts} />;
    case "calendar":
      return <FolioCalendar {...pageProps} initialDate={props.selectedDate} onOpenDay={props.onOpenDay} />;
    case "next":
      return <FolioIdeas {...pageProps} initialIdeaId={props.initialIdeaId} onDeleteIdeaHeld={deleteIdeaHeld} />;
    case "search":
      return null;
    case "settings":
      return <FolioSettings {...props.settings} />;
    default:
      return null;
  }
}

function PhoneShell({
  drawer,
  open,
  tab,
  counts,
  onPick,
  navRoot,
  dateLine,
  note,
  statusLine,
  slotRef,
  children
}: {
  drawer: ReturnType<typeof useDrawer>;
  open: boolean;
  tab: TabId;
  counts: Partial<Record<TabId, number>>;
  onPick: (tab: TabId) => void;
  navRoot: React.MutableRefObject<HTMLDivElement | null>;
  dateLine: string;
  note: StatusNote | null;
  statusLine: ReactNode;
  /** Beside the menu button: where a page puts its own way back. */
  slotRef: (el: HTMLElement | null) => void;
  children: ReactNode;
}) {
  const { f } = useFolioStrings();
  const stageRef = useRef<HTMLDivElement | null>(null);
  const innerRef = useRef<HTMLDivElement | null>(null);
  const [vw, setVw] = useState(() => window.innerWidth);
  useEffect(() => {
    const onResize = () => setVw(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // The bar stays at the top (it holds the only way to the other pages).
  // What it needs to stand on comes in with the scroll: `under` runs 0 → 1
  // over the first stretch, and each skin draws it its own way.
  const [under, setUnder] = useState(() => underTop(window.scrollY));
  useEffect(() => {
    // Pinned, the window has no scroll of its own; the page keeps the look it was lifted with.
    if (drawer.pinned) return;
    const onScroll = () => setUnder(underTop(window.scrollY));
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [drawer.pinned]);
  const pinnedY = drawer.pinned ? drawer.savedY.current : 0;
  const beneath = drawer.pinned ? underTop(pinnedY) : under;

  // The page underneath can't be reached while it is lifted aside.
  useLayoutEffect(() => {
    const el = innerRef.current;
    if (!el) return;
    if (open) el.setAttribute("inert", "");
    else el.removeAttribute("inert");
  }, [open]);

  // Swipe the lifted page (or the drawer) back to the left to close.
  const swipe = useRef<{ x: number; y: number; id: number } | null>(null);
  const onPointerDown = (event: React.PointerEvent) => {
    if (!open || event.pointerType === "mouse") return;
    swipe.current = { x: event.clientX, y: event.clientY, id: event.pointerId };
  };
  const onPointerUp = (event: React.PointerEvent) => {
    const s = swipe.current;
    swipe.current = null;
    if (!s || s.id !== event.pointerId) return;
    const dx = event.clientX - s.x;
    const dy = event.clientY - s.y;
    if (dx < -40 && Math.abs(dx) > Math.abs(dy) * 1.4) drawer.hide();
  };

  const reduced = prefersReducedMotion();
  // Where the tipped, lifted page's left edge lands: SLIVER from the right.
  // Its edge sits at -vw/2 from the page's centre; rotateY(TILT) brings it
  // forward by vw/2·sin and in by cos, then the lift and the perspective scale it.
  const tilt = (TILT * Math.PI) / 180;
  const edgeZ = LIFT + (vw / 2) * Math.sin(tilt);
  const X = ((vw / 2 - SLIVER) * (PERSPECTIVE - edgeZ)) / PERSPECTIVE + (vw / 2) * Math.cos(tilt);
  const liftTransform = `translate3d(${X.toFixed(1)}px,0,${LIFT}px) rotateY(${TILT}deg)`;
  const restTransform = "translate3d(0,0,0) rotateY(0deg)";
  const dur = open ? OPEN_MS : CLOSE_MS;
  const ease = "cubic-bezier(.32,.72,0,1)";
  // Reduced motion: the page is set aside and back without travelling (its
  // shade still fades), so the drawer and the sliver work just the same.
  const stageStyle: React.CSSProperties = {
    // Closed and settled: no transform at all, so fixed and sticky
    // descendants position against the viewport again.
    transform: open ? liftTransform : drawer.pinned ? restTransform : undefined,
    borderRadius: open ? "var(--f-r-lift, 12px)" : 0,
    // Settled, drop the transition too, or removing the rest transform
    // runs a no-op transition that keeps a transform on for its length.
    transition: drawer.pinned && !reduced ? `transform ${dur}ms ${ease}, border-radius ${dur}ms ${ease}` : undefined
  };
  const shadowStyle: React.CSSProperties = {
    transform: open ? liftTransform : restTransform,
    opacity: open ? 1 : 0,
    transition: reduced
      ? `opacity ${dur / 2}ms ease`
      : `transform ${dur}ms ${ease}, opacity ${dur}ms ${open ? "cubic-bezier(.2,.7,.2,1)" : ease}`
  };

  return (
    <div className={`f-app f-app--phone${drawer.pinned ? " is-pinned" : ""}`} onPointerDown={onPointerDown} onPointerUp={onPointerUp} onPointerCancel={() => (swipe.current = null)}>
      <aside
        className={`f-drawer${open ? " is-open" : ""}`}
        aria-label={f.appName}
        aria-hidden={open ? undefined : true}
        ref={navRoot}
        style={{
          transform: reduced ? "none" : open ? "translateX(0) scale(1)" : "translateX(-28px) scale(.96)",
          visibility: drawer.pinned ? "visible" : "hidden",
          transition: `transform ${dur}ms ${ease}`
        }}
        data-f-layer=""
      >
        <div className="f-drawer__head" style={{ opacity: open ? 1 : 0, transform: open ? "none" : "translateX(-16px)", transitionDelay: open ? "60ms" : "0ms" }}>
          <Logo size={42} />
          <span className="f-drawer__title">
            <span className="f-side__name">{f.appName}</span>
            <span className="f-muted f-small">{dateLine}</span>
          </span>
        </div>
        <FolioNav current={tab} onPick={onPick} counts={counts} variant="drawer" enter={open} />
        <span className="f-flex" />
        {statusLine}
      </aside>

      <div className="f-stageWrap">
        {drawer.pinned ? <span className="f-stage__shadow" aria-hidden="true" style={shadowStyle} /> : null}
        <div ref={stageRef} className="f-stage" style={stageStyle}>
          <div ref={innerRef} className="f-stage__inner" style={drawer.pinned ? { transform: `translateY(${-drawer.savedY.current}px)` } : undefined}>
            <div
              className="f-topbar"
              // Pinned, the page is shifted up by where it was scrolled; the
              // bar holds the spot it was stuck at.
              style={{ "--f-under": beneath, transform: pinnedY ? `translateY(${pinnedY}px)` : undefined } as React.CSSProperties}
            >
              <button
                type="button"
                className="f-btn f-topbar__menu f-press"
                aria-label={note ? `${f.openSidebar} · ${note.text}` : f.openSidebar}
                aria-expanded={open}
                onClick={() => (open ? drawer.hide() : drawer.show())}
              >
                <span />
                <span />
                {/* Something needs a look: a dot here, its words in the sidebar. */}
                {note ? <i className={`f-topbar__note is-${note.kind}`} aria-hidden="true" /> : null}
              </button>
              <span ref={slotRef} className="f-topbar__slot" />
            </div>
            {children}
          </div>
          <span className="f-stage__dim" aria-hidden="true" style={{ opacity: open ? 1 : 0, transition: `opacity ${dur}ms ${ease}` }} />
          {open ? <button type="button" className="f-btn f-stage__scrim" aria-label={f.closeSidebar} data-f-layer="" onClick={() => drawer.hide()} /> : null}
        </div>
      </div>
    </div>
  );
}
