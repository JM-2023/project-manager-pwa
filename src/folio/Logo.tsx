/** The app's mark: an ink tile with the stacked pages. */
export function Logo({ size }: { size: number }) {
  return (
    <span className="f-logo" style={{ width: size, height: size }} aria-hidden="true">
      <svg viewBox="0 0 24 24" width={Math.round(size * 0.55)} height={Math.round(size * 0.55)} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M6.5 8.5h9a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2zM8 5.5h9.5a2 2 0 0 1 2 2V16M7.8 13h5.4" />
      </svg>
    </span>
  );
}
