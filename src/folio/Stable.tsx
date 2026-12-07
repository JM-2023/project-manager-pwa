import type { ReactNode } from "react";

/**
 * A slot as wide as the widest thing it can ever hold, so whatever follows it
 * (the date arrows) stays put while its content changes. Every candidate is
 * laid out invisibly in the same grid cell as the real content, in the same
 * markup, so the slot takes the widest one's width from the font itself: no
 * measuring, no magic number, right in every language and on every fallback
 * font. Candidates are aria-hidden and, being visibility: hidden, are not
 * found by find-in-page.
 *
 * `ghosts` must cover every value the content can take (or one widest value
 * per shape when the digits are tabular, as .f-num's are).
 */
export function Stable({ ghosts, children, className }: { ghosts: ReactNode[]; children: ReactNode; className?: string }) {
  return (
    <span className={`f-stable${className ? ` ${className}` : ""}`}>
      {ghosts.map((g, i) => (
        <span key={i} className="f-stable__ghost" aria-hidden="true">
          {g}
        </span>
      ))}
      <span className="f-stable__real">{children}</span>
    </span>
  );
}
