import { useId, type CSSProperties } from "react";
import { cx } from "./cx";

/**
 * The HungerNet mark: a heavy H struck by a white-hot diagonal streak throwing sparks, after the
 * original raster icon (repo root `hungernet-icon-1024 (1).png`). Master files: brand/hungernet/logo/.
 * Variants:
 *  - "ember": the full-colour mark on its night disc (headers, app icons)
 *  - "labs":  the same mark in HungerNet Labs colours (electric blue H, magenta streak)
 *  - "mono":  the H in currentColor with the streak cut through it (footers, small UI)
 * Geometry is on a 64-unit grid; keep it in step with brand/hungernet/logo/*.svg.
 */
export type MarkVariant = "mono" | "ember" | "labs";

const H_PATH = "M17 18.5h10.2v10.6h9.6V18.5H47v27H36.8V35.4h-9.6v10.1H17z";
const STREAK_FROM = [3.2, 46.2] as const;
const STREAK_TO = [61.4, 18.3] as const;
const STREAK_HOT = [35.79, 30.58] as const;
const STREAK_ANGLE = -25.61;
const STREAK_GLOW = "M3.20 46.20Q37.95 35.08 61.40 18.30Q33.63 26.07 3.20 46.20Z";
const STREAK_BODY = "M3.20 46.20Q36.79 32.65 61.40 18.30Q34.80 28.50 3.20 46.20Z";
const STREAK_CORE = "M3.20 46.20Q36.22 31.48 61.40 18.30Q35.36 29.67 3.20 46.20Z";
const CUT = "M1.5 47 63 17.5";
/** [cx, cy, r, palette index (0 hottest … 4 coolest), opacity] */
const SPARKS: ReadonlyArray<readonly [number, number, number, number, number]> = [
  [42.82, 24.33, 0.55, 1, 1],
  [44.45, 21.77, 0.35, 2, 0.9],
  [47.77, 22.72, 0.45, 0, 1],
  [49.45, 20.26, 0.3, 3, 0.85],
  [52.3, 20.22, 0.38, 1, 0.9],
  [40.06, 24.54, 0.28, 4, 0.8],
  [54.97, 19.83, 0.3, 0, 0.8],
  [48.3, 26.8, 0.3, 3, 0.75],
  [41.23, 29.97, 0.4, 1, 0.9],
  [26.31, 37.67, 0.42, 2, 0.9],
  [23.88, 40.06, 0.3, 4, 0.8],
  [29.2, 37.73, 0.26, 1, 0.7],
  [20.77, 39.55, 0.34, 0, 0.85],
  [29.69, 31.28, 0.3, 2, 0.75],
  [18.38, 42.03, 0.24, 4, 0.7],
  [56.65, 17.36, 0.22, 2, 0.7],
];
/** Short motion-streaked embers, drawn parallel to the streak. */
const EMBERS = ["M43.81 23.41l1.44 -0.69", "M51.35 21.23l1.08 -0.52", "M25.28 38.50l1.17 -0.56"];

interface Palette {
  disc: [string, string];
  h: [string, string, string];
  hGlow: [string, string, string];
  glow: string;
  body: [string, string, string, string];
  core: [string, string];
  hot: [string, string];
  sparks: [string, string, string, string, string];
}

