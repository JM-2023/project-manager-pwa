import { useCallback, useEffect, useRef } from "react";

const KEY = "folioProject";
const entry = (state: unknown): string | undefined => (state as Record<string, string> | null)?.[KEY];

/**
 * Where one project fills the page it is one step in, so the way back a
 * browser already has (a phone's swipe from the edge, the back button)
 * steps out to the list instead of leaving the app. `inside` is the project
 * the page is in, or "". Returns the page's own way back.
 */
export function useStepBack(active: boolean, inside: string, open: (id: string) => void): () => void {
  const openRef = useRef(open);
  openRef.current = open;

  useEffect(() => {
    if (!active) return;
    const onPop = (event: PopStateEvent) => openRef.current(entry(event.state) ?? "");
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [active]);

  useEffect(() => {
    const at = entry(history.state);
    if (active && inside) {
      if (at === inside) return;
      // The pages place their own scroll; the browser's guess would fight it.
      history.scrollRestoration = "manual";
      if (at === undefined) {
        history.replaceState(history.state, "");
        history.pushState({ [KEY]: inside }, "");
      } else history.replaceState({ [KEY]: inside }, "");
      return;
    }
    // Out by another way (the nav, a delete): the step goes with it.
    if (at !== undefined) history.back();
  }, [active, inside]);

  useEffect(
    () => () => {
      if (entry(history.state) !== undefined) history.back();
    },
    []
  );

  return useCallback(() => {
    if (entry(history.state) !== undefined) history.back();
    else openRef.current("");
  }, []);
}
