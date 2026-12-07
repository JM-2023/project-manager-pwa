import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from "react";
import { BottomNav } from "./components/BottomNav";
import { ConfirmHost, requestConfirm } from "./components/ConfirmSheet";
import { FolioApp } from "./folio/FolioApp";
import { useSkinRoot } from "./lib/skin";
import { OfflineBanner } from "./components/OfflineBanner";
import { useTyping } from "./lib/typing";
import { UndoToast, type UndoNotice } from "./components/UndoToast";
import {
  AuthRequiredError,
  bootstrap,
  getExportData,
  getSession,
  importRows,
  login,
  logout,
  sendMutations,
  setupPassword,
  uploadCloudExcel,
  waitForChanges
} from "./lib/api";
import { formatDayLabel, nowIso, todayDate } from "./lib/dates";
import { getOrCreateClientId, newId, newMutationId } from "./lib/ids";
import {
  buildWorkbookBlobInWorker,
  WorkbookWorkerBuildError,
  WorkbookWorkerUnavailableError
} from "./lib/excelWorkbookClient";
import { useI18n } from "./lib/i18n";
import { switchPageAnimated } from "./lib/pageTransition";
import {
  commitLocalMutation,
  correctLocalVersions,
  getPendingMutations,
  isCachedSessionUsable,
  loadLocalSnapshot,
  removePendingMutations,
  resetLocalData,
  saveBootstrapSnapshot,
  setLastSync,
  saveLocalSession,
  type LocalEntityWrite,
  type SavableEntity
} from "./lib/localDb";
import { isProjectCacheTask, parseTaskExtra, stringifyTaskExtra, summarizeWorklogOverview } from "./lib/progress";
import { visibleProjects, visibleTasks } from "./lib/sync";
import { compactPendingMutations, extraPatchBetween, mutationRecordKey, replayPendingMutations } from "./lib/syncMerge";
import { SyncEngine, type SyncIO } from "./lib/syncEngine";
import {
  beginLogoutBarrier,
  claimBackgroundPoll,
  finishLogoutBarrier,
  isLogoutBarrierActive,
  isLogoutBarrierStale,
  logoutBarrierRetryDelay,
  publishSnapshotHint,
  publishWatchHealthy,
  withChangeLeadership,
  publishSyncHint,
  releaseLogoutBarrier,
  subscribeToSyncEvents,
  withLocalDataLease,
  withSyncLease
} from "./lib/syncChannel";
import { trace } from "./lib/syncTrace";
import { SnapshotRefresh } from "./lib/snapshotRefresh";
import { ChangeWatcher, CHANGES_WAIT_SECONDS } from "./lib/changeWatcher";
import type { ExtraPatch, ImportRow, NextIdea, NextProject, Project, SessionResponse, Task } from "./lib/types";
import { CalendarPage } from "./pages/CalendarPage";
import { LoginPage } from "./pages/LoginPage";
import { NextPage } from "./pages/NextPage";
import type { TaskPageProps } from "./pages/pageProps";
import { ProjectsPage } from "./pages/ProjectsPage";
import { SearchPage } from "./pages/SearchPage";
import { SettingsPage } from "./pages/SettingsPage";
import { TodayPage } from "./pages/TodayPage";
import { PROJECT_COLORS } from "./lib/projectColor";
import { appReducer, initialState, sortedProjects, sortedTasks, type AppAction, type TabId } from "./state/appStore";

const PROJECT_ARCHIVE_MARKER_KEY = "archived_with_project_id";
const TASK_PATCH_FIELDS = [
  "project_id",
  "title",
  "description",
  "status",
  "priority",
  "due_date",
  "start_date",
  "completed_at",
  "next_action",
  "notes",
  "sort_order",
  "parent_task_id",
  "source",
  "external_key",
  "extra_json",
  "archived"
] as const;
const PROJECT_PATCH_FIELDS = ["name", "description", "color", "sort_order", "archived"] as const;
const NEXT_PROJECT_PATCH_FIELDS = ["name", "description", "color", "sort_order", "archived"] as const;
const NEXT_IDEA_PATCH_FIELDS = ["next_project_id", "title", "note", "sort_order", "extra_json"] as const;

function pickMutationPatch(changes: Record<string, unknown>, allowed: readonly string[]): Record<string, unknown> {
  const patch: Record<string, unknown> = {};
  for (const key of allowed) {
    if (Object.prototype.hasOwnProperty.call(changes, key)) patch[key] = changes[key];
  }
  return patch;
}

/** Record which extra_json keys an edit changed, so a conflict rebase can merge them by key. */
function extraPatchFor(patch: Record<string, unknown>, previousExtraJson: string | null | undefined): { extraPatch?: ExtraPatch } {
  if (!Object.prototype.hasOwnProperty.call(patch, "extra_json")) return {};
  return { extraPatch: extraPatchBetween(previousExtraJson, patch.extra_json as string | null | undefined) };
}

function putLocal(store: LocalEntityWrite["store"], record: SavableEntity): LocalEntityWrite {
  return { type: "put", store, record };
}

function deleteLocal(store: LocalEntityWrite["store"], id: string): LocalEntityWrite {
  return { type: "delete", store, id };
}

