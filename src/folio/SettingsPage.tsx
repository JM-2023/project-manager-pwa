import { Copy, Eraser } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { BackupControls } from "../components/BackupControls";
import { ChangePasscode } from "../components/ChangePasscode";
import { ExportButton } from "../components/ExportButton";
import { ImportWizard } from "../components/ImportWizard";
import { SyncDiagnostics } from "../components/SyncDiagnostics";
import { useI18n, type Language } from "../lib/i18n";
import { setMotionPreference, useMotionPreference, type MotionPreference } from "../lib/motionPref";
import { recolorPage, setFolioPalette, useFolioPalette } from "../lib/skin";
import { useTheme, type ThemePreference } from "../lib/theme";
import { usePresence } from "../lib/usePresence";
import type { ImportResponse, ImportRow, MutationConflict, SessionResponse } from "../lib/types";
import type { WorklogOverview } from "../lib/progress";
import type { SyncStatus } from "../state/appStore";
import { Fold, Seg } from "./controls";
import { hue, OUTPUT, PROGRESS } from "./hue";
import { Icon } from "./Icon";
import { useFolioStrings } from "./strings";
import { FOLIO_PALETTES, type FolioPalette } from "./tokens";
import { boxOf, useSelectionGlide } from "./useSelectionGlide";

export interface FolioSettingsProps {
  taskCount: number;
  projectCount: number;
  pendingCount: number;
  online: boolean;
  syncStatus: SyncStatus;
  lastSync: string | null;
  lastExport: string | null;
  syncError: string | null;
  conflicts: MutationConflict[];
  session: SessionResponse | null;
  worklogOverview: WorklogOverview;
  onImport: (filename: string, rows: ImportRow[]) => Promise<ImportResponse>;
  onExported: (timestamp: string) => void;
  onSync: () => void;
  onForceResync: () => void;
  onLogout: () => void;
}

const THEMES: ThemePreference[] = ["light", "dark", "system"];
const MOTIONS: MotionPreference[] = ["full", "reduce", "system"];
const LANGS: Array<{ id: Language; label: string }> = [
  { id: "zh", label: "中文" },
  { id: "en", label: "English" }
];
/** The colourful palette shows a few of its hues instead of one accent. */
const SPECTRUM_DOTS = ["#f0c77c", "#9dbbf2", "#f6a78f", "#cdafe8", "#7ad2d6", "#8bd8ab"];
/** Clearing this device waits this long, as a strip of ticks, for an undo. */
const CLEAR_MS = 5000;
const CLEAR_TICKS = 20;

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="f-sec" aria-label={title}>
      <h2 className="f-sec__h">{title}</h2>
      {hint ? <p className="f-sec__hint">{hint}</p> : null}
      <div className="f-sec__rows">{children}</div>
    </section>
  );
}

function Row({ title, hint, children, className }: { title: ReactNode; hint?: ReactNode; children?: ReactNode; className?: string }) {
  return (
    <div className={`f-srow${className ? ` ${className}` : ""}`}>
      <div className="f-slab">
        <b>{title}</b>
        {hint ? <span>{hint}</span> : null}
      </div>
      {children}
    </div>
  );
}

/** A palette as a small page of its own: paper, an ink band, a line of text, its accent. */
function PalettePage({ p }: { p: FolioPalette }) {
  return (
    <span className="f-pal__pic" aria-hidden="true" style={{ background: p.t }}>
      <span className="f-pal__line" style={{ width: "38%", background: p.p }} />
      <span className="f-pal__band" style={{ background: p.p }}>
        {Array.from({ length: 12 }, (_, i) => (
          <span key={i} style={{ height: i % 5 === 0 ? 9 : 6, background: i < 8 ? p.t : `color-mix(in srgb, ${p.t} 30%, ${p.p})` }} />
        ))}
      </span>
      <span className="f-pal__dots">
        {(p.chroma ? SPECTRUM_DOTS : [p.a]).map((c) => (
          <span key={c} style={{ background: c }} />
        ))}
      </span>
    </span>
  );
}

