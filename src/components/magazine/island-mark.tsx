/** A little island for The Islander's menu link: our own drawing, in the colours of the magazine's illustrated covers. */
export function IslandMark({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 48 48" className={className}>
      <rect width="48" height="48" rx="10" fill="#fffaf2" />
      <rect x="4" y="4" width="40" height="40" rx="6" fill="#ee8d78" />
      <path d="M9 12q5-3 10 0t9-1M30 8.5q5-2 10 1" fill="none" stroke="#fbd9cc" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M4 29h40v9a6 6 0 0 1-6 6H10a6 6 0 0 1-6-6z" fill="#2b8c93" />
      <path d="M7.5 30.5C9 23 14 15.5 20 15.5c4.5 0 6 4.5 9 7.5 2.5 2.5 4.5 4 5 7.5z" fill="#1f4650" />
      <path d="M14 23.5l2-3.5M19 26l2.5-5M25 27.5l1.5-3.5" stroke="#7fb8a4" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M5.5 31.5c6-3 24-3.5 31.5-.5-4 3.5-26 4-31.5.5z" fill="#f4c27f" />
      <path d="M36.5 15v11.5h-5.5zM37.8 18v8.5h3.7z" fill="#fffaf2" />
      <path d="M30.5 27.7h11.5l-2 2.8h-7.5z" fill="#c8453a" />
      <path d="M9 37.5q3-2 6 0t6 0M25 40.5q3-2 6 0t6 0M31 35.8q2.5-1.5 5 0" fill="none" stroke="#bfe3df" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}
