/** The Vigil mark (from the Vigil repository's assets/brand/vigil-mark.svg). */
export function VigilMark({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden="true">
      <path
        d="M5.783 13.257 A2.2 2.2 0 0 1 7.713 10 L26.803 10 L41.001 35.928 A10.26 10.26 0 0 0 58.999 35.928 L73.197 10 L92.287 10 A2.2 2.2 0 0 1 94.217 13.257 L52.631 89.195 A3 3 0 0 1 47.369 89.195 Z"
        fill="currentColor"
      />
      <circle cx="50" cy="31" r="6.4" fill="var(--accent)" />
    </svg>
  );
}

export function VigilLockup() {
  return (
    <span className="vg-lockup">
      <VigilMark />
      <span>VIGIL</span>
    </span>
  );
}
