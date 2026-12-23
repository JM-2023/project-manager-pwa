import { useEffect, useLayoutEffect, useRef } from "react";
import { ElasticBox, type Rect } from "../lib/elastic";
import { prefersReducedMotion } from "./controls";

/**
 * Owns one selection highlight that travels to what was picked, on the same
 * two springs as the nav's pill (lib/elastic): its leading edge leaves at
 * once and the trailing one follows, so it stretches on the way and settles
 * into the new item's box. Place and size are written straight onto the
 * element, so a re-render never fights the move, and a pick made mid-way
 * turns it around from wherever it is.
 *
 * `measure` returns the selected item's box in the highlight's container
 * (offset-based, so zoom and transforms don't skew it), or null to hide it.
 * When `scope` changes (a new period, a new result list) the highlight is
 * simply at its new place and fades in instead of travelling. `stretch` is
 * the most it may grow on the way, as a share of its own size.
 *
 * The container of a filled highlight must carry `f-glideHost`: the
 * highlight paints under the container's content (z-index -1), which only
 * stays inside the container when that is its own stacking context. Without
 * it the colour would sink under the page. The calendar's (`f-glide--day`)
 * rides above the cells as a ring in Spectrum, whose cells have grounds.
 */
export function useSelectionGlide(selKey: string | null, measure: () => Rect | null, { scope = null, stretch = 1.6 }: { scope?: unknown; stretch?: number } = {}) {
  const ref = useRef<HTMLSpanElement | null>(null);
  const box = useRef<ElasticBox | null>(null);
  if (!box.current) box.current = new ElasticBox(stretch, 0.1);
  const raf = useRef(0);
  const shown = useRef<{ key: string | null; scope: unknown; at: Rect | null }>({ key: null, scope: undefined, at: null });
  const measureRef = useRef(measure);
  measureRef.current = measure;

  function paint() {
    const el = ref.current;
    if (!el || !box.current) return;
    const r = box.current.rect();
    el.style.transform = `translate(${r.left.toFixed(2)}px, ${r.top.toFixed(2)}px)`;
    el.style.width = `${r.width.toFixed(2)}px`;
    el.style.height = `${r.height.toFixed(2)}px`;
  }
  function stop() {
    cancelAnimationFrame(raf.current);
    raf.current = 0;
  }
  function run() {
    if (raf.current) return;
    let last = performance.now();
    const frame = (now: number) => {
      // A dropped frame slows the move rather than skipping it.
      const moving = box.current?.advance(Math.min(1 / 30, Math.max(0.001, (now - last) / 1000)));
      last = now;
      paint();
      raf.current = moving ? requestAnimationFrame(frame) : 0;
    };
    raf.current = requestAnimationFrame(frame);
  }

  useLayoutEffect(() => {
    const to = measureRef.current();
    const prev = shown.current;
    shown.current = { key: selKey, scope, at: to };
    const el = ref.current;
    if (!el || !box.current) return;
    el.style.visibility = to ? "visible" : "hidden";
    if (!to) return stop();
    const sameScope = prev.scope === scope;
    if (sameScope && prev.key !== selKey && prev.at && !prefersReducedMotion()) {
      box.current.go(to);
      run();
      return;
    }
    if (raf.current && sameScope) {
      // The item moved or changed size while the highlight is on its way.
      if (!prev.at || !same(prev.at, to)) box.current.go(to);
      return;
    }
    stop();
    box.current.place(to);
    paint();
    if (!sameScope && prev.scope !== undefined && !prefersReducedMotion() && typeof el.animate === "function") {
      // A new period or list: the highlight settles in after the content.
      el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, delay: 140, easing: "ease-out", fill: "backwards" });
    }
  });

  // Rows folding, a window resize: stay on the item without travelling.
  useEffect(() => {
    const host = ref.current?.parentElement;
    if (!host || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      const to = measureRef.current();
      const was = shown.current.at;
      shown.current = { ...shown.current, at: to };
      if (!to || !box.current || (was && same(was, to))) return;
      if (raf.current) box.current.go(to);
      else {
        box.current.place(to);
        paint();
      }
    });
    ro.observe(host);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope]);

  useEffect(() => stop, []);

  return ref;
}

const same = (a: Rect, b: Rect) => a.left === b.left && a.top === b.top && a.width === b.width && a.height === b.height;

/** An element's box in its offset parent, as useSelectionGlide measures it. */
export function boxOf(el: HTMLElement | null | undefined): Rect | null {
  if (!el || !el.offsetWidth) return null;
  return { left: el.offsetLeft, top: el.offsetTop, width: el.offsetWidth, height: el.offsetHeight };
}
