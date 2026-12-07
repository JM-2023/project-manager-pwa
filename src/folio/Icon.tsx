import { accentOr, hue, PAGE_HUES, type Hue } from "./hue";

/** The line icons Folio draws with: 24-unit paths, stroked in currentColor. */
const PATHS = {
  left: "M14.5 6.5L9 12l5.5 5.5",
  right: "M9.5 6.5L15 12l-5.5 5.5",
  down: "M7 10l5 5 5-5",
  up: "M7 14l5-5 5 5",
  plus: "M12 5.5v13M5.5 12h13",
  check: "M5.5 12.5l4 4 9-9",
  x: "M7 7l10 10M17 7L7 17",
  search: "M15.5 10.5a5 5 0 1 1-10 0 5 5 0 0 1 10 0zM14.2 14.2l5.3 5.3",
  today: "M3.5 16.5h17M8 20h8M7.5 16.5a4.5 4.5 0 0 1 9 0M12 6v2M5.9 8.6l1.4 1.4M18.1 8.6l-1.4 1.4",
  trash: "M5 7h14M10 4.5h4M7 7l.8 12a1.5 1.5 0 0 0 1.5 1.4h5.4a1.5 1.5 0 0 0 1.5-1.4L17 7M10.5 11v5.5M13.5 11v5.5",
  copy: "M9 8.5h8.5a1.5 1.5 0 0 1 1.5 1.5v8.5a1.5 1.5 0 0 1-1.5 1.5H9a1.5 1.5 0 0 1-1.5-1.5V10A1.5 1.5 0 0 1 9 8.5zM5 15.5V6a1.5 1.5 0 0 1 1.5-1.5H15",
  moveNext: "M4.5 12h11M11.5 7.5L16 12l-4.5 4.5M19.5 6v12",
  movePrev: "M19.5 12h-11M12.5 7.5L8 12l4.5 4.5M4.5 6v12",
  pen: "M14.5 6.5l3 3M5.5 18.5l.7-3.6L15.6 5.5a1.6 1.6 0 0 1 2.3 0l.6.6a1.6 1.6 0 0 1 0 2.3l-9.4 9.4z",
  archive: "M4.5 6h15v4h-15zM6 10v8a1.5 1.5 0 0 0 1.5 1.5h9A1.5 1.5 0 0 0 18 18v-8M10 13.5h4",
  rollover: "M5 7l5 5-5 5M12 7l5 5-5 5",
  sync: "M19 12a7 7 0 0 1-12.2 4.7M5 12a7 7 0 0 1 12.2-4.7M17.5 3.5v4h-4M6.5 20.5v-4h4",
  note: "M6 4.5h8l4 4v11H6zM14 4.5v4h4M9 13h6M9 16.5h4",
  undo: "M5.5 9.5A7 7 0 1 1 5 13.5M5.5 5v4.5H10",
  external: "M13.5 5.5h5v5M18.5 5.5l-7 7M10 6.5H7A1.5 1.5 0 0 0 5.5 8v9A1.5 1.5 0 0 0 7 18.5h9a1.5 1.5 0 0 0 1.5-1.5v-3",
  logout: "M14 7.5V6a1.5 1.5 0 0 0-1.5-1.5h-6A1.5 1.5 0 0 0 5 6v12a1.5 1.5 0 0 0 1.5 1.5h6A1.5 1.5 0 0 0 14 18v-1.5M10 12h10M17 9l3 3-3 3",
  key: "M14.5 9.5a4 4 0 1 1-1.2-2.8M13.3 6.7L20 13.4M17.5 11l-2 2M19.5 13l-1.5 1.5",
  phone: "M8 3.5h8A1.5 1.5 0 0 1 17.5 5v14a1.5 1.5 0 0 1-1.5 1.5H8A1.5 1.5 0 0 1 6.5 19V5A1.5 1.5 0 0 1 8 3.5zM11 17.5h2"
} as const;

export type IconName = keyof typeof PATHS | "more";

/**
 * What an icon means, as a hue for the colourful palette: the sun is today's
 * amber wherever it appears, adding grows (jade), time moving on is sky,
 * deleting and leaving are the accent. Plain navigation (arrows, close,
 * more, copy) keeps the text colour in every palette.
 */
const MEANING: Partial<Record<IconName, Hue | "accent">> = {
  today: PAGE_HUES.today,
  rollover: PAGE_HUES.today,
  key: PAGE_HUES.today,
  plus: "jade",
  moveNext: "sky",
  movePrev: "sky",
  sync: "sky",
  undo: "sky",
  note: PAGE_HUES.next,
  search: PAGE_HUES.search,
  trash: "accent",
  logout: "accent"
};

function strokeOf(name: IconName): string | undefined {
  const m = MEANING[name];
  if (!m) return undefined;
  return m === "accent" ? accentOr("currentColor") : hue(m, "currentColor");
}

export function Icon({ name, size = 16, stroke = 1.9, className }: { name: IconName; size?: number; stroke?: number; className?: string }) {
  if (name === "more") {
    return (
      <svg className={className} viewBox="0 0 24 24" width={size} height={size} fill="currentColor" aria-hidden="true">
        <circle cx="6" cy="12" r="1.5" />
        <circle cx="12" cy="12" r="1.5" />
        <circle cx="18" cy="12" r="1.5" />
      </svg>
    );
  }
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={stroke}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={MEANING[name] ? { stroke: strokeOf(name) } : undefined}
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
