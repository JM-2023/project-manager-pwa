import { Copy, Eraser } from "lucide-react";
import { useRef, useState, type CSSProperties, type ReactNode } from "react";
import { BackupControls } from "../components/BackupControls";
import { ChangePasscode } from "../components/ChangePasscode";
import { ExportButton } from "../components/ExportButton";
import { ImportWizard } from "../components/ImportWizard";
import { SyncDiagnostics } from "../components/SyncDiagnostics";
import { useI18n, type Language } from "../lib/i18n";
import { recolorPage, setFolioPalette, setSkin, useFolioPalette, useSkin, type Skin } from "../lib/skin";
import { useTheme, type ThemePreference } from "../lib/theme";
import { usePresence } from "../lib/usePresence";
import type { ImportResponse, ImportRow, MutationConflict, SessionResponse } from "../lib/types";
import type { WorklogOverview } from "../lib/progress";
import type { SyncStatus } from "../state/appStore";
import { Fold, Seg, useDismiss } from "./controls";
import { Icon } from "./Icon";
import { Odometer } from "./Odometer";
import { useFolioStrings } from "./strings";
import { FOLIO_PALETTES } from "./tokens";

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
const LANGS: Array<{ id: Language; label: string }> = [
  { id: "zh", label: "中文" },
  { id: "en", label: "English" }
];

