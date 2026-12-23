import { useId, useRef, useState, type ReactNode } from "react";
import { useSpringDisclosure } from "../lib/disclosure";
import { useFolioPalette } from "../lib/skin";
import { Icon } from "./Icon";
import { Odometer } from "./Odometer";
import { useFolioStrings } from "./strings";
import { Verdict, type VerdictText } from "./Verdict";

export interface BriefStat {
  label: string;
  value: number;
  unit?: string;
  color?: string;
  delay?: number;
}

/** About how wide some text is, in Chinese characters. */
const measure = (text: string) => Array.from(text).reduce((sum, ch) => sum + (ch.charCodeAt(0) > 0x2e80 ? 1 : 0.56), 0);
/** The sentence has two lines beside the number, always; what they hold on a small phone. */
const ROOM = 21;

/** The sentence with a very long name in it cut short, so the words after the name still show. */
function fitted(text: VerdictText): VerdictText {
  if (!text.name) return text;
  const room = ROOM - measure(text.before) - measure(text.after ?? "");
  if (measure(text.name) <= room) return text;
  let name = "";
  for (const ch of Array.from(text.name)) {
    if (measure(name + ch) > room - 1) break;
    name += ch;
  }
  return { ...text, name: `${name.trimEnd()}…` };
}

/** Which summaries the reader has opened; they stay as left while the app is open. */
const opened = new Set<string>();

/**
 * A page's summary where room is short (a phone, a narrow window). What the
 * page is for stands below it, so on a phone it says the least that still
 * answers "how is it going" (the number, one sentence, the ruler) and the
 * rest waits inside, opening in place. A narrow window has the height for all
 * of it: nothing folds there (the container rules in folio.css decide).
 */
export function Brief({
  name,
  value,
  label,
  valueLabel,
  verdict,
  note,
  stats,
  ruler,
  aside,
  split,
  children
}: {
  /** Remembers its open state under this. */
  name: string;
  value: number;
  label: string;
  valueLabel: string;
  verdict: VerdictText | null;
  /** What the ruler is being asked right now (hovered, previewed): it answers where the sentence stands. */
  note?: { key: string; text: string } | null;
  stats: BriefStat[];
  ruler: ReactNode;
  /** Something small beside the number (the change since last month). */
  aside?: ReactNode;
  /** The rest is long: a wide enough card sets it in two columns. */
  split?: boolean;
  children?: ReactNode;
}) {
  const { f } = useFolioStrings();
  const glass = useFolioPalette() === "glass";
  const [open, setOpen] = useState(() => opened.has(name));
  const blockRef = useRef<HTMLElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const id = useId();
  useSpringDisclosure(open, { block: blockRef, panel: panelRef });

  const chevRef = useRef<HTMLSpanElement | null>(null);
  function toggle() {
    // A wide card has it all out already.
    if (!chevRef.current?.offsetWidth) return;
    if (open) opened.delete(name);
    else opened.add(name);
    setOpen(!open);
  }

  const cells = stats.map((s) => (
    <div key={s.label} className="f-brief__stat">
      <span>{s.label}</span>
      <span className="f-num f-brief__v" style={s.color ? { color: s.color } : undefined}>
        <Odometer value={s.value} digits={1} delay={s.delay} />
        {s.unit ? <span className="f-brief__unit">{s.unit}</span> : null}
      </span>
    </div>
  ));

  return (
    <section ref={blockRef} className={`f-brief f-inkzone${open ? " is-open" : ""}${split ? " is-split" : ""}`} aria-label={label}>
      {/* The whole face answers a tap; the button is its keyboard and its name. */}
      <div className="f-brief__face" onClick={toggle}>
        <div className="f-brief__num f-num" role="img" aria-label={valueLabel}>
          <Odometer value={value} digits={1} delay={160} />
          <span className="f-brief__pct">%</span>
        </div>
        <div className="f-brief__say">
          {note ? (
            <p key={note.key} className="f-brief__note f-clamp2 f-fadein">
              {note.text}
            </p>
          ) : glass && verdict ? (
            <Verdict text={fitted(verdict)} />
          ) : (
            <span className="f-brief__label">{label}</span>
          )}
          {aside}
        </div>
        <div className="f-brief__stats f-brief__stats--out">{cells}</div>
        <span ref={chevRef} className="f-brief__chev" aria-hidden="true">
          <Icon name="down" size={18} stroke={2} />
        </span>
        {ruler}
        <button
          type="button"
          className="f-btn f-brief__toggle"
          aria-expanded={open}
          aria-controls={id}
          aria-label={open ? f.brief.less : f.brief.more}
        />
      </div>
      <div ref={panelRef} id={id} className="f-brief__more">
        <div className="f-brief__in">
          <div className="f-brief__stats f-brief__stats--in">{cells}</div>
          {children}
        </div>
      </div>
    </section>
  );
}
