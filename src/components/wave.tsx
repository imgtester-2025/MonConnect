/**
 * The site's signature edge: rolling waves in sunshine and sea-glass, ending in the colour of
 * whatever sits below. Decorative only.
 */
export function Wave({ fill = "var(--color-sea-50)", flip = false, className = "" }: { fill?: string; flip?: boolean; className?: string }) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 1440 90"
      preserveAspectRatio="none"
      className={`block h-10 w-full sm:h-16 ${flip ? "rotate-180" : ""} ${className}`}
    >
      <path d="M0 38c120-26 240-26 360 0s240 26 360 0 240-26 360 0 240 26 360 0v52H0z" fill="var(--color-sun-400)" />
      <path d="M0 50c120-24 240-24 360 0s240 24 360 0 240-24 360 0 240 24 360 0v40H0z" fill="var(--color-mint-300)" />
      <path d="M0 62c120-22 240-22 360 0s240 22 360 0 240-22 360 0 240 22 360 0v28H0z" fill={fill} />
    </svg>
  );
}
