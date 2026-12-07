import { useEffect, useLayoutEffect, useRef } from "react";
import { prefersReducedMotion } from "./controls";
import { glideSelection, type GlideBox } from "./motion";

/**
 * Owns one selection highlight that moves like a light (see glideSelection):
 * when `selKey` changes it gathers off the old item, drifts and spreads over
 * the new one. Place and size are written straight onto the elements, so a
 * re-render never fights a running glide.
 *
 * `measure` returns the selected item's box in the highlight's container
 * (offset-based, so zoom and transforms don't skew it), or null to hide it.
 * When `scope` changes (a new period, a new result list) the highlight jumps
 * to its new place and fades in instead of travelling.
 *
 * The container of a filled highlight must carry `f-glideHost`: the glide
 * paints under the container's content (z-index -1), which only stays inside
 * the container when the container is its own stacking context. Without it
 * the colour would sink under the page. The ring variant (`f-glide--ring`)
 * rides above its cells instead and has no glow element.
 */
export function useSelectionGlide(selKey: string | null, measure: () => GlideBox | null, scope: unknown = null) {
  const slabRef = useRef<HTMLSpanElement | null>(null);
  const blobRef = useRef<HTMLSpanElement | null>(null);
  const glowRef = useRef<HTMLSpanElement | null>(null);
  const runs = useRef<Animation[]>([]);
  const shown = useRef<{ key: string | null; scope: unknown; box: GlideBox | null }>({ key: null, scope: undefined, box: null });
  const measureRef = useRef(measure);
  measureRef.current = measure;

  const place = (box: GlideBox | null) => {
    const slab = slabRef.current;
    const blob = blobRef.current;
    if (!slab || !blob) return;
    slab.style.visibility = box ? "visible" : "hidden";
    if (!box) return;
    slab.style.transform = `translate(${box.cx}px, ${box.cy}px)`;
    blob.style.width = `${box.width}px`;
    blob.style.height = `${box.height}px`;
  };
  const flying = () => runs.current.some((run) => run.playState === "running");

  useLayoutEffect(() => {
    const slab = slabRef.current;
    const blob = blobRef.current;
    const to = measureRef.current();
    const prev = shown.current;
    shown.current = { key: selKey, scope, box: to };
    if (!slab || !blob) return;
    const sameScope = prev.scope === scope;
    const moved = sameScope && prev.key !== selKey && prev.box && to;
    let from = prev.box;
    if (moved && flying()) {
      // Start from wherever the light is right now.
      const m = new DOMMatrixReadOnly(getComputedStyle(slab).transform);
      const cs = getComputedStyle(blob);
      from = { cx: m.m41, cy: m.m42, width: parseFloat(cs.width) || to.width, height: parseFloat(cs.height) || to.height };
    }
    if (moved || !sameScope || !to) {
      runs.current.forEach((run) => run.cancel());
      runs.current = [];
    }
    place(to);
    if (moved && from && to && (Math.abs(from.cx - to.cx) > 0.5 || Math.abs(from.cy - to.cy) > 0.5)) {
      runs.current = glideSelection({ slab, blob, glow: glowRef.current }, from, to);
    } else if (!sameScope && to && prev.scope !== undefined && !prefersReducedMotion() && typeof slab.animate === "function") {
      // A new period or list: the highlight settles in after the content.
      runs.current = [
        slab.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, delay: 140, easing: "ease-out", fill: "backwards" })
      ];
    }
  });

  // Rows folding, a window resize: re-place without travelling.
  useEffect(() => {
    const host = slabRef.current?.parentElement;
    if (!host || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      if (flying()) return;
      const box = measureRef.current();
      shown.current = { ...shown.current, box };
      place(box);
    });
    ro.observe(host);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope]);

  useEffect(() => () => runs.current.forEach((run) => run.cancel()), []);

  return { slabRef, blobRef, glowRef };
}

/** An element's box in its offset parent, as useSelectionGlide measures it. */
export function boxOf(el: HTMLElement | null | undefined, inset = 0): GlideBox | null {
  if (!el || !el.offsetWidth) return null;
  return {
    cx: el.offsetLeft + el.offsetWidth / 2,
    cy: el.offsetTop + el.offsetHeight / 2,
    width: el.offsetWidth - inset * 2,
    height: el.offsetHeight - inset * 2
  };
}
