import { useCallback, useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { crossFade } from "./crossFade";

/**
 * Theme preference. "system" follows prefers-color-scheme (no [data-theme] on
 * the root, so the media-query tokens win); "light"/"dark" pin the root via a
 * [data-theme] attribute, which the CSS layers on top of prefers-color-scheme.
 */
export type ThemePreference = "light" | "dark" | "system";

const STORAGE_KEY = "pm:theme";

function isThemePreference(value: unknown): value is ThemePreference {
  return value === "light" || value === "dark" || value === "system";
}

export function getStoredTheme(): ThemePreference {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return isThemePreference(raw) ? raw : "system";
  } catch {
    return "system";
  }
}

/** Apply a preference to the document root (mirrors the boot script); lib/skin.ts repaints the tokens when it changes. */
export function applyTheme(pref: ThemePreference): void {
  const root = document.documentElement;
  if (pref === "system") {
    root.removeAttribute("data-theme");
  } else {
    root.setAttribute("data-theme", pref);
  }
}

export function setStoredTheme(pref: ThemePreference): void {
  try {
    if (pref === "system") {
      localStorage.removeItem(STORAGE_KEY);
    } else {
      localStorage.setItem(STORAGE_KEY, pref);
    }
  } catch {
    /* storage may be unavailable (private mode); the in-memory state still applies */
  }
  applyTheme(pref);
}

/** What a preference renders as ("system" defers to the OS). */
function resolveTheme(pref: ThemePreference): "light" | "dark" {
  if (pref !== "system") return pref;
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

/** The preference currently pinned on the root — i.e. what is on screen now. */
function rootPreference(): ThemePreference {
  const pinned = document.documentElement.getAttribute("data-theme");
  return pinned === "light" || pinned === "dark" ? pinned : "system";
}

/** Cross-fade the page unless the resolved theme doesn't visually change (e.g. light -> system on a light OS). */
function swapThemeAnimated(pref: ThemePreference, swap: () => void): void {
  if (resolveTheme(pref) === resolveTheme(rootPreference())) swap();
  else crossFade(swap);
}

export function useTheme(): [ThemePreference, (pref: ThemePreference) => void] {
  const [theme, setThemeState] = useState<ThemePreference>(getStoredTheme);

  // Reconcile the root attribute with React state on mount, in case the boot
  // script and stored value drifted.
  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  const update = useCallback((pref: ThemePreference) => {
    swapThemeAnimated(pref, () => {
      // flushSync: the DOM must reach its final state inside the view
      // transition callback, or the toggle's active chip lands a frame late.
      flushSync(() => {
        setStoredTheme(pref);
        setThemeState(pref);
      });
    });
  }, []);

  return [theme, update];
}