function Section({ title, hint, children }: { title: string; hint: string; children: ReactNode }) {
  return (
    <section className="f-sec" aria-label={title}>
      <div className="f-sec__h">
        <b>{title}</b>
        <span>{hint}</span>
      </div>
      <div className="f-sec__card">{children}</div>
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

/** The colourful palette's swatch strip: five of its hues, fixed so the swatch reads the same in any palette. */
const SPECTRUM_STRIP = "linear-gradient(90deg, #ae852f 0 20%, #b85c40 0 40%, #855da6 0 60%, #476fbb 0 80%, #388a60 0)";

/** A small picture of each skin, drawn from its own colours. */
function SkinPreview({ id }: { id: Skin }) {
  if (id === "classic") {
    return (
      <span className="f-skin__pic f-skin__pic--classic" aria-hidden="true">
        <span style={{ left: 14, top: 14, width: 70, height: 9, background: "#2b2a27", borderRadius: 2 }} />
        <span style={{ left: 14, top: 32, width: 176, height: 30, background: "#ffffff", borderRadius: 10 }} />
        <span style={{ left: 14, top: 68, width: 176, height: 14, background: "#ffffff", borderRadius: 7 }} />
        <span style={{ left: 58, top: 88, width: 88, height: 10, background: "#2b2a27", borderRadius: 5 }} />
      </span>
    );
  }
  return (
    <span className="f-skin__pic" aria-hidden="true" style={{ background: "var(--f-bg)" }}>
      <span style={{ left: 0, top: 0, width: 46, height: 104, background: "var(--f-side)" }} />
      <span style={{ left: 8, top: 12, width: 30, height: 7, background: "var(--f-ink)", borderRadius: 2 }} />
      <span style={{ left: 8, top: 26, width: 24, height: 4, background: "var(--f-line2)", borderRadius: 1 }} />
      <span style={{ left: 8, top: 35, width: 28, height: 4, background: "var(--f-line2)", borderRadius: 1 }} />
      <span style={{ left: 56, top: 12, width: 60, height: 9, background: "var(--f-text)", borderRadius: 2 }} />
      <span style={{ left: 56, top: 28, width: 140, height: 38, background: "var(--f-ink)", borderRadius: 4 }} />
      {Array.from({ length: 14 }, (_, i) => (
        <span key={i} style={{ left: 62 + i * 9, top: i % 5 === 0 ? 50 : 54, width: 2, height: i % 5 === 0 ? 10 : 6, background: i < 9 ? "var(--f-onInk)" : "var(--f-tickOff)" }} />
      ))}
      <span style={{ left: 56, top: 74, width: 140, height: 1, background: "var(--f-line2)" }} />
      <span style={{ left: 56, top: 84, width: 96, height: 5, background: "var(--f-line2)", borderRadius: 1 }} />
    </span>
  );
}

export function FolioSettings({
  pendingCount,
  online,
  projectCount,
  syncStatus,
  lastSync,
  lastExport,
  syncError,
  conflicts,
  session,
  worklogOverview,
  onImport,
  onExported,
  onSync,
  onForceResync,
  onLogout
}: FolioSettingsProps) {
  const { f, lang } = useFolioStrings();
  const { m, setLang } = useI18n();
  const skin = useSkin();
  const palette = useFolioPalette();
  const [theme, setTheme] = useTheme();
  const passcodeEnabled = session?.features.authMode === "local_password";
  const r2Enabled = Boolean(session?.features.r2Backups);
  const [changingPasscode, setChangingPasscode] = useState(false);
  const passcodeOverlay = usePresence(changingPasscode, 360);
  const [forceOpen, setForceOpen] = useState(false);
  const forceRef = useRef<HTMLDivElement | null>(null);
  const forceBtn = useRef<HTMLButtonElement | null>(null);
  useDismiss(forceOpen, [forceRef, forceBtn], () => setForceOpen(false));

  const locale = lang === "zh" ? "zh-CN" : "en-US";
  const stamp = (iso: string | null) =>
    iso ? new Date(iso).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" }) : f.settings.never;
  const syncing = syncStatus === "syncing" || syncStatus === "loading";
  const offline = !online || syncStatus === "offline";
  const paletteName = f.settings.paletteNames[palette] ?? palette;

  const lastSyncShort = (() => {
    if (!lastSync) return null;
    const d = new Date(lastSync);
    const sameDay = d.toDateString() === new Date().toDateString();
    return sameDay
      ? d.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit", hour12: false })
      : d.toLocaleDateString(locale, { month: "short", day: "numeric" });
  })();

  const stats: Array<{ label: string; value: number | null; unit?: string; text?: string | null }> = [
    { label: f.settings.stats.days, value: worklogOverview.recordDays },
    { label: f.settings.stats.tasks, value: worklogOverview.taskCount },
    { label: f.settings.stats.avg, value: worklogOverview.averageProgress, unit: "%" },
    { label: f.settings.stats.output, value: worklogOverview.outputDays },
    { label: f.settings.stats.projects, value: projectCount },
    { label: f.settings.stats.lastSync, value: null, text: lastSyncShort ?? f.settings.never }
  ];

  const eyebrow = passcodeEnabled ? f.settings.eyebrow(true) : session?.user.email ?? f.settings.eyebrow(false);

  return (
    <main className="page-content f-page f-settings">
      <header className="f-head">
        <div className="f-head__text">
          <span className="f-eyebrow">
            <span className="f-dot" style={{ background: "var(--f-ink)" }} />
            {eyebrow}
          </span>
          <h1 className="f-h1">{f.nav.settings}</h1>
        </div>
      </header>

      <Section title={f.settings.appearance} hint={f.settings.appearanceHint}>
        <Row title={f.settings.skin} hint={f.settings.skinHint} className="f-srow--top">
          <div role="radiogroup" aria-label={f.settings.skin} className="f-skins">
            {(["classic", "folio"] as Skin[]).map((id) => {
              const [name, desc] = f.settings.skins[id];
              const on = skin === id;
              return (
                <button key={id} type="button" role="radio" aria-checked={on} className="f-btn f-skin f-press2" onClick={() => setSkin(id)}>
                  <SkinPreview id={id} />
                  <span className="f-skin__label">
                    <span className="f-skin__radio" />
                    <span className="f-skin__text">
                      <span className="f-skin__name">{name}</span>
                      <span className="f-muted f-small">{desc}</span>
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </Row>
        <Row
          title={f.settings.palette}
          hint={
            <>
              {f.settings.paletteHint}
              <span key={paletteName} className="f-settings__palName f-fadein">
                {paletteName}
              </span>
            </>
          }
          className="f-srow--top"
        >
          <div role="radiogroup" aria-label={f.settings.palette} className="f-swatches" style={{ "--n": FOLIO_PALETTES.length } as CSSProperties}>
            {FOLIO_PALETTES.map((p) => {
              const on = p.id === palette;
              const name = f.settings.paletteNames[p.id] ?? p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  aria-label={name}
                  title={name}
                  className="f-btn f-sw"
                  style={{ background: p.t }}
                  onClick={() => setFolioPalette(p.id)}
                >
                  <span aria-hidden="true">
                    <span style={{ flex: 1, background: p.p }} />
                    {p.chroma ? (
                      // The colourful palette shows a few of its hues instead of one accent.
                      <span style={{ height: 11, background: SPECTRUM_STRIP }} />
                    ) : (
                      <span style={{ height: 11, background: p.a }} />
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        </Row>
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
        <Row title={f.settings.language} hint={m.settings.languageHint}>
          <Seg
            ariaLabel={f.settings.language}
            value={lang}
            itemWidth={80}
            onChange={setLang}
            options={LANGS.map((option) => ({ id: option.id, label: <span lang={option.id === "zh" ? "zh-CN" : "en"}>{option.label}</span> }))}
          />
        </Row>
      </Section>

      <Section title={f.settings.sync} hint={f.settings.syncSecHint}>
        {syncError || conflicts.length > 0 ? (
          <div className="f-srow f-srow--alert" role="alert">
            <span className="f-dot" />
            <div className="f-slab">
              <b>{syncError ? f.settings.errorTitle : f.settings.conflicts}</b>
              {syncError ? <span>{syncError}</span> : null}
              {conflicts.map((conflict) => (
                <span key={`${conflict.id}:${conflict.reason}`} className="f-mono">
                  {[conflict.entity, conflict.recordId, conflict.reason].filter(Boolean).join(" · ")}
                </span>
              ))}
            </div>
          </div>
        ) : null}
        <div className="f-statgrid">
          {stats.map((s) => (
            <div key={s.label} className="f-statgrid__cell">
              <span className="f-small f-muted">{s.label}</span>
              <span className="f-num f-statgrid__v">
                {s.value !== null ? (
                  <>
                    <Odometer value={s.value} digits={1} />
                    {s.unit ? <span className="f-statgrid__unit">{s.unit}</span> : null}
                  </>
                ) : (
                  <span className="f-statgrid__text">{s.text}</span>
                )}
              </span>
            </div>
          ))}
        </div>
        <Row
          title={f.settings.syncNow}
          hint={
            offline
              ? m.offline.offline
              : pendingCount > 0
                ? f.settings.syncHintPending(pendingCount)
                : f.settings.syncHintOk(stamp(lastSync))
          }
        >
          <button type="button" className="f-btn f-ob f-press" onClick={onSync} disabled={syncing}>
            <Icon name="sync" size={15} stroke={1.9} className={syncing ? "f-spin" : undefined} />
            {syncing ? f.settings.syncing : f.settings.syncNow}
          </button>
        </Row>
        <div>
          <Row title={f.settings.force} hint={f.settings.forceHint} className="f-srow--flat">
            <button ref={forceBtn} type="button" className="f-btn f-ob f-press" aria-expanded={forceOpen} onClick={() => setForceOpen((v) => !v)}>
              {f.settings.force}
            </button>
          </Row>
          <Fold open={forceOpen}>
            <div ref={forceRef} className="f-confirm" style={{ opacity: forceOpen ? 1 : 0, transform: forceOpen ? "none" : "translateY(-4px)" }}>
              <span className="f-confirm__text">{f.settings.forceWarn}</span>
              <button type="button" className="f-btn f-tb f-press" onClick={() => setForceOpen(false)}>
                {f.settings.cancel}
              </button>
              <button
                type="button"
                className="f-btn f-dangerb f-press"
                onClick={() => {
                  setForceOpen(false);
                  onForceResync();
                }}
              >
                {f.settings.forceGo}
              </button>
            </div>
          </Fold>
        </div>
      </Section>

      <Section title={f.settings.data} hint={f.settings.dataHint}>
        <div className="f-srow f-srow--data">
          <span className="f-tag" aria-hidden="true">
            XLS
          </span>
          <div className="f-slab">
            <b>{f.settings.excel}</b>
            <span>{f.settings.excelHint}</span>
            <span>
              {m.settings.lastExport} {stamp(lastExport)}
            </span>
          </div>
          <div className="f-srow__acts f-legacy">
            <ImportWizard onImport={onImport} />
            <ExportButton r2Enabled={r2Enabled} onExported={onExported} />
          </div>
        </div>
        <div className="f-srow f-srow--data">
          <span className="f-tag" aria-hidden="true">
            JSON
          </span>
          <div className="f-slab">
            <b>{f.settings.json}</b>
            <span>{m.settings.backupHint}</span>
          </div>
          <div className="f-srow__acts f-legacy">
            <BackupControls onRestored={onForceResync} />
          </div>
        </div>
      </Section>

      <Section title={f.settings.account} hint={f.settings.accountHint}>
        {passcodeEnabled ? (
          <Row title={f.settings.passcode} hint={m.settings.passcodeHint}>
            <button type="button" className="f-btn f-ob f-press" onClick={() => setChangingPasscode(true)}>
              <Icon name="key" size={15} />
              {f.settings.passcode}
            </button>
          </Row>
        ) : null}
        <Row title={f.settings.install} hint={f.settings.installHint} />
        <Row title={f.settings.signOut} hint={f.settings.signOutHint}>
          <button type="button" className="f-btn f-tb f-press f-tb--accent" onClick={onLogout}>
            <Icon name="logout" size={15} />
            {f.settings.signOut}
          </button>
        </Row>
      </Section>

      <Section title={f.settings.diagnostics} hint={f.settings.diagnosticsHint}>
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
      </Section>

      {passcodeOverlay.mounted ? (
        <ChangePasscode onClose={() => setChangingPasscode(false)} closing={passcodeOverlay.closing} onExited={passcodeOverlay.onExited} />
      ) : null}
    </main>
  );
}
