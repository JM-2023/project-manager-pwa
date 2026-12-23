import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import type { ImportField } from "./excelMapping";
import type { DailyJudgement } from "./progress";
import type { TaskPriority, TaskStatus } from "./types";

/**
 * UI language. "en" is the default; the preference is a device-local display
 * setting stored like the theme (default value keeps the key absent). Only the
 * interface chrome translates — task data and the Excel worklog headers are a
 * fixed contract and never follow this setting.
 */
export type Language = "en" | "zh";

export type PeriodNoun = "week" | "month" | "year";

const STORAGE_KEY = "pm:lang";

function isLanguage(value: unknown): value is Language {
  return value === "en" || value === "zh";
}

export function getStoredLanguage(): Language {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return isLanguage(raw) ? raw : "en";
  } catch {
    return "en";
  }
}

export function setStoredLanguage(lang: Language): void {
  try {
    if (lang === "en") {
      localStorage.removeItem(STORAGE_KEY);
    } else {
      localStorage.setItem(STORAGE_KEY, lang);
    }
  } catch {
    /* storage may be unavailable (private mode); the in-memory state still applies */
  }
}

/** Mirror the language onto the document (lang attribute + title), like applyTheme. */
export function applyLanguage(lang: Language): void {
  document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
  document.title = MESSAGES[lang].appTitle;
}

/**
 * English UI strings use title case (Apple HIG style): every word capitalised
 * except articles, coordinating conjunctions and prepositions, which stay
 * lowercase unless they open or close the label. Nouns interpolated through
 * `plural` are therefore passed capitalised. Multi-sentence prose — the
 * settings hints, confirm dialogs and empty-state paragraphs — stays sentence
 * case; title-casing a paragraph is not a thing.
 */
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