// Wire the SyncEngine's injected IO to the real network / IndexedDB / Excel
// implementations. Everything here is a thin pass-through so the engine itself
// stays free of browser globals and remains unit-testable with fakes.
const baseSyncIO: Omit<SyncIO, "publishSyncHint"> = {
  getSession,
  bootstrap,
  sendMutations,
  getExportData,
  uploadCloudExcel,
  // Build the autosync workbook off the main thread; fall back to an inline
  // build when workers are unavailable (e.g. very old WebKit).
  workbookBlob: async (data, signal) => {
    try {
      return await buildWorkbookBlobInWorker(data, signal);
    } catch (error) {
      if (signal?.aborted) throw error;
      if (!(error instanceof WorkbookWorkerUnavailableError)) throw error;
      const { workbookBlob } = await import("./lib/excelExport");
      if (signal?.aborted) throw signal.reason ?? new DOMException("Excel workbook build aborted", "AbortError");
      let blob: Blob;
      try {
        blob = workbookBlob(data);
      } catch (buildError) {
        throw new WorkbookWorkerBuildError(
          buildError instanceof Error ? buildError.message : "Excel workbook build failed"
        );
      }
      if (signal?.aborted) throw signal.reason ?? new DOMException("Excel workbook build aborted", "AbortError");
      return blob;
    }
  },
  commitLocalMutation: (mutation, commit) =>
    withLocalDataLease(async () => {
      if (isLogoutBarrierActive()) throw new Error("Signing out in another tab");
      return commitLocalMutation(mutation, commit);
    }),
  loadLocalSnapshot,
  getPendingMutations,
  removePendingMutations: (ids) =>
    withLocalDataLease(async () => {
      if (isLogoutBarrierActive()) throw new Error("Signing out in another tab");
      await removePendingMutations(ids);
    }),
  correctLocalVersions: (corrections) =>
    withLocalDataLease(async () => {
      if (isLogoutBarrierActive()) throw new Error("Signing out in another tab");
      await correctLocalVersions(corrections);
    }),
  saveBootstrapSnapshot: (snapshot, replaceMode, removeIds) =>
    withLocalDataLease(async () => {
      if (isLogoutBarrierActive()) throw new Error("Signing out in another tab");
      await saveBootstrapSnapshot(snapshot, replaceMode, removeIds);
    }),
  saveLocalSession: (session) =>
    withLocalDataLease(async () => {
      if (session && isLogoutBarrierActive()) throw new Error("Signing out in another tab");
      await saveLocalSession(session);
    }),
  saveLastSync: (value) =>
    withLocalDataLease(async () => {
      if (isLogoutBarrierActive()) throw new Error("Signing out in another tab");
      await setLastSync(value);
    }),
  isOnline: () => navigator.onLine,
  isPageHidden: () => document.visibilityState === "hidden",
  now: nowIso,
  withSyncLease,
  sendBeacon: (url, body) => navigator.sendBeacon?.(url, body) ?? false
};

interface PendingUndo {
  id: number;
  /** Put things back the way they were. */
  undo: () => void;
  /** The undo lapsed: make the action final (a held-back delete lands here). */
  settle: () => void;
}

