/** Shows whether a row is open: the stylesheet turns it over. The control has the state itself. */
export function Chevron() {
  return (
    <svg viewBox="0 0 16 16" width={16} height={16} className="chevron" aria-hidden="true">
      <path d="m3 6 5 5 5-5" fill="none" stroke="currentColor" strokeWidth={2} />
    </svg>
  );
}
