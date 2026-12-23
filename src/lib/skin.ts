import { useEffect, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { folioTokens, paletteById, type FolioPaletteId } from "../folio/tokens";
import { crossFade } from "./crossFade";

/**
 * Which skin paints the app: Soft Glass (the default) or Spectrum. Both draw
 * the same pages from the same store; what differs is the token set
 * (folio/tokens.ts) and, for Soft Glass, the shapes and materials in
 * folio/glass.css, keyed on html[data-palette]. A device-local display
 * preference stored like the theme; theme-init.js applies it before the
 * first paint.
 */

/** A choice the user makes is always written, even when it equals today's
 *  default, so a later change of default never overrides a pick. */
const PALETTE_KEY = "pm:palette";

/**
 * The older token names the shared components still read (the confirm sheet,
 * the import wizard, the passcode pad…), pointed at the skin's colours.
 */
const SHARED_MAP: Record<string, string> = {
  "--bg": "bg",
  "--surface": "surface",
  "--surface-2": "surface",
  "--surface-3": "sunken",
  "--field-bg": "surface",
  "--table-head-bg": "sunken",
  "--ink": "text",
  "--ink-soft": "text",
  "--muted": "muted",
  "--line": "line",
  "--line-strong": "line2",
  "--primary": "accent",
  "--primary-dark": "accent",
  "--primary-ink": "onInk",
  "--danger": "accent",
  "--seg-track": "sunken",
  "--seg-thumb": "surface"
};

/** Settings of skins that are gone; cleared once so nothing reads them again. */
const RETIRED_KEYS = ["pm:skin", "pm:bg", "pm:meterStyle", "pm:heroAnimation"];

function readPalette(): FolioPaletteId {
  try {
    RETIRED_KEYS.forEach((key) => localStorage.removeItem(key));
    return paletteById(localStorage.getItem(PALETTE_KEY));
  } catch {
    return paletteById(null);
  }
}

/** Dark as the root renders it: a pinned theme, else the OS. */
export function rootIsDark(): boolean {
  const pinned = document.documentElement.getAttribute("data-theme");
  if (pinned === "dark") return true;
  if (pinned === "light") return false;
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

let palette: FolioPaletteId = typeof window === "undefined" ? paletteById(null) : readPalette();
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Paint the root for the current skin; mirrors theme-init.js. */
export function applySkin(): void {
  const root = document.documentElement;
  const style = root.style;
  root.setAttribute("data-skin", "folio");
  root.setAttribute("data-palette", palette);
  const tokens = folioTokens(palette, rootIsDark());
  for (const [name, value] of Object.entries(tokens)) style.setProperty(`--f-${name}`, value);
  // The shared names point at the skin's tokens rather than copying them, so
  // those sections glide with the theme too (folio.css).
  for (const [name, token] of Object.entries(SHARED_MAP)) style.setProperty(name, `var(--f-${token})`);
  document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach((meta) => {
    meta.content = tokens.bg;
  });
}

/** Re-derive the tokens whenever light/dark changes underneath. */
export function watchSkinScheme(): () => void {
  return subscribeScheme(applySkin);
}

let recolorTimer = 0;
/** A short colour glide across the whole page for a theme change. */
export function recolorPage(): void {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const root = document.documentElement;
  root.classList.add("f-recolor");
  window.clearTimeout(recolorTimer);
  recolorTimer = window.setTimeout(() => root.classList.remove("f-recolor"), 700);
}

/** Change skin. Shapes, type and materials change along with the colours, so the page cross-fades as one frame. */
export function setFolioPalette(id: FolioPaletteId): void {
  if (id === palette) return;
  crossFade(() => {
    palette = id;
    try {
      localStorage.setItem(PALETTE_KEY, id);
    } catch {
      /* private mode: the in-memory choice still applies */
    }
    flushSync(() => {
      applySkin();
      emit();
    });
  });
}

export function useFolioPalette(): FolioPaletteId {
  return useSyncExternalStore(subscribe, () => palette, () => palette);
}

/** Whether the page is dark right now, pinned in Settings or by the device. */
export function useRootDark(): boolean {
  return useSyncExternalStore(subscribeScheme, rootIsDark, () => false);
}

function subscribeScheme(listener: () => void) {
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  const observer = new MutationObserver(listener);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  media.addEventListener("change", listener);
  return () => {
    observer.disconnect();
    media.removeEventListener("change", listener);
  };
}

/** Keep the root painted for the skin in use (mount once, at the top). */
export function useSkinRoot(): void {
  useEffect(() => {
    applySkin();
    return watchSkinScheme();
  }, []);
}
