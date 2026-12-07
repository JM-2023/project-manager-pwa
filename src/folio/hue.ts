import type { TaskImportance } from "../lib/progress";

/**
 * The colourful palette's hues. Every other palette paints with its ink and
 * one accent; the colourful one (chroma: true in tokens.ts) gives each thing
 * a colour of its own: each project, each page, the meaning of an icon,
 * progress, output and the four importance levels.
 *
 * The hues are one set of equal-lightness colours (OKLCH, so none shouts
 * louder than another), declared once in folio.css as `--f-h-<hue>` for the
 * ground and `--f-hi-<hue>` for the ink band; ink zones swap the two. Code
 * never picks a hue directly: it asks for `hue(role, base)`, which is the
 * base colour in every palette and the hue in the colourful one. The switch
 * is `--f-chroma` (0 or 1), a registered number that glides with the rest
 * of the palette, so changing palettes never snaps.
 */
export type Hue =
  | "teal"
  | "vermilion"
  | "jade"
  | "blue"
  | "violet"
  | "amber"
  | "rose"
  | "sky"
  | "olive"
  | "orange"
  | "slate";

/** One per project, in the order of the stored project swatches (lib/projectColor). */
export const PROJECT_HUES: readonly Hue[] = ["teal", "vermilion", "jade", "blue", "violet", "amber", "rose", "sky", "olive", "orange"];

/** Progress and done: the ring, the cells, filled ticks. */
export const PROGRESS: Hue = "jade";
/** 有产出 / output. */
export const OUTPUT: Hue = "amber";
/** Core, maintain, optional, deferred. */
export const IMPORTANCE: Record<TaskImportance, Hue> = { 1: "orange", 2: "blue", 3: "teal", 4: "slate" };

/** Each page keeps its colour wherever it is named: the nav, its icon elsewhere. */
export const PAGE_HUES = {
  today: "amber",
  projects: "blue",
  calendar: "vermilion",
  next: "violet",
  search: "teal",
  settings: "slate"
} as const satisfies Record<string, Hue>;

/** `base` everywhere, the hue in the colourful palette. `onInk` reads the band's set outside an ink zone. */
export function hue(h: Hue, base: string, onInk = false): string {
  return `color-mix(in srgb, var(--f-${onInk ? "hi" : "h"}-${h}) calc(var(--f-chroma) * 100%), ${base})`;
}

/** Like hue(), but the colourful side is the hue softened `amount`% into `over` (a preview, a soft fill). */
export function hueSoft(h: Hue, amount: number, base: string, over = "var(--f-bg)"): string {
  return `color-mix(in srgb, color-mix(in srgb, var(--f-h-${h}) ${amount}%, ${over}) calc(var(--f-chroma) * 100%), ${base})`;
}

/** `base` everywhere, the page's hue (--f-ph, folio.css) in the colourful palette. */
export function pageHue(base: string): string {
  return `color-mix(in srgb, var(--f-ph) calc(var(--f-chroma) * 100%), ${base})`;
}

/** The hue to paint an accent role with; the accent itself is the palette's own. */
export function accentOr(base: string): string {
  return `color-mix(in srgb, var(--f-accent) calc(var(--f-chroma) * 100%), ${base})`;
}