export function App() {
  const { m, lang } = useI18n();
  // Which skin draws the app; the store, sync and actions below are shared.
  const skin = useSkinRoot();
  const focusedNextIdea = useRef<string | null>(null);
  // At most one action is on offer to take back; offering a new one settles
  // the old. Deleted tasks only leave the view until their undo lapses.
  const pendingUndo = useRef<PendingUndo | null>(null);
  const undoSeq = useRef(0);
  const [undoNotice, setUndoNotice] = useState<UndoNotice | null>(null);
  // A touch keyboard is up: the Dock and the notices above it step aside.
  const typing = useTyping();
  const [hiddenTaskIds, setHiddenTaskIds] = useState<ReadonlySet<string>>(() => new Set());
  const [state, dispatch] = useReducer(appReducer, initialState);
  const stateRef = useRef(state);
  // The app's single state write path: apply the action to the synchronous
  // mirror (through the same reducer React runs) and dispatch it. Handlers and
  // the sync engine read stateRef.current mid-tick, so a bare dispatch would
  // leave the mirror one action behind — App-level code must always commit,
  // never dispatch directly. (SyncEngine keeps its own mirror discipline for
  // the dispatches it owns; the [state] effect below reconciles those.)
  const commit = useCallback((action: AppAction) => {
    stateRef.current = appReducer(stateRef.current, action);
    dispatch(action);
  }, []);
  const selectDate = useCallback((date: string) => {
    commit({ type: "setSelectedDate", payload: date === todayDate() ? null : date });
  }, [commit]);
  // Where each tab was left, so going back to it lands there rather than at
  // the top. A way in that changes what the tab shows (another day on
  // Today, an idea to jump to on Next) forgets it.
  const scrollMemory = useRef<Partial<Record<TabId, number>>>({});
  // Every tab change goes through here so the new page settles in (lib/pageTransition).
  // `prepare` runs inside the swap, so its state lands in the same new frame.
  const switchTab = useCallback((tab: TabId, prepare?: () => void, leftAt?: number) => {
    const from = stateRef.current.currentTab;
    if (tab !== from) scrollMemory.current[from] = leftAt ?? window.scrollY;
    switchPageAnimated(tab !== from, () => {
      prepare?.();
      commit({ type: "setTab", payload: tab });
    });
  }, [commit]);

  // Place the page before paint when it changes: where it was left, or the
  // top. A long list renders in batches as the view nears its end, so a
  // remembered spot further down may not exist yet; it is reached for over
  // the next frames as the page grows, until the reader scrolls themselves.
  // Search jumps in Next schedule their target scroll for the following
  // frame, after this.
  useLayoutEffect(() => {
    const top = state.authRequired ? 0 : scrollMemory.current[state.currentTab] ?? 0;
    window.scrollTo({ top, behavior: "instant" });
    if (top <= 0 || window.scrollY >= top - 1) return;
    let frame = 0;
    let tries = 0;
    const stop = () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("wheel", stop);
      window.removeEventListener("touchstart", stop);
      window.removeEventListener("keydown", stop);
    };
    const reach = () => {
      window.scrollTo({ top, behavior: "instant" });
      tries += 1;
      if (window.scrollY >= top - 1 || tries > 40) stop();
      else frame = window.requestAnimationFrame(reach);
    };
    frame = window.requestAnimationFrame(reach);
    window.addEventListener("wheel", stop, { passive: true });
    window.addEventListener("touchstart", stop, { passive: true });
    window.addEventListener("keydown", stop);
    return stop;
  }, [state.currentTab, state.authRequired]);

  // The current tab tapped again: back to the top, smoothly; already there,
  // back to the page's own start (Today to today, Search to its field).
  const reselectTab = useCallback((tab: TabId) => {
    if (window.scrollY > 2) {
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      window.scrollTo({ top: 0, behavior: reduced ? "instant" : "smooth" });
      return;
    }
    if (tab === "today") commit({ type: "setSelectedDate", payload: null });
    if (tab === "search") document.querySelector<HTMLInputElement>(".search-field input, .f-fbox__in")?.focus({ preventScroll: true });
  }, [commit]);

  const clientId = useMemo(() => getOrCreateClientId(), []);
  const tabId = useMemo(() => crypto.randomUUID(), []);
  const engineIO = useMemo<SyncIO>(
    () => ({
      ...baseSyncIO,
      publishSyncHint: () => publishSyncHint(tabId),
      publishSnapshotHint: (epoch, cursor) => publishSnapshotHint(tabId, epoch, cursor)
    }),
    [tabId]
  );
  const engineRef = useRef<SyncEngine | null>(null);
  if (!engineRef.current) {
    engineRef.current = new SyncEngine({ stateRef, dispatch, clientId, io: engineIO });
  }
  const engine = engineRef.current;
  const { syncNow, syncOnTrigger, forceFullResync, flushPendingWithKeepalive } = engine;
  // One visible signed-in tab owns the long-poll. Other tabs consume its
  // health and snapshot notifications and take over when it releases the lock.
  const watchHealthyAt = useRef(0);
  const watcherRef = useRef<ChangeWatcher | null>(null);
  if (!watcherRef.current) {
    watcherRef.current = new ChangeWatcher({
      waitForChanges: (epoch, cursor, signal) => waitForChanges(epoch, cursor, CHANGES_WAIT_SECONDS, signal),
      cursor: () => ({ epoch: stateRef.current.syncEpoch, cursor: stateRef.current.syncCursor }),
      shouldRun: () =>
        navigator.onLine &&
        document.visibilityState === "visible" &&
        !stateRef.current.authRequired &&
        stateRef.current.session !== null &&
        !isLogoutBarrierActive(),
      onChanged: (result) => engine.syncToCursor(result.epoch, result.cursor),
      withLeadership: withChangeLeadership,
      onHealthy: () => { watchHealthyAt.current = Date.now(); publishWatchHealthy(tabId); },
      onAuthRequired: () => { void syncNow(); }
    });
  }
  const changeWatcher = watcherRef.current;

  async function validateAndCacheSession(): Promise<SessionResponse | null> {
    if (!navigator.onLine) return null;
    if (isLogoutBarrierActive() && !isLogoutBarrierStale()) return null;
    const session = await getSession();
    // Recheck after the request because another tab may have started logout
    // while the cookie validation was in flight.
    if (isLogoutBarrierActive()) {
      if (!isLogoutBarrierStale()) return null;
      releaseLogoutBarrier(tabId);
    }
    engine.resume();
    await engineIO.saveLocalSession(session);
    return session;
  }

  async function recoverAuthenticatedSession(): Promise<void> {
    try {
      const session = await validateAndCacheSession();
      if (!session) return;
      commit({ type: "setSession", payload: session });
      if (navigator.onLine) engine.scheduleSync();
    } catch (error) {
      if (error instanceof AuthRequiredError) {
        await engineIO.saveLocalSession(null).catch(() => undefined);
        commit({ type: "setSession", payload: null });
        commit({ type: "setAuthRequired", payload: true });
      } else {
        commit({ type: "setError", payload: error instanceof Error ? error.message : "Session validation failed" });
      }
    }
  }

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    let cancelled = false;
    let barrierRetryTimer: number | null = null;

    async function start() {
      commit({ type: "setSyncStatus", payload: "loading" });
      try {
        const local = await loadLocalSnapshot();
        if (cancelled) return;
        engine.hydratePending(local.pendingMutations);
        const overlaid = replayPendingMutations(local, local.pendingMutations);
        const payload = {
          projects: overlaid.projects,
          tasks: overlaid.tasks,
          nextProjects: overlaid.nextProjects,
          nextIdeas: overlaid.nextIdeas,
          settings: overlaid.settings,
          pendingCount: compactPendingMutations(local.pendingMutations).length,
          lastSync: local.lastSync,
          syncEpoch: local.syncEpoch,
          syncCursor: local.syncCursor
        };
        const cachedSession =
          !navigator.onLine && !isLogoutBarrierActive() && isCachedSessionUsable(local.session)
            ? local.session
            : null;
        commit({ type: "hydrateLocal", payload });
        if (cachedSession) commit({ type: "setSession", payload: cachedSession });

        if (!navigator.onLine) {
          if (local.session && !cachedSession) await engineIO.saveLocalSession(null).catch(() => undefined);
          commit({ type: "setSyncStatus", payload: "offline" });
          return;
        }

        const session = await validateAndCacheSession();
        if (cancelled) return;
        if (!session) {
          const retryDelay = logoutBarrierRetryDelay();
          barrierRetryTimer = window.setTimeout(() => {
            if (!cancelled) void start();
          }, Math.max(50, retryDelay + 25));
          commit({ type: "setSyncStatus", payload: "idle" });
          return;
        }
        commit({ type: "setSession", payload: session });
        await syncNow();
      } catch (error) {
        if (cancelled) return;
        if (error instanceof AuthRequiredError) {
          await engineIO.saveLocalSession(null).catch(() => undefined);
          commit({ type: "setAuthRequired", payload: true });
          commit({ type: "setSyncStatus", payload: "idle" });
        } else if (stateRef.current.session) {
          commit({ type: "setError", payload: error instanceof Error ? error.message : "Startup sync failed" });
          commit({ type: "setSyncStatus", payload: navigator.onLine ? "error" : "offline" });
        } else {
          commit({ type: "setError", payload: error instanceof Error ? error.message : "Startup failed" });
          commit({ type: "setSyncStatus", payload: "error" });
        }
      }
    }

    void start();
    return () => {
      cancelled = true;
      if (barrierRetryTimer !== null) window.clearTimeout(barrierRetryTimer);
    };
  }, [engine, engineIO, syncNow]);

  useEffect(() => {
    let logoutRecoveryTimer: number | null = null;
    const snapshots = new SnapshotRefresh({
      eligible: () => document.visibilityState === "visible" && !stateRef.current.authRequired && !isLogoutBarrierActive(),
      current: () => ({ epoch: stateRef.current.syncEpoch ?? undefined, cursor: stateRef.current.syncCursor ?? undefined }),
      adopt: engine.adoptSnapshotFromStorage,
      onError: (error) => trace("snapshot adoption failed", String(error))
    });
    function handleOnline() {
      trace("trigger online/offline", `navigator.onLine=${navigator.onLine}`);
      commit({ type: "setOnline", payload: navigator.onLine });
      if (!navigator.onLine) return;
      if (stateRef.current.authRequired) void recoverAuthenticatedSession();
      else void syncOnTrigger();
    }
    function handleFocus() {
      trace("trigger focus");
      if (navigator.onLine && !stateRef.current.authRequired) void syncOnTrigger();
    }
    function handleVisibilityChange() {
      trace("trigger visibility", document.visibilityState);
      snapshots.refresh();
      if (document.visibilityState === "hidden") engine.cancelCurrentSync();
      if (document.visibilityState === "visible" && navigator.onLine && !stateRef.current.authRequired) void syncOnTrigger();
    }
    const unsubscribe = subscribeToSyncEvents(tabId, {
      onSyncHint: () => {
        // The source tab owns the network push. Peers adopt the shared durable
        // outbox immediately and use focus/leader polling as the safety net.
        void engine.adoptPendingFromStorage();
      },
      onSnapshotHint: (message) => snapshots.hint(message),
      onWatchHealthy: () => { watchHealthyAt.current = Date.now(); },
      onLogoutStart: () => {
        void engine.suspend();
        if (logoutRecoveryTimer !== null) window.clearTimeout(logoutRecoveryTimer);
        logoutRecoveryTimer = window.setTimeout(() => {
          if (navigator.onLine && isLogoutBarrierActive() && isLogoutBarrierStale()) {
            void recoverAuthenticatedSession();
          }
        }, logoutBarrierRetryDelay() + 25);
      },
      onLogoutCancel: () => {
        if (logoutRecoveryTimer !== null) window.clearTimeout(logoutRecoveryTimer);
        engine.resume();
        if (navigator.onLine && stateRef.current.authRequired) void recoverAuthenticatedSession();
        else if (navigator.onLine) engine.scheduleSync();
      },
      onLogoutComplete: () => {
        if (logoutRecoveryTimer !== null) window.clearTimeout(logoutRecoveryTimer);
        void engine.suspend();
        applyLoggedOutState();
      }
    });
    const interval = window.setInterval(async () => {
      const eligible = navigator.onLine && document.visibilityState === "visible" && !stateRef.current.authRequired;
      // A healthy leader already checks the cloud cursor. Only use the old
      // full cycle when that signal is missing, including unsupported locks.
      changeWatcher.refresh();
      const fallback = Date.now() - watchHealthyAt.current > 60_000;
      try {
        const claimed = eligible && fallback && (await claimBackgroundPoll(tabId));
        trace("trigger poll", !eligible ? "not eligible" : !fallback ? "change watcher healthy" : claimed ? "claimed" : "another tab polled recently");
        if (claimed) void syncOnTrigger();
      } catch (error) {
        trace("fallback poll failed", String(error));
      }
    }, 30_000);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOnline);
    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      window.clearInterval(interval);
      if (logoutRecoveryTimer !== null) window.clearTimeout(logoutRecoveryTimer);
      unsubscribe();
      snapshots.dispose();
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOnline);
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [engine, syncNow, syncOnTrigger, tabId, changeWatcher]);

  useEffect(() => () => engine.dispose(), [engine]);

  // Keep the change watcher aligned with eligibility. Session and auth state
  // arrive through React state; visibility and connectivity through events.
  const signedIn = state.session !== null && !state.authRequired;
  useEffect(() => {
    const refresh = () => changeWatcher.refresh();
    refresh();
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("online", refresh);
    window.addEventListener("offline", refresh);
    return () => {
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("online", refresh);
      window.removeEventListener("offline", refresh);
      changeWatcher.stop();
    };
  }, [changeWatcher, signedIn]);

  // Make whatever is still on offer final: the undo bar's clock stops
  // counting the moment the page goes away.
  const settleUndo = useCallback(() => {
    const pending = pendingUndo.current;
    if (!pending) return;
    pendingUndo.current = null;
    setUndoNotice(null);
    pending.settle();
  }, []);

  useEffect(() => {
    function flushAfterCurrentEvent() {
      settleUndo();
      queueMicrotask(() => flushPendingWithKeepalive());
    }
    function handleVisibilityChange() {
      if (document.visibilityState === "hidden") {
        flushAfterCurrentEvent();
      }
    }

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("pagehide", flushAfterCurrentEvent);
    window.addEventListener("beforeunload", flushAfterCurrentEvent);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("pagehide", flushAfterCurrentEvent);
      window.removeEventListener("beforeunload", flushAfterCurrentEvent);
    };
  }, [flushPendingWithKeepalive, settleUndo]);

  const persistMutation = engine.persistMutation.bind(engine);

  function updateTask(task: Task, changes: Partial<Task>) {
    const next: Task = { ...task, ...changes, updated_at: nowIso(), version: task.version + 1 };
    commit({ type: "upsertTask", payload: next });
    const patch = pickMutationPatch(changes as Record<string, unknown>, TASK_PATCH_FIELDS);
    persistMutation(
      {
        id: newMutationId(),
        entity: "task",
        operation: "upsert",
        baseVersion: task.version,
        data: next,
        patch,
        ...extraPatchFor(patch, task.extra_json)
      },
      { writes: [putLocal("tasks", next)] }
    );
  }

  function createTask(input: Partial<Task> & { title: string }): string {
    const timestamp = nowIso();
    const task: Task = {
      id: newId(),
      title: input.title,
      project_id: input.project_id ?? null,
      description: input.description ?? null,
      status: input.status ?? "todo",
      priority: input.priority ?? "medium",
      due_date: input.due_date ?? null,
      start_date: input.start_date ?? null,
      completed_at: null,
      next_action: input.next_action ?? null,
      notes: input.notes ?? null,
      sort_order: Date.now(),
      parent_task_id: null,
      source: input.source ?? "app",
      external_key: input.external_key ?? null,
      extra_json: input.extra_json ?? null,
      archived: 0,
      created_at: timestamp,
      updated_at: timestamp,
      deleted_at: null,
      version: 1
    };
    commit({ type: "upsertTask", payload: task });
    persistMutation(
      { id: newMutationId(), entity: "task", operation: "upsert", baseVersion: null, data: task },
      { writes: [putLocal("tasks", task)] }
    );
    return task.id;
  }

  function offerUndo(message: string, undo: () => void, settle: () => void = () => undefined) {
    settleUndo();
    const id = ++undoSeq.current;
    pendingUndo.current = { id, undo, settle };
    setUndoNotice({ id, message });
  }

  function takeBackUndo() {
    const pending = pendingUndo.current;
    if (!pending) return;
    pendingUndo.current = null;
    setUndoNotice(null);
    pending.undo();
  }

  function expireUndo(id: number) {
    if (pendingUndo.current?.id === id) settleUndo();
  }

  function setTasksHidden(ids: string[], hidden: boolean) {
    setHiddenTaskIds((current) => {
      const next = new Set(current);
      for (const id of ids) {
        if (hidden) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  }

  // The server refuses to bring back a record it has deleted, so a delete
  // is held back instead: the task leaves the view now (its row folds out)
  // and the delete itself is only written once the undo lapses, against
  // whatever version the task has by then.
  function deleteTask(task: Task) {
    setTasksHidden([task.id], true);
    offerUndo(
      m.undo.deleted(task.title.trim()),
      () => setTasksHidden([task.id], false),
      () => {
        const live = stateRef.current.tasks.find((candidate) => candidate.id === task.id);
        if (live && !live.deleted_at) purgeTask(live);
        setTasksHidden([task.id], false);
      }
    );
  }

  // A move is an ordinary edit, so taking it back is one more edit.
  function moveTasks(tasks: Task[], date: string) {
    if (tasks.length === 0) return;
    const origins = tasks.map((task) => [task.id, task.start_date] as const);
    for (const task of tasks) updateTask(task, { start_date: date });
    offerUndo(m.undo.moved(tasks.length, formatDayLabel(date, lang)), () => {
      for (const [id, startDate] of origins) {
        const live = stateRef.current.tasks.find((candidate) => candidate.id === id);
        if (live && !live.deleted_at && live.start_date !== startDate) updateTask(live, { start_date: startDate });
      }
    });
  }

  function purgeTask(task: Task) {
    commit({ type: "purgeTask", payload: task.id });
    persistMutation(
      {
        id: newMutationId(),
        entity: "task",
        operation: "delete",
        baseVersion: task.version,
        data: { id: task.id }
      },
      { writes: [deleteLocal("tasks", task.id)] }
    );
  }

  function createProject(name: string): string {
    const timestamp = nowIso();
    const project: Project = {
      id: newId(),
      name,
      description: null,
      color: PROJECT_COLORS[stateRef.current.projects.length % PROJECT_COLORS.length],
      sort_order: stateRef.current.projects.length,
      archived: 0,
      created_at: timestamp,
      updated_at: timestamp,
      deleted_at: null,
      version: 1
    };
    commit({ type: "upsertProject", payload: project });
    persistMutation(
      { id: newMutationId(), entity: "project", operation: "upsert", baseVersion: null, data: project },
      { writes: [putLocal("projects", project)] }
    );
    return project.id;
  }

  // Archiving a project cascades only to currently active tasks. Those tasks get
  // a marker so restoring the project can restore them without reviving tasks
  // the user had archived on purpose before the project was archived.
  function setProjectArchived(project: Project, archived: 0 | 1) {
    const timestamp = nowIso();
    const next = { ...project, archived, updated_at: timestamp, version: project.version + 1 };
    commit({ type: "upsertProject", payload: next });

    const tasksToToggle = stateRef.current.tasks.filter(
      (task) =>
        task.project_id === project.id &&
        !task.deleted_at &&
        (archived === 1
          ? task.archived === 0
          : task.archived === 1 && parseTaskExtra(task)[PROJECT_ARCHIVE_MARKER_KEY] === project.id)
    );
    for (const task of tasksToToggle) {
      const extra = parseTaskExtra(task);
      if (archived === 1) {
        extra[PROJECT_ARCHIVE_MARKER_KEY] = project.id;
      } else {
        extra[PROJECT_ARCHIVE_MARKER_KEY] = undefined;
      }
      const nextTask: Task = {
        ...task,
        archived,
        extra_json: stringifyTaskExtra(extra),
        updated_at: timestamp,
        version: task.version + 1
      };
      commit({ type: "upsertTask", payload: nextTask });
      persistMutation(
        {
          id: newMutationId(),
          entity: "task",
          operation: "upsert",
          baseVersion: task.version,
          data: nextTask,
          patch: { archived, extra_json: nextTask.extra_json },
          extraPatch: extraPatchBetween(task.extra_json, nextTask.extra_json)
        },
        { writes: [putLocal("tasks", nextTask)] }
      );
    }

    if (archived === 1 && stateRef.current.filters.projectId === project.id) {
      commit({ type: "setFilters", payload: { projectId: "" } });
    }
    persistMutation(
      {
        id: newMutationId(),
        entity: "project",
        operation: "upsert",
        baseVersion: project.version,
        data: next,
        patch: { archived }
      },
      { writes: [putLocal("projects", next)] }
    );
  }

  function archiveProject(project: Project) {
    setProjectArchived(project, 1);
  }

  function unarchiveProject(project: Project) {
    setProjectArchived(project, 0);
  }

  function deleteProject(project: Project) {
    const purgedTasks = stateRef.current.tasks.filter((task) => task.project_id === project.id);
    const purgedTaskIds = purgedTasks.map((task) => task.id);

    commit({ type: "purgeProject", payload: project.id });
    if (stateRef.current.filters.projectId === project.id) {
      commit({ type: "setFilters", payload: { projectId: "" } });
    }

    const staleMutationIds = engine.pendingMutations()
      .filter((mutation) => {
        const key = mutationRecordKey(mutation);
        return key ? purgedTaskIds.some((id) => key === `task:${id}`) : false;
      })
      .map((mutation) => mutation.id);

    persistMutation(
      {
        id: newMutationId(),
        entity: "project",
        operation: "delete",
        baseVersion: project.version,
        data: { id: project.id, taskIds: purgedTaskIds }
      },
      {
        writes: [deleteLocal("projects", project.id), ...purgedTaskIds.map((id) => deleteLocal("tasks", id))],
        removePendingIds: staleMutationIds
      }
    );
  }

  function renameProject(project: Project, name: string) {
    const clean = name.trim();
    if (!clean || clean === project.name) {
      return;
    }
    const next = { ...project, name: clean, updated_at: nowIso(), version: project.version + 1 };
    commit({ type: "upsertProject", payload: next });
    persistMutation(
      {
        id: newMutationId(),
        entity: "project",
        operation: "upsert",
        baseVersion: project.version,
        data: next,
        patch: { name: clean }
      },
      { writes: [putLocal("projects", next)] }
    );

    // Tasks stay linked by project_id; only keep cached project-name copies in sync.
    for (const task of stateRef.current.tasks) {
      if (task.project_id !== project.id || task.deleted_at) {
        continue;
      }
      const extra = parseTaskExtra(task);
      if (extra.cache_project && extra.cache_project !== clean) {
        extra.cache_project = clean;
        updateTask(task, { extra_json: stringifyTaskExtra(extra) });
      }
    }
  }

  function createNextProject(name: string): string {
    const timestamp = nowIso();
    const clean = name.trim();
    const project: NextProject = {
      id: newId(),
      name: clean || "New idea group",
      description: null,
      color: PROJECT_COLORS[stateRef.current.nextProjects.length % PROJECT_COLORS.length],
      sort_order: stateRef.current.nextProjects.length,
      source_project_id: null,
      archived: 0,
      created_at: timestamp,
      updated_at: timestamp,
      deleted_at: null,
      version: 1
    };
    commit({ type: "upsertNextProject", payload: project });
    persistMutation(
      { id: newMutationId(), entity: "next_project", operation: "upsert", baseVersion: null, data: project },
      { writes: [putLocal("nextProjects", project)] }
    );
    return project.id;
  }

  function updateNextProject(project: NextProject, changes: Partial<NextProject>) {
    const cleanName = changes.name === undefined ? project.name : changes.name.trim();
    if (!cleanName) {
      return;
    }
    const next: NextProject = {
      ...project,
      ...changes,
      name: cleanName,
      source_project_id: project.source_project_id ?? null,
      updated_at: nowIso(),
      version: project.version + 1
    };
    commit({ type: "upsertNextProject", payload: next });
    const patch = pickMutationPatch(changes as Record<string, unknown>, NEXT_PROJECT_PATCH_FIELDS);
    if (Object.prototype.hasOwnProperty.call(changes, "name")) patch.name = cleanName;
    persistMutation(
      {
        id: newMutationId(),
        entity: "next_project",
        operation: "upsert",
        baseVersion: project.version,
        data: next,
        patch
      },
      { writes: [putLocal("nextProjects", next)] }
    );
  }

  function deleteNextProject(project: NextProject) {
    const purgedIdeas = stateRef.current.nextIdeas.filter((idea) => idea.next_project_id === project.id);
    const purgedIdeaIds = purgedIdeas.map((idea) => idea.id);

    commit({ type: "purgeNextProject", payload: project.id });
    const staleMutationIds = engine.pendingMutations()
      .filter((mutation) => {
        const key = mutationRecordKey(mutation);
        return key ? purgedIdeaIds.some((id) => key === `next_idea:${id}`) : false;
      })
      .map((mutation) => mutation.id);

    persistMutation(
      {
        id: newMutationId(),
        entity: "next_project",
        operation: "delete",
        baseVersion: project.version,
        data: { id: project.id, ideaIds: purgedIdeaIds }
      },
      {
        writes: [deleteLocal("nextProjects", project.id), ...purgedIdeaIds.map((id) => deleteLocal("nextIdeas", id))],
        removePendingIds: staleMutationIds
      }
    );
  }

  function createNextIdea(input: Partial<NextIdea> & { next_project_id: string; title: string }) {
    const timestamp = nowIso();
    const idea: NextIdea = {
      id: newId(),
      next_project_id: input.next_project_id,
      title: input.title,
      note: input.note ?? null,
      sort_order: input.sort_order ?? Date.now(),
      source_task_id: null,
      extra_json: input.extra_json ?? null,
      created_at: timestamp,
      updated_at: timestamp,
      deleted_at: null,
      version: 1
    };
    commit({ type: "upsertNextIdea", payload: idea });
    persistMutation(
      { id: newMutationId(), entity: "next_idea", operation: "upsert", baseVersion: null, data: idea },
      { writes: [putLocal("nextIdeas", idea)] }
    );
  }

  function updateNextIdea(idea: NextIdea, changes: Partial<NextIdea>) {
    const next: NextIdea = {
      ...idea,
      ...changes,
      source_task_id: idea.source_task_id ?? null,
      updated_at: nowIso(),
      version: idea.version + 1
    };
    commit({ type: "upsertNextIdea", payload: next });
    const patch = pickMutationPatch(changes as Record<string, unknown>, NEXT_IDEA_PATCH_FIELDS);
    persistMutation(
      {
        id: newMutationId(),
        entity: "next_idea",
        operation: "upsert",
        baseVersion: idea.version,
        data: next,
        patch,
        ...extraPatchFor(patch, idea.extra_json)
      },
      { writes: [putLocal("nextIdeas", next)] }
    );
  }

  function deleteNextIdea(idea: NextIdea) {
    commit({ type: "purgeNextIdea", payload: idea.id });

    persistMutation(
      {
        id: newMutationId(),
        entity: "next_idea",
        operation: "delete",
        baseVersion: idea.version,
        data: { id: idea.id }
      },
      { writes: [deleteLocal("nextIdeas", idea.id)] }
    );
  }

  async function handleImport(filename: string, rows: ImportRow[]) {
    const result = await importRows(filename, rows);
    await syncNow();
    return result;
  }

  async function handleLogin(password: string) {
    await login(password);
    await completeAuth();
  }

  // First-run setup: /api/auth/setup stores the new passcode and signs in.
  async function handleSetup(password: string, setupToken: string) {
    await setupPassword(password, setupToken);
    await completeAuth();
  }

  async function completeAuth() {
    engine.markFullBootstrapPending();
    const session = await getSession();
    releaseLogoutBarrier(tabId);
    engine.resume();
    await engineIO.saveLocalSession(session);
    const local = await loadLocalSnapshot();
    engine.hydratePending(local.pendingMutations);
    const overlaid = replayPendingMutations(local, local.pendingMutations);
    const payload = {
      projects: overlaid.projects,
      tasks: overlaid.tasks,
      nextProjects: overlaid.nextProjects,
      nextIdeas: overlaid.nextIdeas,
      settings: overlaid.settings,
      pendingCount: compactPendingMutations(local.pendingMutations).length,
      lastSync: local.lastSync,
      syncEpoch: local.syncEpoch,
      syncCursor: local.syncCursor
    };
    commit({ type: "hydrateLocal", payload });
    commit({ type: "setSession", payload: session });
    await syncNow();
  }

  // Sign-out clears the local cache so the data isn't readable on a shared
  // device afterwards. Pending edits are flushed first; if any still can't
  // sync (offline), the user must explicitly accept losing them.
  async function handleLogout() {
    // A delete still on offer is part of what gets flushed below.
    settleUndo();
    const previousSession = stateRef.current.session;
    let remoteLoggedOut = false;
    let pending: Awaited<ReturnType<typeof engine.suspend>>;
    try {
      pending = await engine.suspend();
      if (navigator.onLine && pending.length > 0) pending = await engine.flushWhileSuspended();
    } catch (error) {
      engine.resume();
      commit({ type: "setError", payload: error instanceof Error ? `Sign out preparation failed: ${error.message}` : "Sign out preparation failed" });
      return;
    }
    // Flush while normal sync persistence is still allowed. The barrier begins
    // afterwards and the exclusive local-data lease below waits for any peer
    // commit that was already in flight before it rereads the durable outbox.
    beginLogoutBarrier(tabId);
    try {
      pending = await withLocalDataLease(() => getPendingMutations());
    } catch (error) {
      finishLogoutBarrier(tabId, false);
      engine.resume();
      commit({ type: "setError", payload: error instanceof Error ? `Sign out preparation failed: ${error.message}` : "Sign out preparation failed" });
      return;
    }
    const pendingCount = compactPendingMutations(pending).length;
    if (
      pendingCount > 0 &&
      !(await requestConfirm({
        title: m.settings.signOutPendingTitle(pendingCount),
        message: m.settings.signOutPendingConfirm,
        confirmLabel: m.settings.signOutDiscard,
        cancelLabel: m.settings.stayIn,
        danger: true
      }))
    ) {
      finishLogoutBarrier(tabId, false);
      engine.resume();
      if (navigator.onLine) engine.scheduleSync();
      return;
    }
    try {
      await withLocalDataLease(async () => {
        // Removing cached auth is a separate committed transaction. Even if the
        // later bulk reset fails, an offline restart cannot reuse the old grant.
        await saveLocalSession(null);
        try {
          await logout();
        } catch (error) {
          if (!(error instanceof AuthRequiredError)) throw error;
        }
        remoteLoggedOut = true;
        await resetLocalData();
      });
    } catch (error) {
      if (!remoteLoggedOut) {
        finishLogoutBarrier(tabId, false);
        engine.resume();
        if (previousSession) await engineIO.saveLocalSession(previousSession).catch(() => undefined);
        if (navigator.onLine) engine.scheduleSync();
        commit({ type: "setError", payload: error instanceof Error ? `Sign out failed: ${error.message}` : "Sign out failed" });
        return;
      }
      finishLogoutBarrier(tabId, true);
      applyLoggedOutState();
      commit({ type: "setError", payload: error instanceof Error ? `Local sign-out cleanup failed: ${error.message}` : "Local sign-out cleanup failed" });
      return;
    }
    finishLogoutBarrier(tabId, true);
    applyLoggedOutState();
  }

  function applyLoggedOutState() {
    // Nothing is left to take back once the local data is gone.
    pendingUndo.current = null;
    setUndoNotice(null);
    setHiddenTaskIds(new Set());
    engine.hydratePending([]);
    const empty = {
      projects: [],
      tasks: [],
      nextProjects: [],
      nextIdeas: [],
      settings: {},
      pendingCount: 0,
      lastSync: null,
      syncEpoch: null,
      syncCursor: null
    };
    commit({ type: "hydrateLocal", payload: empty });
    commit({ type: "setLastExport", payload: null });
    commit({ type: "setSession", payload: null });
    commit({ type: "setAuthRequired", payload: true });
  }

  const projects = useMemo(() => sortedProjects(state.projects), [state.projects]);
  const archivedProjects = useMemo(
    () =>
      state.projects
        .filter((project) => !project.deleted_at && project.archived === 1)
        .sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name)),
    [state.projects]
  );
  const tasks = useMemo(
    () => sortedTasks(hiddenTaskIds.size > 0 ? state.tasks.filter((task) => !hiddenTaskIds.has(task.id)) : state.tasks),
    [state.tasks, hiddenTaskIds]
  );
  // What deleting each project would purge, archived tasks included, so the
  // confirm step can say it. Internal project-cache rows aren't user tasks.
  const projectTaskCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const task of state.tasks) {
      if (!task.project_id || task.deleted_at || isProjectCacheTask(task)) continue;
      counts.set(task.project_id, (counts.get(task.project_id) ?? 0) + 1);
    }
    return counts;
  }, [state.tasks]);
  const nextProjects = useMemo(
    () =>
      state.nextProjects
        .filter((project) => !project.deleted_at && project.archived === 0)
        .sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name)),
    [state.nextProjects]
  );
  const nextIdeas = useMemo(
    () =>
      state.nextIdeas
        .filter((idea) => !idea.deleted_at)
        .sort((a, b) => a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at) || a.title.localeCompare(b.title)),
    [state.nextIdeas]
  );
  const pageProps: TaskPageProps = {
    projects,
    archivedProjects,
    tasks,
    nextProjects,
    nextIdeas,
    filters: state.filters,
    onFiltersChange: (filters) => commit({ type: "setFilters", payload: filters }),
    onCreateTask: createTask,
    onUpdateTask: updateTask,
    onDeleteTask: deleteTask,
    onMoveTasks: moveTasks,
    onCreateProject: createProject,
    onArchiveProject: archiveProject,
    onUnarchiveProject: unarchiveProject,
    onDeleteProject: deleteProject,
    onRenameProject: renameProject,
    onCreateNextProject: createNextProject,
    onUpdateNextProject: updateNextProject,
    onDeleteNextProject: deleteNextProject,
    onCreateNextIdea: createNextIdea,
    onUpdateNextIdea: updateNextIdea,
    onDeleteNextIdea: deleteNextIdea
  };

  // A nav pick from the Dock, the sidebar or the drawer.
  function navigate(tab: TabId, leftAt?: number) {
    if (tab === stateRef.current.currentTab) {
      reselectTab(tab);
      return;
    }
    switchTab(
      tab,
      () => {
        focusedNextIdea.current = null;
        if (tab === "today" && stateRef.current.selectedDate !== null) {
          // Today opens on today; the spot left on another day isn't there.
          delete scrollMemory.current.today;
          commit({ type: "setSelectedDate", payload: null });
        }
      },
      leftAt
    );
  }
  const openDay = (date: string) =>
    switchTab("today", () => {
      delete scrollMemory.current.today;
      selectDate(date);
    });
  const openIdea = (id: string) =>
    switchTab("next", () => {
      delete scrollMemory.current.next;
      focusedNextIdea.current = id;
    });
  const settingsProps = {
    taskCount: visibleTasks(state.tasks).length,
    projectCount: visibleProjects(state.projects).length,
    pendingCount: state.pendingCount,
    online: state.online,
    syncStatus: state.syncStatus,
    lastSync: state.lastSync,
    lastExport: state.lastExport,
    syncError: state.error,
    conflicts: state.conflicts,
    session: state.session,
    worklogOverview: summarizeWorklogOverview(visibleTasks(state.tasks)),
    onImport: handleImport,
    onExported: (timestamp: string) => commit({ type: "setLastExport", payload: timestamp }),
    onSync: syncNow,
    onForceResync: () => {
      settleUndo();
      void forceFullResync();
    },
    onLogout: () => void handleLogout()
  };

  if (state.authRequired) {
    return <LoginPage onLogin={handleLogin} onSetup={handleSetup} />;
  }

  if (skin === "folio") {
    return (
      <>
        <FolioApp
          tab={state.currentTab}
          onNav={navigate}
          rememberedScroll={(tab) => scrollMemory.current[tab] ?? 0}
          pageProps={pageProps}
          selectedDate={state.selectedDate}
          onDateChange={selectDate}
          onOpenDay={openDay}
          projectTaskCounts={projectTaskCounts}
          initialIdeaId={focusedNextIdea.current}
          onOpenIdea={openIdea}
          settings={settingsProps}
          undoNotice={undoNotice}
          typing={typing}
          onUndo={takeBackUndo}
          onExpireUndo={expireUndo}
          offerUndo={offerUndo}
          purgeTask={purgeTask}
          status={{
            online: state.online,
            pendingCount: state.pendingCount,
            syncStatus: state.syncStatus,
            error: state.error,
            conflicts: state.conflicts.length
          }}
          onSync={syncNow}
        />
        <ConfirmHost />
      </>
    );
  }

  return (
    <div className="app-shell">
      {state.currentTab === "today" ? <TodayPage {...pageProps} selectedDate={state.selectedDate} onDateChange={selectDate} /> : null}
      {state.currentTab === "calendar" ? (
        <CalendarPage
          {...pageProps}
          initialDate={state.selectedDate}
          onOpenDay={openDay}
        />
      ) : null}
      {state.currentTab === "projects" ? <ProjectsPage {...pageProps} projectTaskCounts={projectTaskCounts} /> : null}
      {state.currentTab === "next" ? <NextPage {...pageProps} initialIdeaId={focusedNextIdea.current} /> : null}
      {state.currentTab === "search" ? <SearchPage {...pageProps} onOpenIdea={openIdea} /> : null}
      {state.currentTab === "settings" ? (
        <SettingsPage {...settingsProps} />
      ) : null}
      <UndoToast notice={undoNotice} hidden={typing} onUndo={takeBackUndo} onExpire={expireUndo} />
      {/* The same slot above the Dock; the undo bar has it first. */}
      <OfflineBanner
        online={state.online}
        pendingCount={state.pendingCount}
        syncStatus={state.syncStatus}
        error={state.error}
        held={undoNotice !== null || typing}
        onSync={syncNow}
        onOpenSettings={() => switchTab("settings")}
      />
      <ConfirmHost />
      <BottomNav
        current={state.currentTab}
        onChange={(tab) => navigate(tab)}
      />
    </div>
  );
}