const en = {
  appTitle: "Project Manager",
  nav: {
    label: "Main Navigation",
    today: "Today",
    projects: "Projects",
    calendar: "Calendar",
    next: "Next",
    search: "Search",
    settings: "Settings"
  },
  common: {
    noProject: "No Project",
    unknownProject: "Unknown Project",
    project: "Project",
    notes: "Notes",
    cancel: "Cancel",
    confirm: "Confirm",
    delete: "Delete",
    archive: "Archive",
    rename: "Rename"
  },
  status: {
    inbox: "Inbox",
    todo: "To Do",
    doing: "Doing",
    waiting: "Waiting",
    blocked: "Blocked",
    done: "Done",
    cancelled: "Cancelled"
  } satisfies Record<TaskStatus, string>,
  priority: {
    low: "Low",
    medium: "Medium",
    high: "High",
    urgent: "Urgent"
  } satisfies Record<TaskPriority, string>,
  judgement: {
    blocked: "Has Blockers",
    coreStrong: "Core on Track",
    hasOutput: "Output Made",
    low: "Low Progress"
  } satisfies Record<DailyJudgement, string>,
  offline: {
    offline: "Offline",
    syncing: (n: number) => (n > 0 ? `Syncing ${plural(n, "Change")}` : "Syncing"),
    queued: (n: number) => `${plural(n, "Change")} Queued`,
    pending: (n: number) => `${plural(n, "Change")} Pending`,
    synced: "Synced",
    syncNow: "Sync Now",
  },
  undo: {
    action: "Undo",
    deleted: (title: string) => (title ? `Deleted “${title}”` : "Deleted Empty Task"),
    moved: (n: number, date: string) => (n === 1 ? `Moved to ${date}` : `${plural(n, "Task")} Moved to ${date}`)
  },
  today: {
    title: "Today",
    subtitle: (n: number, done: number) => `${plural(n, "Task")} · ${done} Done`,
    addTask: "Add Task",
    rollover: "Roll Over Unfinished",
    rolloverAria: "Move This Day's Unfinished Tasks to the Next Day",
    prevDay: "Previous Day",
    nextDay: "Next Day",
    backToToday: "Return to Today"
  },
  progress: {
    heroAria: (pct: number) => `Weighted Progress ${pct}%`,
    /* Rendered uppercase by CSS — source casing never shows. */
    weighted: "Weighted progress",
    core: "Core task progress",
  },
  taskTable: {
    importance: "Importance",
    date: "Date",
    task: "Task",
    /* output / blocker / nextStep are uppercased by .tt-label — left as-is. */
    output: "Today's output",
    blocker: "Blocked on",
    nextStep: "Next Step",
    done: "Done",
    doneAt: (time: string) => `Done ${time}`,
  },
  composer: {
    importance: { 1: "1 Core", 2: "2 Maintain", 3: "3 Optional", 4: "4 Defer" } as Record<1 | 2 | 3 | 4, string>,
    createTask: "Create Task",
    newProject: "New Project",
  },
  projectsPage: {
    title: "Projects",
    subtitle: (n: number, pct: number) => `${plural(n, "Task")} · Average ${pct}%`
  },
  projectList: {
    archived: "Archived",
    confirmDelete: "Confirm Delete",
    options: "Options",
    restore: (name: string) => `Restore ${name}`,
    restoreTitle: "Move Back to Projects"
  },
  next: {
    title: "Next",
    subtitle: (n: number) => `${n} Saved Ideas and Future Tasks`,
    newProject: "New Next Project",
    addIdea: "Add an Idea",
    deleteIdea: "Delete Next Idea",
    boardAria: "Next Idea Board"
  },
  search: {
    title: "Search",
    scope: "Search In",
    tasks: "Tasks",
    openIdea: "Open Idea",
    subtitle: (tasks: number, ideas: number) => `${tasks} Matching Tasks · ${ideas} Next Ideas`,
    placeholder: "Search Projects, Tasks, Output, Blockers",
    importance: "Importance",
    progress: "Progress",
    group: "Idea Group",
    nextIdeas: "Next ideas",
  },
  calendar: {
    title: "Calendar",
    viewAria: "View",
    metricAria: "Completion Metric",
    week: "Week",
    month: "Month",
    year: "Year",
    weighted: "Weighted",
    /* doneRate also labels the metric SegControl, which is NOT uppercased, so
       it carries title case; weightedCompletion only ever renders inside the
       uppercased .cal-summary__label. */
    doneRate: "Done Rate",
    tasks: "Tasks",
    done: "Done",
    output: "Output",
    blocked: "Blocked",
    /* vsLast / bestDay / bestWeek / bestMonth / activeDays / coreFocus are
       StatChip labels — .cal-stat > span uppercases them. The <small> hints
       beside them are not uppercased, so those do carry title case. */
    vsLast: (p: PeriodNoun) => `vs last ${p}`,
    pt: (delta: number) => `${delta > 0 ? "+" : ""}${delta} pt`,
    activeDays: "Active days",
    more: (n: number) => `+${n} More`,
    blockers: "Blockers",
  },
  theme: {
    label: "Theme",
    light: "Light",
    dark: "Dark",
    system: "System"
  },
  settings: {
    title: "Settings",
    recordDays: "Days Tracked",
    taskCount: "Tasks",
    outputDays: "Days with Output",
    projects: "Projects",
    lastSync: "Last Sync",
    lastExport: "Last Export",
    never: "Never",
    diagnosticsEmpty: "Nothing recorded yet.",
    copyDiagnostics: "Copy log",
    diagnosticsCopied: "Copied",
    clearDiagnostics: "Clear",
    background: "Background",
    languageHint: "Applies to the entire interface. Task data and Excel headers stay unchanged.",
    syncNow: "Sync Now",
    downloadJson: "Download JSON Backup",
    restoreJson: "Restore from JSON",
    restoring: "Restoring",
    backupHint:
      "The JSON backup contains every field of every project, task, and Next idea. Restoring merges the file into the cloud data (matching records are overwritten, nothing is deleted).",
    restoreTitle: "Restore from This Backup?",
    restoreConfirm: (projects: number, tasks: number, nextProjects: number, nextIdeas: number) =>
      `Merges ${plural(projects, "project")}, ${plural(tasks, "task")}, ${plural(nextProjects, "Next project")} and ${plural(nextIdeas, "idea")} into the cloud. Records with the same ID are overwritten; nothing is deleted.`,
    restoreAction: "Restore",
    restoreDone: (projects: number, tasks: number, nextProjects: number, nextIdeas: number) =>
      `Restored ${projects} projects, ${tasks} tasks, ${nextProjects} Next projects, ${nextIdeas} ideas.`,
    restoreInvalid: "This File Is Not a Valid Backup JSON.",
    restoreFailed: "Restore Failed",
    backupDownloaded: "Backup Downloaded.",
    backupFailed: "Backup Failed",
    passcodeHint:
      "Change the 4-digit sign-in passcode. It takes effect immediately; the old passcode — including the initial one from deployment — stops working. Other signed-in devices are signed out.",
    signOut: "Sign Out",
    signOutPendingTitle: (n: number) => `Sign Out with ${plural(n, "Unsynced Change")}?`,
    signOutPendingConfirm: "They are saved only on this device and will be lost when you sign out.",
    signOutDiscard: "Discard and Sign Out",
    stayIn: "Stay Signed In"
  },
  importer: {
    pick: "Import Excel",
    reading: "Reading",
    worksheet: "Worksheet",
    columnsDetected: (n: number) => `${plural(n, "Column")} Detected`,
    headerRow: (n: number) => `Header Row ${n}`,
    rowsReady: (n: number) => `${plural(n, "Task Row")} Ready`,
    confirmImport: "Confirm Import",
    noRows: "No Mapped Task Rows Found.",
    importedSummary: (rows: number, created: number, updated: number, skipped: number) =>
      `Imported ${rows} rows. Created ${created}, updated ${updated}, skipped ${skipped}.`,
    couldNotRead: "Could Not Read Workbook",
    emptyWorkbook: "Workbook Does Not Contain Any Worksheets.",
    importFailed: "Import Failed",
    fields: {
      skip: "Skip",
      id: "ID",
      external_key: "External Key",
      project: "Project",
      title: "Title",
      status: "Status",
      priority: "Priority",
      importance: "Importance",
      due_date: "Due Date",
      start_date: "Start Date",
      next_action: "Next Action",
      notes: "Notes",
      description: "Description",
      progress: "Progress",
      blocker: "Blocker",
      output: "Output"
    } satisfies Record<ImportField, string>
  },
  exporter: {
    export: "Export Excel",
    working: "Working",
    exportR2: "Export + R2",
    downloaded: "Export Downloaded.",
    downloadedUploaded: "Export Downloaded and Uploaded.",
    exportFailed: "Export Failed"
  },
  login: {
    keypadAria: "Password Keypad",
    welcome: "Welcome Back",
    enterPasscode: "Enter Your 4-Digit Passcode",
    setTitle: "Set Your Passcode",
    choosePasscode: "Choose a 4-Digit Passcode",
    confirmTitle: "Confirm Passcode",
    reenterSame: "Enter the Same Passcode Again",
    wrongPasscode: "Wrong Passcode — Try Again",
    mismatch: "Passcodes Didn't Match — Try Again",
    couldNotSave: "Could Not Save Passcode",
    setupToken: "Setup Token",
    setupTokenHint: "Enter the One-Time Setup Token from Your Deployment Settings",
    setupUnavailable: "First-Run Setup Is Disabled Until SETUP_TOKEN Is Configured",
    clear: "Clear",
    deleteKey: "Delete"
  },
  passcode: {
    dialogAria: "Change Passcode",
    currentTitle: "Change Passcode",
    currentSub: "Enter Your Current Passcode",
    nextTitle: "New Passcode",
    nextSub: "Choose a New 4-Digit Passcode",
    confirmTitle: "Confirm Passcode",
    confirmSub: "Enter the New Passcode Again",
    doneTitle: "Passcode Updated",
    doneSub: "Use It Next Time You Sign In",
    wrong: "Wrong Passcode — Try Again",
    mismatch: "Passcodes Didn't Match — Try Again",
    couldNotUpdate: "Could Not Update Passcode"
  }
};

