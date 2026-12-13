import { useEffect, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { DEFAULT_PALETTE_ID, folioTokens, paletteById, type FolioTokens } from "../folio/tokens";
import { syncChromeColor } from "./chromeColor";

/**
 * Which skin draws the app: "classic" is the bone-paper interface the app
 * grew up with; "folio" is the sidebar / ruler redesign. Both run on the
 * same store, sync engine and data — only the presentation differs. A
 * device-local display preference stored like the theme; theme-init.js
 * applies it (and Folio's palette tokens) before the first paint.
 */
export type Skin = "classic" | "folio";

const SKIN_KEY = "pm:skin";
const PALETTE_KEY = "pm:palette";
/**
 * What an unset key means: Folio in the Spectrum palette. A choice the
 * user makes is always written, even when it equals today's default, so a
 * later change of default never overrides a pick.
 */
const DEFAULT_SKIN: Skin = "folio";
const DEFAULT_PALETTE = DEFAULT_PALETTE_ID;

/**
 * Classic token names a Folio page still reads through the shared
 * components it reuses (the confirm sheet, the import wizard, the passcode
 * pad…), pointed at the Folio colours so those pieces match the skin.
 */
const CLASSIC_MAP: Record<string, string> = {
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

let appliedKeys: string[] = [];

/** Classic retired (Folio 2): a device that had pinned it moves to Folio. */
function readSkin(): Skin {
  try {
    if (localStorage.getItem(SKIN_KEY) === "classic") localStorage.removeItem(SKIN_KEY);
  } catch {
    /* private mode */
  }
  return DEFAULT_SKIN;
}

function readPalette(): string {
  try {
    return paletteById(localStorage.getItem(PALETTE_KEY)).id;
  } catch {
    return DEFAULT_PALETTE;
  }
}

/** Dark as the root renders it: a pinned theme, else the OS. */
export function rootIsDark(): boolean {
  const pinned = document.documentElement.getAttribute("data-theme");
  if (pinned === "dark") return true;
  if (pinned === "light") return false;
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

let skin: Skin = typeof window === "undefined" ? DEFAULT_SKIN : readSkin();
let palette: string = typeof window === "undefined" ? DEFAULT_PALETTE : readPalette();
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The tokens currently painted, for code that draws (canvas icons). */
export function currentFolioTokens(): FolioTokens {
  return folioTokens(paletteById(palette), rootIsDark());
}

/** Paint the root for the current skin; mirrors theme-init.js. */
export function applySkin(): void {
  const root = document.documentElement;
  const style = root.style;
  for (const key of appliedKeys) style.removeProperty(key);
  appliedKeys = [];
  if (skin !== "folio") {
    root.removeAttribute("data-skin");
    syncChromeColor();
    return;
  }
  root.setAttribute("data-skin", "folio");
  const tokens = currentFolioTokens();
  for (const [name, value] of Object.entries(tokens)) {
    style.setProperty(`--f-${name}`, value);
    appliedKeys.push(`--f-${name}`);
  }
  // The classic names point at the Folio tokens rather than copying them,
  // so the legacy sections glide with the palette too (folio.css).
  for (const [name, token] of Object.entries(CLASSIC_MAP)) {
    style.setProperty(name, `var(--f-${token})`);
    appliedKeys.push(name);
  }
  document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach((meta) => {
    meta.content = tokens.bg;
  });
}

/** Re-derive the Folio tokens whenever light/dark changes underneath. */
export function watchSkinScheme(): () => void {
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  const observer = new MutationObserver(() => applySkin());
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  const onMedia = () => applySkin();
  media.addEventListener("change", onMedia);
  return () => {
    observer.disconnect();
    media.removeEventListener("change", onMedia);
  };
}

let recolorTimer = 0;
/** A short colour glide across the whole page for a palette or theme change. */
export function recolorPage(): void {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const root = document.documentElement;
  root.classList.add("f-recolor");
  window.clearTimeout(recolorTimer);
  recolorTimer = window.setTimeout(() => root.classList.remove("f-recolor"), 700);
}

export function setSkin(next: Skin): void {
  if (next === skin || next === "classic") return;
  const swap = () => {
    skin = next;
    try {
      localStorage.setItem(SKIN_KEY, next);
    } catch {
      /* private mode: the in-memory choice still applies */
    }
    flushSync(() => {
      applySkin();
      emit();
    });
    window.scrollTo({ top: 0, behavior: "instant" });
  };
  const animatable =
    typeof document.startViewTransition === "function" && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!animatable) swap();
  else document.startViewTransition(swap).finished.catch(() => undefined);
}

export function setFolioPalette(id: string): void {
  if (id === palette) return;
  palette = paletteById(id).id;
  try {
    localStorage.setItem(PALETTE_KEY, palette);
  } catch {
    /* private mode */
  }
  recolorPage();
  applySkin();
  emit();
}

export function useSkin(): Skin {
  return useSyncExternalStore(subscribe, () => skin, () => skin);
}

export function useFolioPalette(): string {
  return useSyncExternalStore(subscribe, () => palette, () => palette);
}

/** Keep the root painted for the skin in use (mount once, at the top). */
export function useSkinRoot(): Skin {
  const current = useSkin();
  useEffect(() => {
    applySkin();
    if (current !== "folio") return;
    return watchSkinScheme();
  }, [current]);
  return current;
}
