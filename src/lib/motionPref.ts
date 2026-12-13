import { useSyncExternalStore } from "react";

/**
 * How much the interface moves: "full", "reduce", or "system" (the device's
 * Reduce Motion setting). A device-local preference like the theme;
 * theme-init.js writes it to `html[data-motion]` before the first paint.
 *
 * Every motion decision in the app already asks
 * `matchMedia("(prefers-reduced-motion: reduce)")`, and the CSS honours the
 * same media query. Rather than thread the preference through each of them,
 * a pinned choice answers that one query: matchMedia reports it, and the
 * CSS rules match `html[data-motion]` alongside the media query.
 */
export type MotionPreference = "full" | "reduce" | "system";

const KEY = "pm:motion";
const QUERY = /prefers-reduced-motion/;

let pref: MotionPreference = read();
const listeners = new Set<() => void>();

function read(): MotionPreference {
  try {
    const raw = typeof localStorage === "undefined" ? null : localStorage.getItem(KEY);
    return raw === "full" || raw === "reduce" ? raw : "system";
  } catch {
    return "system";
  }
}

function apply() {
  if (typeof document === "undefined") return;
  if (pref === "system") document.documentElement.removeAttribute("data-motion");
  else document.documentElement.setAttribute("data-motion", pref);
}

/** Answers "(prefers-reduced-motion: …)" with the pinned choice, once, at startup. */
export function installMotionPreference(): void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
  const native = window.matchMedia.bind(window);
  window.matchMedia = (query: string): MediaQueryList => {
    const real = native(query);
    if (pref === "system" || !QUERY.test(query)) return real;
    const asksReduce = /reduce/.test(query);
    const matches = pref === "reduce" ? asksReduce : !asksReduce;
    return {
      matches,
      media: real.media,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false
    } as MediaQueryList;
  };
  apply();
}

export function setMotionPreference(next: MotionPreference): void {
  if (next === pref) return;
  pref = next;
  try {
    if (next === "system") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, next);
  } catch {
    /* private mode: the in-memory choice still applies */
  }
  apply();
  listeners.forEach((fn) => fn());
}

export function useMotionPreference(): MotionPreference {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => pref,
    () => "system" as MotionPreference
  );
}

// Installed as this module loads: main.tsx imports it first, so the query is
// answered before any other module asks it.
installMotionPreference();
