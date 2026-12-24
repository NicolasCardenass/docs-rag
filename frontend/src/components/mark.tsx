/** The N of a disconnector switch: two contacts and a blade, in the project's color, between them. */
export function Mark({ size }: { size: number }) {
  return (
    <svg
      viewBox="0 0 16 16"
      width={size}
      height={size}
      className="block flex-none"
      aria-hidden="true"
    >
      <rect width="16" height="16" rx="1.5" fill="var(--mark-tile)" />
      <path fill="var(--mark-bars)" d="M3 3h2v10H3zM11 3h2v10h-2z" />
      <path fill="var(--mark-blade)" d="M6 3h1.7L10 9.5V13H8.3L6 6.5z" />
    </svg>
  );
}