export type Messages = typeof en;

const ZH_VS_LAST: Record<PeriodNoun, string> = { week: "较上周", month: "较上月", year: "较去年" };

const zh: Messages = {
  appTitle: "项目管理",
  nav: {
    label: "主导航",
    today: "今天",
    projects: "项目",
    calendar: "日历",
    next: "想法",
    search: "搜索",
    settings: "设置"
  },
  common: {
    noProject: "无项目",
    unknownProject: "未知项目",
    project: "项目",
    notes: "备注",
    cancel: "取消",
    confirm: "确认",
    delete: "删除",
    archive: "归档",
    rename: "重命名"
  },
  status: {
    inbox: "收件箱",
    todo: "待办",
    doing: "进行中",
    waiting: "等待",
    blocked: "卡住",
    done: "完成",
    cancelled: "已取消"
  },
  priority: {
    low: "低",
    medium: "中",
    high: "高",
    urgent: "紧急"
  },
  judgement: {
    blocked: "有卡点",
    coreStrong: "核心推进好",
    hasOutput: "有产出",
    low: "低推进"
  },
  offline: {
    offline: "离线",
    syncing: (n) => (n > 0 ? `正在同步 ${n} 项更改` : "同步中"),
    queued: (n) => `${n} 项更改排队中`,
    pending: (n) => `${n} 项更改待同步`,
    synced: "已同步",
    syncNow: "立即同步",
  },
  undo: {
    action: "撤销",
    deleted: (title) => (title ? `已删除「${title}」` : "已删除空白任务"),
    moved: (n, date) => (n === 1 ? `已移到 ${date}` : `${n} 个任务已移到 ${date}`)
  },
  today: {
    title: "今天",
    subtitle: (n, done) => `${n} 个任务 · 完成 ${done}`,
    addTask: "添加任务",
    rollover: "顺延未完成",
    rolloverAria: "把当天未完成的任务移到后一天",
    prevDay: "前一天",
    nextDay: "后一天",
    backToToday: "回到今天"
  },
  progress: {
    heroAria: (pct) => `加权推进 ${pct}%`,
    weighted: "加权推进",
    core: "核心任务进度",
  },
  taskTable: {
    importance: "重要程度",
    date: "日期",
    task: "任务",
    output: "今日产出",
    blocker: "卡住的地方",
    nextStep: "明天第一步",
    done: "完成",
    doneAt: (time) => `完成于 ${time}`,
  },
  composer: {
    importance: { 1: "1 核心", 2: "2 维持", 3: "3 可选", 4: "4 暂缓" },
    createTask: "创建任务",
    newProject: "新项目",
  },
  projectsPage: {
    title: "项目",
    subtitle: (n, pct) => `${n} 个任务 · 平均推进 ${pct}%`
  },
  projectList: {
    archived: "已归档",
    confirmDelete: "确认删除",
    options: "操作",
    restore: (name) => `恢复 ${name}`,
    restoreTitle: "移回项目列表"
  },
  next: {
    title: "想法",
    subtitle: (n) => `${n} 条已保存的想法与未来任务`,
    newProject: "新想法分组",
    addIdea: "添加想法",
    deleteIdea: "删除想法",
    boardAria: "想法看板"
  },
  search: {
    title: "搜索",
    scope: "搜索范围",
    tasks: "任务",
    openIdea: "打开想法",
    subtitle: (tasks, ideas) => `${tasks} 个匹配任务 · ${ideas} 条想法`,
    placeholder: "搜索项目、任务、产出、卡点",
    importance: "重要度",
    progress: "进度",
    group: "想法分组",
    nextIdeas: "想法",
  },
  calendar: {
    title: "日历",
    viewAria: "视图",
    metricAria: "完成度指标",
    week: "周",
    month: "月",
    year: "年",
    weighted: "加权",
    doneRate: "完成率",
    tasks: "任务",
    done: "完成",
    output: "产出",
    blocked: "卡点",
    vsLast: (p) => ZH_VS_LAST[p],
    pt: (delta) => `${delta > 0 ? "+" : ""}${delta} 分`,
    activeDays: "活跃天数",
    more: (n) => `还有 ${n} 个`,
    blockers: "卡点记录",
  },
  theme: {
    label: "主题",
    light: "浅色",
    dark: "深色",
    system: "系统"
  },
  settings: {
    title: "设置",
    recordDays: "记录天数",
    taskCount: "任务数",
    outputDays: "明确产出天数",
    projects: "项目数",
    lastSync: "上次同步",
    lastExport: "上次导出",
    never: "从未",
    diagnosticsEmpty: "暂无记录。",
    copyDiagnostics: "复制记录",
    diagnosticsCopied: "已复制",
    clearDiagnostics: "清空",
    background: "背景",
    languageHint: "作用于整个界面。任务数据与 Excel 表头不受影响。",
    syncNow: "立即同步",
    downloadJson: "下载 JSON 备份",
    restoreJson: "从 JSON 恢复",
    restoring: "恢复中",
    backupHint: "JSON 备份包含所有项目、任务和想法的完整字段。恢复时会把文件合并进云端数据（同 ID 记录被覆盖，不会删除任何数据）。",
    restoreTitle: "从这个备份恢复？",
    restoreConfirm: (projects, tasks, nextProjects, nextIdeas) =>
      `将把 ${projects} 个项目、${tasks} 个任务、${nextProjects} 个想法分组和 ${nextIdeas} 条想法合并进云端。同 ID 记录会被覆盖，不会删除任何数据。`,
    restoreAction: "恢复",
    restoreDone: (projects, tasks, nextProjects, nextIdeas) =>
      `已恢复 ${projects} 个项目、${tasks} 个任务、${nextProjects} 个想法分组、${nextIdeas} 条想法。`,
    restoreInvalid: "该文件不是有效的备份 JSON。",
    restoreFailed: "恢复失败",
    backupDownloaded: "备份已下载。",
    backupFailed: "备份失败",
    passcodeHint: "修改登录密码（4 位数字）。修改后立即生效，旧密码——包括部署时自带的初始密码——将不再可用，其他已登录设备会被登出。",
    signOut: "退出登录",
    signOutPendingTitle: (n) => `有 ${n} 项更改未同步，仍要退出？`,
    signOutPendingConfirm: "这些更改只保存在本机，退出登录后会丢失。",
    signOutDiscard: "丢弃并退出",
    stayIn: "保持登录"
  },
  importer: {
    pick: "导入 Excel",
    reading: "读取中",
    worksheet: "工作表",
    columnsDetected: (n) => `检测到 ${n} 列`,
    headerRow: (n) => `表头行 ${n}`,
    rowsReady: (n) => `${n} 行任务待导入`,
    confirmImport: "确认导入",
    noRows: "没有可导入的任务行。",
    importedSummary: (rows, created, updated, skipped) => `已导入 ${rows} 行：新建 ${created}，更新 ${updated}，跳过 ${skipped}。`,
    couldNotRead: "无法读取工作簿",
    emptyWorkbook: "工作簿中没有工作表。",
    importFailed: "导入失败",
    fields: {
      skip: "跳过",
      id: "ID",
      external_key: "外部键",
      project: "项目",
      title: "标题",
      status: "状态",
      priority: "优先级",
      importance: "重要程度",
      due_date: "截止日期",
      start_date: "开始日期",
      next_action: "下一步",
      notes: "备注",
      description: "描述",
      progress: "进度",
      blocker: "卡点",
      output: "产出"
    }
  },
  exporter: {
    export: "导出 Excel",
    working: "处理中",
    exportR2: "导出 + R2",
    downloaded: "已导出到本机。",
    downloadedUploaded: "已导出到本机并上传云端。",
    exportFailed: "导出失败"
  },
  login: {
    keypadAria: "密码键盘",
    welcome: "欢迎回来",
    enterPasscode: "输入 4 位数字密码",
    setTitle: "设置密码",
    choosePasscode: "设置一个 4 位数字密码",
    confirmTitle: "确认密码",
    reenterSame: "再次输入相同的密码",
    wrongPasscode: "密码错误，请重试",
    mismatch: "两次输入不一致，请重试",
    couldNotSave: "密码保存失败",
    setupToken: "初始化令牌",
    setupTokenHint: "请输入部署设置中的一次性初始化令牌",
    setupUnavailable: "请先在部署环境中配置 SETUP_TOKEN",
    clear: "清空",
    deleteKey: "删除"
  },
  passcode: {
    dialogAria: "修改密码",
    currentTitle: "修改密码",
    currentSub: "输入当前密码",
    nextTitle: "新密码",
    nextSub: "设置新的 4 位数字密码",
    confirmTitle: "确认新密码",
    confirmSub: "再次输入新密码",
    doneTitle: "密码已更新",
    doneSub: "下次登录请使用新密码",
    wrong: "当前密码错误，请重试",
    mismatch: "两次输入不一致，请重试",
    couldNotUpdate: "密码更新失败"
  }
};

