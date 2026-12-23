/**
 * Folio colour tokens, one set per skin, in light and in dark.
 *
 * Spectrum is three colours — a deep primary, a paper tint and one accent —
 * and every surface, line, muted text and ink shade is mixed from those
 * three by the same rules. Soft Glass is written out: white surfaces on a
 * cool ground with black type can't be mixed from three colours.
 *
 * Both read the same hue set (folio/hue.ts), so a project, a page and its
 * nav icon keep their colour across skins. Shapes and materials that differ
 * live in folio/glass.css, keyed on html[data-palette="glass"].
 *
 * Keep `folioTokens()` in step with the copy in public/theme-init.js, which
 * paints the first frame before this module loads.
 */

export type FolioPaletteId = "spectrum" | "glass";

/** In the order Settings lists them; the default leads. */
export const FOLIO_PALETTES: readonly FolioPaletteId[] = ["spectrum", "glass"];

/** What a device that never picked a skin sees (theme-init.js falls back to the same). */
export const DEFAULT_PALETTE_ID: FolioPaletteId = "spectrum";

/** Spectrum: a warm white page and deep indigo ink, so the hues sit on
 *  something quiet; the accent is a brick red kept for blockers. */
export const SPECTRUM = {
  /** Deep primary: text and ink in light, the ground in dark. */
  p: "#1F2438",
  /** Paper tint: the ground in light, text in dark. */
  t: "#F6F4EF",
  /** The one accent. */
  a: "#B0423F"
} as const;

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

function spectrumBase(dark: boolean): FolioTokens {
  const { p, t, a } = SPECTRUM;
  if (!dark) {
    return {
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
  }
  const bg = mix(p, "#000000", 0.55);
  return {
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

/** Soft Glass. The accent is the pink of "needs a look"; there is no red. */
const GLASS: Record<"light" | "dark", FolioTokens> = {
  light: {
    bg: "#f2f1f6",
    side: "#f2f1f6",
    surface: "#ffffff",
    sunken: "#e9e8ef",
    line: "#e5e4e9",
    line2: "#d3d2da",
    text: "#000000",
    muted: "#6e6d73",
    ink: "#000000",
    onInk: "#ffffff",
    accent: "#a82c92"
  },
  dark: {
    bg: "#0b0b0f",
    side: "#0b0b0f",
    surface: "#1c1c21",
    sunken: "#26262c",
    line: "#2b2b31",
    line2: "#44434c",
    text: "#ffffff",
    muted: "#9d9ca6",
    ink: "#ffffff",
    onInk: "#000000",
    accent: "#fb9ae9"
  }
};

export function folioTokens(id: FolioPaletteId, dark: boolean): FolioTokens {
  const glass = id === "glass";
  const k: FolioTokens = glass ? { ...GLASS[dark ? "dark" : "light"] } : spectrumBase(dark);
  k.inkMuted = mix(k.onInk, k.ink, 0.32);
  k.inkLine = mix(k.ink, k.onInk, 0.16);
  k.inkChip = mix(k.ink, k.onInk, 0.14);
  k.tickOff = mix(k.ink, k.onInk, 0.22);
  // The accent on a solid ink fill: each scheme's is the other's.
  if (glass) k.accentOnInk = GLASS[dark ? "light" : "dark"].accent;
  else k.accentOnInk = dark ? SPECTRUM.a : luminance(SPECTRUM.a) > 0.12 ? SPECTRUM.a : mix(SPECTRUM.a, SPECTRUM.t, 0.45);
  k.cellFill = mix(k.ink, k.bg, 0.55);
  k.cellClear = mix(k.ink, k.bg, 0.78);
  k.mark2 = mix(k.ink, k.bg, 0.45);
  k.mark3 = mix(k.accent, k.bg, 0.45);
  k.flash = mix(k.bg, k.accent, 0.14);
  // Open pages: lists sit on the ground itself, so the selection is a tint of
  // the ground; a plane is the one quiet fill used instead of a frame.
  k.sel = mix(k.ink, k.bg, 0.91);
  k.plane = glass ? k.bg : dark ? mix(k.bg, SPECTRUM.t, 0.05) : mix(SPECTRUM.t, SPECTRUM.p, 0.042);
  // Shades for marks and bars drawn on the ink band.
  k.inkSoft = mix(k.onInk, k.ink, 0.42);
  k.inkSofter = mix(k.onInk, k.ink, 0.64);
  k.inkMark3 = mix(k.accentOnInk, k.ink, 0.38);
  k.hl = mix(k.accent, k.surface, 0.8);
  k.dim = dark ? "#000000" : glass ? "#18182c" : mix(SPECTRUM.p, "#000000", 0.55);
  // Not colours: the switches the hues and their envelopes ride on (folio/hue.ts).
  k.chroma = "1";
  k.env = glass ? "1" : "0";
  return k;
}

/** A stored id, or the default when it is unset or a skin that has gone. */
export function paletteById(id: string | null | undefined): FolioPaletteId {
  return FOLIO_PALETTES.find((palette) => palette === id) ?? DEFAULT_PALETTE_ID;
}
