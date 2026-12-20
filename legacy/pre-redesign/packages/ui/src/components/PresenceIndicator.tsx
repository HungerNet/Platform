import type { CSSProperties } from "react"

/** Selected statuses plus what other people see ("offline"). Discord ordering. */
export type PresenceValue = "online" | "idle" | "dnd" | "invisible" | "offline"

export const PRESENCE_OPTIONS: ReadonlyArray<{
  value: "online" | "idle" | "dnd" | "invisible"
  label: string
  description: string
}> = [
  { value: "online", label: "Online", description: "" },
  { value: "idle", label: "Idle", description: "" },
  { value: "dnd", label: "Do Not Disturb", description: "You will not receive notifications." },
  { value: "invisible", label: "Invisible", description: "You will appear offline." },
]

export const PRESENCE_LABELS: Record<PresenceValue, string> = {
  online: "Online",
  idle: "Idle",
  dnd: "Do Not Disturb",
  invisible: "Invisible",
  offline: "Offline",
}

export interface PresenceIndicatorProps {
  status: PresenceValue
  /** Diameter in px (default 12). */
  size?: number
  /** Adds the cut-out ring used when the indicator overlaps an avatar. */
  ring?: boolean
  className?: string
  /** Render with an accessible label instead of being decorative. */
  labelled?: boolean
}

/**
 * Discord-style presence glyph: green dot (online), crescent moon (idle), red disc with a
 * bar (do not disturb), hollow grey ring (invisible / offline). Used by the profile control
 * and the public profile page so presence looks identical everywhere.
 */
export default function PresenceIndicator({
  status,
  size = 12,
  ring = false,
  className = "",
  labelled = false,
}: PresenceIndicatorProps) {
  const style = { "--presence-size": `${size}px` } as CSSProperties
  const label = PRESENCE_LABELS[status]
  return (
    <span
      className={`presence-indicator presence-indicator--${status}${ring ? " presence-indicator--ring" : ""} ${className}`.trim()}
      style={style}
      role={labelled ? "img" : undefined}
      aria-label={labelled ? label : undefined}
      aria-hidden={labelled ? undefined : true}
      title={label}
    >
      <svg viewBox="0 0 16 16" focusable="false" aria-hidden="true">
        {status === "online" && <circle cx="8" cy="8" r="8" fill="currentColor" />}
        {status === "idle" && (
          <path
            fill="currentColor"
            d="M8 0a8 8 0 1 0 8 8 6.2 6.2 0 0 1-3 .78A6.25 6.25 0 0 1 6.75 2.53 6.2 6.2 0 0 1 8 0Z"
            transform="rotate(-25 8 8)"
          />
        )}
        {status === "dnd" && (
          <>
            <circle cx="8" cy="8" r="8" fill="currentColor" />
            <rect x="3.6" y="6.6" width="8.8" height="2.8" rx="1.4" fill="var(--presence-cutout, #0d1924)" />
          </>
        )}
        {(status === "invisible" || status === "offline") && (
          <circle cx="8" cy="8" r="5.6" fill="none" stroke="currentColor" strokeWidth="4.8" />
        )}
      </svg>
    </span>
  )
}