export const MESSAGES: Record<Language, Messages> = { en, zh };

interface I18nContextValue {
  lang: Language;
  setLang: (lang: Language) => void;
  m: Messages;
}

const I18nContext = createContext<I18nContextValue | null>(null);

let transitionToken = 0;

/**
 * Run the language swap inside a View Transition, same mechanism as the theme
 * toggle: one snapshot of the old frame morphs into the new one (the
 * lang-switching rules in app.css add a soft blur "refocus" on top of the
 * cross-fade). Falls back to an instant swap when the API is missing or
 * reduced motion is on.
 */
function swapLanguageAnimated(swap: () => void): void {
  const root = document.documentElement;
  const animatable =
    typeof document.startViewTransition === "function" &&
    !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!animatable) {
    swap();
    return;
  }
  // .lang-switching freezes per-element transitions beneath the snapshot and
  // scopes the blur keyframes; the token keeps a rapid re-toggle from
  // stripping the class mid-transition.
  const token = ++transitionToken;
  root.classList.add("lang-switching");
  document
    .startViewTransition(swap)
    .finished.catch(() => undefined)
    .finally(() => {
      if (token === transitionToken) root.classList.remove("lang-switching");
    });
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Language>(getStoredLanguage);

  // Reconcile the document attributes with React state on mount and change,
  // in case the boot script and stored value drifted.
  useEffect(() => {
    applyLanguage(lang);
  }, [lang]);

  const setLang = useCallback(
    (next: Language) => {
      if (next === lang) {
        return;
      }
      swapLanguageAnimated(() => {
        // flushSync: the DOM must reach its final (translated) state inside
        // the view transition callback, or the new snapshot captures a frame
        // of the old language.
        flushSync(() => {
          setStoredLanguage(next);
          setLangState(next);
        });
      });
    },
    [lang]
  );

  const value = useMemo<I18nContextValue>(() => ({ lang, setLang, m: MESSAGES[lang] }), [lang, setLang]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const context = useContext(I18nContext);
  if (!context) {
    throw new Error("useI18n must be used within an I18nProvider");
  }
  return context;
}
