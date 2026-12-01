/** Logo: a highlighter swipe under a tick. */
export function Mark({ size = 18 }: { size?: number }) {
  return (
    <svg viewBox="0 0 20 20" width={size} height={size} aria-hidden="true">
      <path d="M1.5 11.8 18.5 10.2 18.5 16.2 1.5 17.6Z" fill="var(--marker)" />
      <path
        d="M4.8 9.6 8.4 13.2 15.6 4.6"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
