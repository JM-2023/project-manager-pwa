/**
 * Folio colour tokens. Every palette is three colours — a deep primary, a
 * paper tint and one accent — and every surface, line, muted text and ink
 * shade is mixed from those three, in light and in dark, by the same rules.
 * Keep `tokens()` in step with the copy in public/theme-init.js, which
 * paints the first frame before this module loads.
 */

export interface FolioPalette {
  id: string;
  /** Deep primary: text and ink in light, the ground in dark. */
  p: string;
  /** Paper tint: the ground in light, text in dark. */
  t: string;
  /** The one accent. */
  a: string;
  /**
   * The colourful palette: things get hues of their own (folio/hue.ts)
   * instead of ink and the one accent. Written to `--f-chroma` (1 or 0).
   */
  chroma?: boolean;
}

export const FOLIO_PALETTES: readonly FolioPalette[] = [
  // Spectrum: a warm white page and deep indigo ink, so the hues sit on
  // something quiet; the accent is a brick red kept for blockers. The hues
  // themselves are one equal-lightness set in folio.css (see folio/hue.ts).
  // The default, so it leads the list.
  { id: "spectrum", p: "#1F2438", t: "#F6F4EF", a: "#B0423F", chroma: true },
  { id: "green", p: "#14362B", t: "#F4EFE6", a: "#A44228" },
  { id: "morocco", p: "#0F4C5C", t: "#F2E2CE", a: "#C84B31" },
  { id: "byzantine", p: "#361D32", t: "#F6EBD8", a: "#C48B28" },
  { id: "oldmoney", p: "#3B2314", t: "#F7F1E5", a: "#1D4E89" },
  { id: "mineral", p: "#2B3D4F", t: "#EDE3D2", a: "#9E363A" },
  { id: "nordic", p: "#222A35", t: "#F3DFD1", a: "#6B7032" },
  // The classic skin's Prussian ground: Prussian blue, milk apricot, wine red.
  { id: "prussian", p: "#1F3D5A", t: "#F5E9D7", a: "#8A2F40" },
  // Neutral: a true grey ground (no warm or cool cast), graphite ink, and
  // one colour, cobalt. Cobalt keeps its contrast on the grey, on the
  // graphite band and in dark; orange and red faded on one of the three.
  { id: "neutral", p: "#242424", t: "#EDEDED", a: "#2F55C0" }
];

/** What a device that never picked a palette sees (theme-init.js falls back to the same). */
export const DEFAULT_PALETTE_ID = "spectrum";

export type FolioPaletteId = (typeof FOLIO_PALETTES)[number]["id"];

function rgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
}

export function mix(a: string, b: string, t: number): string {
  const A = rgb(a);
  const B = rgb(b);
  return "#" + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, "0")).join("");
}

function luminance(hex: string): number {
  const c = rgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

export type FolioTokens = Record<string, string>;

export function folioTokens(P: FolioPalette, dark: boolean): FolioTokens {
  const { p, t, a } = P;
  let k: FolioTokens;
  if (!dark) {
    k = {
      bg: t,
      side: mix(t, p, 0.08),
      surface: mix(t, "#ffffff", 0.55),
      sunken: mix(t, p, 0.055),
      line: mix(t, p, 0.11),
      line2: mix(t, p, 0.2),
      text: p,
      muted: mix(p, t, 0.32),
      ink: p,
      onInk: t,
      accent: a
    };
  } else {
    const bg = mix(p, "#000000", 0.55);
    k = {
      bg,
      side: mix(p, "#000000", 0.4),
      surface: mix(p, "#000000", 0.32),
      sunken: mix(p, "#000000", 0.68),
      line: mix(bg, t, 0.1),
      line2: mix(bg, t, 0.2),
      text: t,
      muted: mix(t, bg, 0.36),
      ink: t,
      onInk: mix(p, "#000000", 0.35),
      accent: mix(a, t, 0.14)
    };
  }
  k.inkMuted = mix(k.onInk, k.ink, 0.32);
  k.inkLine = mix(k.ink, k.onInk, 0.16);
  k.inkChip = mix(k.ink, k.onInk, 0.14);
  k.tickOff = mix(k.ink, k.onInk, 0.22);
  k.accentOnInk = dark ? a : luminance(a) > 0.12 ? a : mix(a, t, 0.45);
  k.cellFill = mix(k.ink, k.bg, 0.55);
  k.cellClear = mix(k.ink, k.bg, 0.78);
  k.mark2 = mix(k.ink, k.bg, 0.45);
  k.mark3 = mix(k.accent, k.bg, 0.45);
  k.flash = mix(k.bg, k.accent, 0.14);
  // Open pages: lists sit on the ground itself, so the selection is a tint of
  // the ground; a plane is the one quiet fill used instead of a frame.
  k.sel = mix(k.ink, k.bg, 0.91);
  k.plane = dark ? mix(k.bg, t, 0.05) : mix(t, p, 0.042);
  // Shades for marks and bars drawn on the ink band.
  k.inkSoft = mix(k.onInk, k.ink, 0.42);
  k.inkSofter = mix(k.onInk, k.ink, 0.64);
  k.inkMark3 = mix(k.accentOnInk, k.ink, 0.38);
  k.hl = mix(k.accent, k.surface, 0.8);
  k.dim = dark ? "#000000" : mix(p, "#000000", 0.55);
  // Not a colour: the switch the hues ride on (folio/hue.ts).
  k.chroma = P.chroma ? "1" : "0";
  return k;
}

export function paletteById(id: string | null | undefined): FolioPalette {
  return (
    FOLIO_PALETTES.find((palette) => palette.id === id) ??
    FOLIO_PALETTES.find((palette) => palette.id === DEFAULT_PALETTE_ID) ??
    FOLIO_PALETTES[0]
  );
}