export function FolioSettings({
  pendingCount,
  online,
  syncStatus,
  lastSync,
  lastExport,
  syncError,
  conflicts,
  session,
  onImport,
  onExported,
  onSync,
  onForceResync,
  onLogout
}: FolioSettingsProps) {
  const { f, lang } = useFolioStrings();
  const { m, setLang } = useI18n();
  const palette = useFolioPalette();
  const [theme, setTheme] = useTheme();
  const motion = useMotionPreference();
  const passcodeEnabled = session?.features.authMode === "local_password";
  const r2Enabled = Boolean(session?.features.r2Backups);
  const [changingPasscode, setChangingPasscode] = useState(false);
  const passcodeOverlay = usePresence(changingPasscode, 360);
  const [diagOpen, setDiagOpen] = useState(false);

  const locale = lang === "zh" ? "zh-CN" : "en-US";
  const stamp = (iso: string | null) =>
    iso ? new Date(iso).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" }) : f.settings.never;
  const syncing = syncStatus === "syncing" || syncStatus === "loading";
  const offline = !online || syncStatus === "offline";
  const lastSyncShort = (() => {
    if (!lastSync) return f.settings.never;
    const d = new Date(lastSync);
    const sameDay = d.toDateString() === new Date().toDateString();
    return sameDay
      ? d.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit", hour12: false })
      : d.toLocaleDateString(locale, { month: "short", day: "numeric" });
  })();
  const syncLine = offline ? f.settings.offline : syncing ? `${f.settings.syncing}…` : f.settings.synced(lastSyncShort);
  const syncSub = offline ? m.offline.offline : pendingCount > 0 ? f.settings.syncHintPending(pendingCount) : f.settings.syncSub;
  const syncDot = offline || syncError ? "var(--f-accent)" : syncing || pendingCount > 0 ? hue(OUTPUT, "var(--f-muted)") : hue(PROGRESS, "var(--f-ink)");

  // The sync arrow turns a full circle each time it is pressed.
  const [spin, setSpin] = useState(0);

  /* ---------- palettes: the pick glides from page to page ---------- */

  const palRef = useRef<HTMLDivElement | null>(null);
  const glide = useSelectionGlide(palette, () => boxOf(palRef.current?.querySelector<HTMLElement>('[aria-checked="true"]')));

  /* ---------- clearing this device: it happens unless undone ---------- */

  const [clearLeft, setClearLeft] = useState<number | null>(null);
  const forceRef = useRef(onForceResync);
  forceRef.current = onForceResync;
  useEffect(() => {
    if (clearLeft === null) return;
    const started = performance.now();
    const from = clearLeft;
    const timer = window.setInterval(() => {
      const left = Math.max(0, from - (performance.now() - started));
      if (left <= 0) {
        window.clearInterval(timer);
        setClearLeft(null);
        forceRef.current();
        return;
      }
      setClearLeft(left);
    }, CLEAR_MS / CLEAR_TICKS);
    return () => window.clearInterval(timer);
    // Started once per countdown; the interval keeps its own clock.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clearLeft === null]);
  const clearLit = clearLeft === null ? 0 : Math.ceil((clearLeft / CLEAR_MS) * CLEAR_TICKS);

  const eyebrow = passcodeEnabled ? f.settings.eyebrow(true) : session?.user.email ?? f.settings.eyebrow(false);

  return (
    <main className="page-content f-page f-settings">
      <header className="f-head">
        <div className="f-head__text">
          <span className="f-eyebrow">{eyebrow}</span>
          <h1 className="f-h1">{f.nav.settings}</h1>
        </div>
      </header>

      <Section title={f.settings.appearance} hint={f.settings.appearanceHint}>
        <div className="f-pal">
          <span className="f-pal__label">{f.settings.palette}</span>
          <div ref={palRef} role="radiogroup" aria-label={f.settings.palette} className="f-pal__grid f-glideHost">
            <span ref={glide.slabRef} className="f-glide" aria-hidden="true">
              <span ref={glide.blobRef} className="f-glide__blob">
                <span ref={glide.glowRef} className="f-glide__glow" />
              </span>
            </span>
            {FOLIO_PALETTES.map((p) => {
              const on = p.id === palette;
              const name = f.settings.paletteNames[p.id] ?? p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  className="f-btn f-pal__item f-press2"
                  onClick={() => {
                    if (!on) setFolioPalette(p.id);
                  }}
                >
                  <PalettePage p={p} />
                  <span className="f-pal__name">
                    <span className="f-ellipsis" style={{ fontWeight: on ? 600 : 400 }}>
                      {name}
                    </span>
                    {on ? <Icon name="check" size={14} stroke={2.4} className="f-pal__check" /> : null}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
        <Row title={f.settings.theme} hint={f.settings.themeHint}>
          <Seg
            ariaLabel={f.settings.theme}
            value={theme}
            itemWidth={64}
            onChange={(value) => {
              if (value === theme) return;
              recolorPage();
              setTheme(value);
            }}
            options={THEMES.map((id) => ({ id, label: m.theme[id] }))}
          />
        </Row>
        <Row title={f.settings.language} hint={f.settings.languageHint}>
          <Seg
            ariaLabel={f.settings.language}
            value={lang}
            itemWidth={80}
            onChange={setLang}
            options={LANGS.map((option) => ({ id: option.id, label: <span lang={option.id === "zh" ? "zh-CN" : "en"}>{option.label}</span> }))}
          />
        </Row>
        <Row title={f.settings.motion} hint={<span key={motion} className="f-fadein">{f.settings.motionHint[motion]}</span>}>
          <Seg
            ariaLabel={f.settings.motion}
            value={motion}
            itemWidth={64}
            onChange={setMotionPreference}
            options={MOTIONS.map((id) => ({ id, label: f.settings.motionOpts[id] }))}
          />
        </Row>
      </Section>

      <Section title={f.settings.sync}>
        {syncError || conflicts.length > 0 ? (
          <div className="f-srow f-srow--alert" role="alert">
            <div className="f-slab">
              <b className="f-slab__hung">
                <span className="f-sync__dot" aria-hidden="true" style={{ background: "var(--f-accent)" }} />
                {syncError ? f.settings.errorTitle : f.settings.conflicts}
              </b>
              {syncError ? <span>{syncError}</span> : null}
              {conflicts.map((conflict) => (
                <span key={`${conflict.id}:${conflict.reason}`} className="f-mono">
                  {[conflict.entity, conflict.recordId, conflict.reason].filter(Boolean).join(" · ")}
                </span>
              ))}
            </div>
          </div>
        ) : null}
        <div className="f-srow">
          <div className="f-slab">
            <b role="status" className="f-slab__hung">
              <span className="f-sync__dot" aria-hidden="true" style={{ background: syncDot }} />
              {syncLine}
            </b>
            <span>{syncSub}</span>
          </div>
          <button
            type="button"
            className="f-btn f-fb f-press"
            onClick={() => {
              setSpin((s) => s + 1);
              onSync();
            }}
            disabled={syncing}
          >
            <span className="f-fb__spin" style={{ transform: `rotate(${spin * 360}deg)` }}>
              <Icon name="sync" size={15} stroke={1.9} />
            </span>
            {f.settings.syncNow}
          </button>
        </div>
        <button type="button" className="f-btn f-disclose" aria-expanded={diagOpen} onClick={() => setDiagOpen((v) => !v)}>
          <span className="f-disclose__chev" style={{ transform: `rotate(${diagOpen ? 90 : 0}deg)` }}>
            <Icon name="right" size={14} stroke={2} />
          </span>
          {f.settings.diagnostics}
        </button>
        <Fold open={diagOpen}>
          <div className="f-trace f-legacy">
            <SyncDiagnostics
              emptyLabel={m.settings.diagnosticsEmpty}
              copyLabel={m.settings.copyDiagnostics}
              copiedLabel={m.settings.diagnosticsCopied}
              clearLabel={m.settings.clearDiagnostics}
              CopyIcon={Copy}
              ClearIcon={Eraser}
            />
          </div>
        </Fold>
      </Section>

      <Section title={f.settings.data}>
        <Row
          title={f.settings.excel}
          hint={
            <>
              {f.settings.excelHint} {m.settings.lastExport} {stamp(lastExport)}
            </>
          }
        >
          <div className="f-srow__acts f-legacy">
            <ImportWizard onImport={onImport} />
            <ExportButton r2Enabled={r2Enabled} onExported={onExported} />
          </div>
        </Row>
        <Row title={f.settings.json} hint={m.settings.backupHint}>
          <div className="f-srow__acts f-legacy">
            <BackupControls onRestored={onForceResync} />
          </div>
        </Row>
      </Section>

      <Section title={f.settings.account}>
        {passcodeEnabled ? (
          <Row title={f.settings.passcode} hint={f.settings.passcodeHint}>
            <button type="button" className="f-btn f-fb f-press" onClick={() => setChangingPasscode(true)}>
              {f.settings.passcodeGo}
            </button>
          </Row>
        ) : null}
        <Row title={f.settings.force} hint={clearLeft === null ? f.settings.forceHint : f.settings.forceLeft(Math.ceil(clearLeft / 1000))}>
          {clearLeft === null ? (
            <button type="button" className="f-btn f-fb f-fb--danger f-press" onClick={() => setClearLeft(CLEAR_MS)}>
              {f.settings.forceGo}
            </button>
          ) : (
            <div className="f-countdown">
              <span className="f-countdown__ticks" aria-hidden="true">
                {Array.from({ length: CLEAR_TICKS }, (_, i) => (
                  <span key={i} style={{ height: (i + 1) % 5 === 0 ? 16 : 10, background: i < clearLit ? "var(--f-accent)" : "var(--f-line2)" }} />
                ))}
              </span>
              <span className="f-num f-countdown__n">{Math.ceil(clearLeft / 1000)}s</span>
              <button type="button" className="f-btn f-inkb f-press" onClick={() => setClearLeft(null)}>
                {f.settings.undo}
              </button>
            </div>
          )}
        </Row>
        <Row title={f.settings.install} hint={f.settings.installHint} />
        <Row title={f.settings.signOut} hint={f.settings.signOutHint}>
          <button type="button" className="f-btn f-tb f-press" onClick={onLogout}>
            <Icon name="logout" size={15} />
            {f.settings.signOut}
          </button>
        </Row>
      </Section>

      {passcodeOverlay.mounted ? (
        <ChangePasscode onClose={() => setChangingPasscode(false)} closing={passcodeOverlay.closing} onExited={passcodeOverlay.onExited} />
      ) : null}
    </main>
  );
}
