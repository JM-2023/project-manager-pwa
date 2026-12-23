let transitionToken = 0;

/**
 * Run a whole-page repaint (a theme, a skin) inside a View Transition: the
 * browser captures the old frame once and dissolves it into the new one as a
 * compositor-only opacity animation (tuned in app.css) — one snapshot
 * instead of per-frame transitions on every element, so the fade holds the
 * display's full frame rate, and shapes and materials that can't be
 * interpolated change along with the colours. `swap` must leave the DOM in
 * its final state before it returns (flushSync). Swaps at once where the API
 * is missing or motion is reduced.
 */
export function crossFade(swap: () => void): void {
  const animatable =
    typeof document.startViewTransition === "function" && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!animatable) {
    swap();
    return;
  }
  // .theme-switching freezes per-element transitions so the page beneath the
  // cross-fade jumps straight to its final state (see app.css). The token
  // keeps a rapid re-toggle from stripping the class mid-transition.
  const root = document.documentElement;
  const token = ++transitionToken;
  root.classList.add("theme-switching");
  document
    .startViewTransition(swap)
    .finished.catch(() => undefined)
    .finally(() => {
      if (token === transitionToken) root.classList.remove("theme-switching");
    });
}
