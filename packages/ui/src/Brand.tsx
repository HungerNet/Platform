import { useId, type CSSProperties } from "react";
import { cx } from "./cx";

/**
 * The HungerNet mark: a heavy, square-shouldered H cut by a single diagonal streak, drawn as
 * vectors from the original 1024px icons (repo root). Variants:
 *  - "mono": the H in currentColor with the streak cut out (UI, headers, footers)
 *  - "ember": HungerNet app icon (ember gradient H, hot streak, on night)
 *  - "labs": HungerNet Labs app icon (electric blue H, magenta streak, on night)
 */
export type MarkVariant = "mono" | "ember" | "labs";

const H_PATH = "M7.5 7h5.25v6.6h6.5V7h5.25v18h-5.25v-6.9h-6.5V25H7.5z";
const STREAK = "M2.5 23.4Q15.2 14.7 29.5 8.6Q16.8 17.3 2.5 23.4Z";
const CUT = "M1.5 24.1 30.5 7.9";

export interface MarkProps {
  size?: number;
  variant?: MarkVariant;
  /** Accessible name; omit when the mark sits next to visible text. */
  title?: string;
  className?: string;
  style?: CSSProperties;
}

export function HungerNetMark({ size = 24, variant = "mono", title, className, style }: MarkProps) {
  const id = useId().replace(/:/g, "");
  const tile = variant !== "mono";
  const colors =
    variant === "labs"
      ? { from: "#2f8cff", to: "#1f4dff", streak: "#ff4fe0", glow: "#ffffff", bg: "#07080d" }
      : { from: "#ffb020", to: "#e5261c", streak: "#ffd27a", glow: "#fff6e0", bg: "#08080b" };
  return (
    <svg
      viewBox="0 0 32 32"
      width={size}
      height={size}
      className={cx("hn-brand-mark", className)}
      style={style}
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      focusable="false"
    >
      <defs>
        <mask id={`${id}-cut`} maskUnits="userSpaceOnUse" x="0" y="0" width="32" height="32">
          <rect width="32" height="32" fill="#fff" />
          <path d={CUT} stroke="#000" strokeWidth={tile ? 1.3 : 1.9} strokeLinecap="round" />
        </mask>
        {tile && (
          <>
            <linearGradient id={`${id}-h`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor={colors.from} />
              <stop offset="1" stopColor={colors.to} />
            </linearGradient>
            <linearGradient id={`${id}-s`} x1="0" y1="1" x2="1" y2="0">
              <stop offset="0" stopColor={colors.streak} stopOpacity="0" />
              <stop offset=".5" stopColor={colors.glow} />
              <stop offset="1" stopColor={colors.streak} stopOpacity="0" />
            </linearGradient>
          </>
        )}
      </defs>
      {tile && <rect width="32" height="32" rx="7.5" fill={colors.bg} />}
      <path d={H_PATH} fill={tile ? `url(#${id}-h)` : "currentColor"} mask={`url(#${id}-cut)`} />
      {tile && <path d={STREAK} fill={`url(#${id}-s)`} />}
    </svg>
  );
}

export interface LogoProps {
  /** Show "Labs" after the wordmark. */
  labs?: boolean;
  /** Text size in px; the mark scales with it. */
  size?: number;
  /** Product or app name shown after a divider (e.g. "Account", "Admin"). */
  suffix?: string;
  variant?: MarkVariant;
  className?: string;
}

export function HungerNetLogo({ labs, size = 16, suffix, variant = "mono", className }: LogoProps) {
  return (
    <span className={cx("hn-brand", className)} style={{ fontSize: size }}>
      <HungerNetMark size={Math.round(size * 1.5)} variant={variant} />
      <span>
        HungerNet
        {labs && <span className="hn-brand-labs"> Labs</span>}
      </span>
      {suffix && (
        <>
          <span aria-hidden="true" style={{ color: "var(--border-strong)", fontWeight: 400 }}>
            /
          </span>
          <span style={{ color: "var(--text-muted)", fontWeight: 500 }}>{suffix}</span>
        </>
      )}
    </span>
  );
}