const PALETTES: Record<Exclude<MarkVariant, "mono">, Palette> = {
  ember: {
    disc: ["#11111a", "#04040a"],
    h: ["#ffa51c", "#ff6414", "#d6120f"],
    hGlow: ["#ffd27a", "#ff8a1a", "#ff5a12"],
    glow: "#ff4a0a",
    body: ["#e3161a", "#ff5a12", "#ffc23a", "#ff7a1a"],
    core: ["#fff3d6", "#ffe3a0"],
    hot: ["#fff1c2", "#ffb02a"],
    sparks: ["#ffe7a8", "#ffd27a", "#ffb347", "#ff9a2a", "#ff7a1a"],
  },
  labs: {
    disc: ["#0d1020", "#04050c"],
    h: ["#4aa3ff", "#2f74ff", "#1f3fe0"],
    hGlow: ["#ffc2f4", "#ff6ee6", "#b44dff"],
    glow: "#d83cff",
    body: ["#7a2cff", "#c43cff", "#ffb3f2", "#ff4fe0"],
    core: ["#fff0fd", "#ffd0f6"],
    hot: ["#ffe6fb", "#ff7ae8"],
    sparks: ["#fff0fd", "#ffc2f4", "#ff8ae9", "#ff4fe0", "#c43cff"],
  },
};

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
  const a11y = {
    role: title ? "img" : undefined,
    "aria-label": title,
    "aria-hidden": title ? undefined : true,
    focusable: "false" as const,
  };

  if (variant === "mono") {
    return (
      <svg viewBox="4 4 56 56" width={size} height={size} className={cx("hn-brand-mark", className)} style={style} {...a11y}>
        <defs>
          <mask id={`${id}-cut`} maskUnits="userSpaceOnUse" x="0" y="0" width="64" height="64">
            <rect width="64" height="64" fill="#fff" />
            <path d={CUT} stroke="#000" strokeWidth={3.4} strokeLinecap="round" />
          </mask>
        </defs>
        <path d={H_PATH} fill="currentColor" mask={`url(#${id}-cut)`} />
      </svg>
    );
  }

  const p = PALETTES[variant];
  const [hx, hy] = STREAK_HOT;
  const line = {
    x1: STREAK_FROM[0],
    y1: STREAK_FROM[1],
    x2: STREAK_TO[0],
    y2: STREAK_TO[1],
    gradientUnits: "userSpaceOnUse" as const,
  };
  const sparkDots = SPARKS.map(([cx_, cy, r, tone, opacity], index) => (
    <circle key={index} cx={cx_} cy={cy} r={r} fill={p.sparks[tone]} opacity={opacity} />
  ));
  return (
    <svg
      viewBox="0 0 64 64"
      width={size}
      height={size}
      className={cx("hn-brand-mark", "hn-brand-mark--color", className)}
      style={style}
      {...a11y}
    >
      <defs>
        <radialGradient id={`${id}-disc`} cx=".5" cy=".45" r=".6">
          <stop offset="0" stopColor={p.disc[0]} />
          <stop offset="1" stopColor={p.disc[1]} />
        </radialGradient>
        <linearGradient id={`${id}-h`} x1=".75" y1="0" x2=".25" y2="1">
          <stop offset="0" stopColor={p.h[0]} />
          <stop offset=".5" stopColor={p.h[1]} />
          <stop offset="1" stopColor={p.h[2]} />
        </linearGradient>
        <radialGradient id={`${id}-hg`} cx={hx} cy={hy} r="15" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor={p.hGlow[0]} stopOpacity=".75" />
          <stop offset=".45" stopColor={p.hGlow[1]} stopOpacity=".3" />
          <stop offset="1" stopColor={p.hGlow[2]} stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${id}-body`} {...line}>
          <stop offset="0" stopColor={p.body[0]} stopOpacity="0" />
          <stop offset=".3" stopColor={p.body[1]} />
          <stop offset="0.56" stopColor={p.body[2]} />
          <stop offset=".85" stopColor={p.body[3]} />
          <stop offset="1" stopColor={p.body[1]} stopOpacity="0" />
        </linearGradient>
        <linearGradient id={`${id}-core`} {...line}>
          <stop offset=".08" stopColor={p.core[0]} stopOpacity="0" />
          <stop offset=".3" stopColor={p.core[1]} stopOpacity=".8" />
          <stop offset="0.56" stopColor="#ffffff" />
          <stop offset=".82" stopColor={p.core[1]} stopOpacity=".8" />
          <stop offset=".98" stopColor={p.core[0]} stopOpacity="0" />
        </linearGradient>
        <radialGradient id={`${id}-hot`}>
          <stop offset="0" stopColor="#ffffff" />
          <stop offset=".35" stopColor={p.hot[0]} stopOpacity=".9" />
          <stop offset="1" stopColor={p.hot[1]} stopOpacity="0" />
        </radialGradient>
        <filter id={`${id}-blur`} x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="1.2" />
        </filter>
        <filter id={`${id}-soft`} x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation=".45" />
        </filter>
        <clipPath id={`${id}-hc`}>
          <path d={H_PATH} />
        </clipPath>
      </defs>
      <circle cx="32" cy="32" r="32" fill={`url(#${id}-disc)`} />
      <path d={H_PATH} fill={`url(#${id}-h)`} />
      <rect width="64" height="64" fill={`url(#${id}-hg)`} clipPath={`url(#${id}-hc)`} />
      <path d={STREAK_GLOW} fill={p.glow} opacity=".55" filter={`url(#${id}-blur)`} />
      <path d={STREAK_BODY} fill={`url(#${id}-body)`} />
      <path d={STREAK_CORE} fill={`url(#${id}-core)`} />
      <ellipse
        cx={hx}
        cy={hy}
        rx="9.5"
        ry="1.2"
        transform={`rotate(${STREAK_ANGLE} ${hx} ${hy})`}
        fill={`url(#${id}-hot)`}
        filter={`url(#${id}-soft)`}
      />
      <g filter={`url(#${id}-soft)`} opacity=".6">
        {sparkDots}
      </g>
      {sparkDots}
      {EMBERS.map((d, index) => (
        <path key={index} d={d} stroke={p.sparks[1]} strokeWidth=".32" strokeLinecap="round" opacity=".85" />
      ))}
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

export function HungerNetLogo({ labs, size = 16, suffix, variant = labs ? "labs" : "ember", className }: LogoProps) {
  return (
    <span className={cx("hn-brand", className)} style={{ fontSize: size }}>
      <HungerNetMark size={Math.round(size * (variant === "mono" ? 1.5 : 1.9))} variant={variant} />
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
