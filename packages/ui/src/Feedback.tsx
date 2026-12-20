import { Avatar as RadixAvatar } from "radix-ui";
import { AlertTriangle, CheckCircle2, Info, OctagonAlert } from "lucide-react";
import type { CSSProperties, HTMLAttributes, ReactNode } from "react";
import { cx } from "./cx";

export function Spinner({ size, label, className }: { size?: number; label?: string; className?: string }) {
  return (
    <span
      className={cx("hn-spinner", className)}
      style={size ? ({ "--spinner-size": `${size}px` } as CSSProperties) : undefined}
      role={label ? "status" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    />
  );
}

export interface SkeletonProps extends HTMLAttributes<HTMLSpanElement> {
  width?: number | string;
  height?: number | string;
  radius?: number | string;
}

export function Skeleton({ width, height, radius, style, className, ...props }: SkeletonProps) {
  return (
    <span
      aria-hidden="true"
      className={cx("hn-skeleton", className)}
      style={{ width, height, borderRadius: radius, ...style }}
      {...props}
    />
  );
}

export type BadgeTone = "neutral" | "accent" | "success" | "warning" | "danger" | "solid";

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone;
  dot?: boolean;
  icon?: ReactNode;
}

export function Badge({ tone = "neutral", dot, icon, className, children, ...props }: BadgeProps) {
  return (
    <span className={cx("hn-badge", tone !== "neutral" && `hn-badge--${tone}`, className)} {...props}>
      {dot && <span className="hn-badge-dot" aria-hidden="true" />}
      {icon}
      {children}
    </span>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="hn-kbd">{children}</kbd>;
}

export interface AvatarProps {
  src?: string | null;
  name: string;
  size?: number;
  square?: boolean;
  className?: string;
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function Avatar({ src, name, size = 32, square, className }: AvatarProps) {
  return (
    <RadixAvatar.Root
      className={cx("hn-avatar", square && "hn-avatar--square", className)}
      style={{ "--avatar-size": `${size}px` } as CSSProperties}
    >
      {src && <RadixAvatar.Image src={src} alt="" />}
      <RadixAvatar.Fallback delayMs={src ? 400 : 0} aria-hidden="true">
        {initials(name)}
      </RadixAvatar.Fallback>
    </RadixAvatar.Root>
  );
}

export type CalloutTone = "neutral" | "info" | "success" | "warning" | "danger";

const CALLOUT_ICONS: Record<CalloutTone, ReactNode> = {
  neutral: <Info />,
  info: <Info />,
  success: <CheckCircle2 />,
  warning: <AlertTriangle />,
  danger: <OctagonAlert />,
};

export interface CalloutProps {
  tone?: CalloutTone;
  title?: ReactNode;
  children?: ReactNode;
  icon?: ReactNode;
  action?: ReactNode;
  className?: string;
}

export function Callout({ tone = "neutral", title, children, icon, action, className }: CalloutProps) {
  return (
    <div
      className={cx("hn-callout", tone !== "neutral" && `hn-callout--${tone}`, className)}
      role={tone === "danger" ? "alert" : undefined}
    >
      {icon ?? CALLOUT_ICONS[tone]}
      <div className="hn-stack" style={{ gap: 2, flex: 1, minWidth: 0 }}>
        {title && <div className="hn-callout-title">{title}</div>}
        {children && <div className="hn-callout-body">{children}</div>}
      </div>
      {action}
    </div>
  );
}
