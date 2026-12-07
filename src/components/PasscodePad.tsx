import { Delete } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useI18n } from "../lib/i18n";
import { useSkin } from "../lib/skin";
import { Logo } from "../folio/Logo";

const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "clear", "0", "delete"] as const;
type PadKey = (typeof keys)[number];

export const PIN_LENGTH = 4;

interface PasscodePadProps {
  icon: ReactNode;
  title: string;
  subtitle: string;
  error?: boolean;
  busy?: boolean;
  /** Bump to clear the current entry (step change or failed attempt). */
  entryKey?: number;
  /** Fires on every accepted key press, so the owner can clear its error state. */
  onInput?: () => void;
  onComplete: (pin: string) => void;
  /** Login only: hidden fields that let password managers offer and save the PIN. */
  autofillEmail?: string;
  extra?: ReactNode;
  /** Folio only: the small line over the title (the date, on the login screen). */
  eyebrow?: string;
}

/**
 * The 4-digit pad shared by login, first-run setup, and change-passcode. It
 * owns only the digit buffer; the owner drives titles, error shakes, and when
 * the entry resets. Callbacks are read through refs so the window keydown
 * listener never acts through a stale step closure.
 */
export function PasscodePad({ icon, title, subtitle, error, busy, entryKey = 0, onInput, onComplete, autofillEmail, extra, eyebrow }: PasscodePadProps) {
  const { m } = useI18n();
  const skin = useSkin();
  const [value, setValue] = useState("");
  const valueRef = useRef(value);
  const busyRef = useRef(Boolean(busy));
  const onInputRef = useRef(onInput);
  const onCompleteRef = useRef(onComplete);

  useEffect(() => {
    busyRef.current = Boolean(busy);
    onInputRef.current = onInput;
    onCompleteRef.current = onComplete;
  });

  useEffect(() => {
    valueRef.current = "";
    setValue("");
  }, [entryKey]);

  function update(next: string) {
    valueRef.current = next;
    setValue(next);
  }

  function press(key: PadKey) {
    if (busyRef.current) return;
    onInputRef.current?.();
    if (key === "clear") {
      update("");
      return;
    }
    if (key === "delete") {
      update(valueRef.current.slice(0, -1));
      return;
    }
    if (valueRef.current.length >= PIN_LENGTH) return;
    const next = `${valueRef.current}${key}`;
    update(next);
    if (next.length === PIN_LENGTH) {
      onCompleteRef.current(next);
    }
  }

  const pressRef = useRef(press);
  pressRef.current = press;

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.matches("input, textarea, select") || target.isContentEditable)
      ) {
        return;
      }
      if (event.key >= "0" && event.key <= "9") {
        pressRef.current(event.key as PadKey);
      } else if (event.key === "Backspace") {
        pressRef.current("delete");
      } else if (event.key === "Escape") {
        pressRef.current("clear");
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const autofill = autofillEmail ? (
    <>
      <input type="email" name="username" autoComplete="username" value={autofillEmail} readOnly hidden />
      <input type="password" name="password" value={value} readOnly autoComplete="current-password" hidden />
    </>
  ) : null;

  // Folio: an open page, not a card. The app's mark, the title in the
  // serif, four slots like the ruler's ticks, and a keypad of bare numerals
  // that only take a ground under the finger.
  if (skin === "folio") {
    return (
      <>
        {autofill}
        <section className={`f-pin${error ? " is-error" : ""}`} aria-label={title} tabIndex={-1} data-initial-focus="">
          <div className="f-pin__head">
            <Logo size={40} />
            {eyebrow ? <span className="f-eyebrow f-pin__eyebrow">{eyebrow}</span> : null}
            <h1 className="f-pin__title">{title}</h1>
            <p className="f-pin__sub" aria-live="polite">
              {subtitle}
            </p>
          </div>

          {extra ? <div className="f-pin__extra">{extra}</div> : null}

          <div className="f-pin__slots" aria-hidden="true">
            {Array.from({ length: PIN_LENGTH }).map((_, index) => (
              <span key={index} className={index < value.length ? "is-on" : ""} />
            ))}
          </div>

          <div className="f-pin__keys">
            {keys.map((key) => {
              if (key === "clear") {
                return (
                  <button key={key} type="button" className="f-btn f-press f-pin__key f-pin__key--word" onClick={() => press(key)} disabled={busy || !value} aria-label={m.login.clear}>
                    {m.login.clear}
                  </button>
                );
              }
              if (key === "delete") {
                return (
                  <button key={key} type="button" className="f-btn f-press f-pin__key f-pin__key--word" onClick={() => press(key)} disabled={busy || !value} aria-label={m.login.deleteKey}>
                    <Delete size={21} strokeWidth={1.7} aria-hidden="true" />
                  </button>
                );
              }
              return (
                <button key={key} type="button" className="f-btn f-press f-pin__key" onClick={() => press(key)} disabled={busy} aria-label={key}>
                  {key}
                </button>
              );
            })}
          </div>
        </section>
      </>
    );
  }

  return (
    <>
      {autofillEmail ? (
        <>
          <input type="email" name="username" autoComplete="username" value={autofillEmail} readOnly hidden />
          <input type="password" name="password" value={value} readOnly autoComplete="current-password" hidden />
        </>
      ) : null}
      <section className={`pin-pad${error ? " shake" : ""}`} aria-label={title}>
        <div className="pin-brand">
          <div className="pin-logo">{icon}</div>
          <h1>{title}</h1>
          <p>{subtitle}</p>
        </div>

        {extra}

        <div className={`pin-dots${error ? " error" : ""}`} aria-hidden="true">
          {Array.from({ length: PIN_LENGTH }).map((_, index) => (
            <span key={index} className={index < value.length ? "filled" : ""} />
          ))}
        </div>

        <div className="keypad">
          {keys.map((key) => {
            if (key === "clear") {
              return (
                <button key={key} type="button" className="keypad-action" onClick={() => press(key)} disabled={busy || !value} aria-label={m.login.clear}>
                  C
                </button>
              );
            }
            if (key === "delete") {
              return (
                <button key={key} type="button" className="keypad-action" onClick={() => press(key)} disabled={busy || !value} aria-label={m.login.deleteKey}>
                  <Delete size={22} aria-hidden="true" />
                </button>
              );
            }
            return (
              <button key={key} type="button" onClick={() => press(key)} disabled={busy} aria-label={key}>
                {key}
              </button>
            );
          })}
        </div>
      </section>
    </>
  );
}
