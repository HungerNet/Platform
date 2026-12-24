import { Accordion } from "radix-ui";
import { Check, Copy, Plus, Upload } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties, type DragEvent, type ReactNode } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { Button, IconButton } from "./Button";
import { cx } from "./cx";

/* ── FAQ accordion ────────────────────────────────────────────────────────────────── */

export interface FaqItem {
  question: string;
  answer: ReactNode;
}

export interface FaqAccordionProps {
  items: ReadonlyArray<FaqItem>;
  className?: string;
  /** The items aren't questions and answers (rules, say), so search engines aren't told that they are. */
  sections?: boolean;
}

/* schema.org, as attributes: the marked-up text is then always the one on the page. */
export const FAQ_PAGE = { itemScope: true, itemType: "https://schema.org/FAQPage" } as const;
export const FAQ_QUESTION = { itemScope: true, itemProp: "mainEntity", itemType: "https://schema.org/Question" } as const;
export const FAQ_ANSWER = { itemScope: true, itemProp: "acceptedAnswer", itemType: "https://schema.org/Answer" } as const;

export function FaqAccordion({ items, className, sections }: FaqAccordionProps) {
  return (
    <Accordion.Root type="multiple" className={cx("hn-accordion", className)} {...(!sections && FAQ_PAGE)}>
      {items.map((item, index) => (
        <Accordion.Item key={index} value={`q${index}`} className="hn-accordion-item" {...(!sections && FAQ_QUESTION)}>
          <Accordion.Header asChild>
            <h3>
              <Accordion.Trigger className="hn-accordion-trigger">
                <span itemProp={sections ? undefined : "name"}>{item.question}</span>
                <Plus aria-hidden="true" />
              </Accordion.Trigger>
            </h3>
          </Accordion.Header>
          {/* Closed answers are in the page too, hidden by the stylesheet: search engines read them there. */}
          <Accordion.Content forceMount className="hn-accordion-content">
            <div {...(!sections && FAQ_ANSWER)}>
              <div className="hn-accordion-content-inner" itemProp={sections ? undefined : "text"}>
                {item.answer}
              </div>
            </div>
          </Accordion.Content>
        </Accordion.Item>
      ))}
    </Accordion.Root>
  );
}

/* ── Copy ─────────────────────────────────────────────────────────────────────────── */

export function useCopy(timeout = 1400): [boolean, (value: string) => Promise<void>] {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const copy = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopied(false), timeout);
    } catch {
      setCopied(false);
    }
  };
  return [copied, copy];
}

export interface CopyFieldProps {
  /** Accessible name of the copy button, e.g. "server address". */
  label: string;
  value: string;
  displayValue?: string;
  className?: string;
}

export function CopyField({ label, value, displayValue, className }: CopyFieldProps) {
  const [copied, copy] = useCopy();
  return (
    <div className={cx("hn-copy", className)}>
      <span className="hn-copy-value">{displayValue ?? value}</span>
      <IconButton
        size="sm"
        label={copied ? "Copied" : `Copy ${label}`}
        icon={copied ? <Check /> : <Copy />}
        onClick={() => void copy(value)}
      />
      <span className="hn-visually-hidden" aria-live="polite">
        {copied ? "Copied to clipboard" : ""}
      </span>
    </div>
  );
}

/* ── File upload ──────────────────────────────────────────────────────────────────── */

export interface FileUploadProps {
  accept: string;
  disabled?: boolean;
  hint: string;
  id: string;
  maxSizeBytes?: number;
  onUpload: (file: File, onProgress: (percent: number) => void) => Promise<void>;
}

export function FileUpload({ accept, disabled = false, hint, id, maxSizeBytes, onUpload }: FileUploadProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState("");

  async function upload(file: File) {
    if (disabled || uploading) return;
    if (maxSizeBytes !== undefined && file.size > maxSizeBytes) {
      setError(`This file is too large (max ${Math.round(maxSizeBytes / 1024 / 1024)} MB).`);
      setProgress(null);
      return;
    }
    setError("");
    setProgress(0);
    setUploading(true);
    try {
      await onUpload(file, (percent) => setProgress(Math.max(0, Math.min(100, percent))));
      setProgress(null);
    } catch (cause) {
      setProgress(null);
      setError(cause instanceof Error ? cause.message : "Could not upload this file.");
    } finally {
      setUploading(false);
    }
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files[0];
    if (file) void upload(file);
  }

  return (
    <div
      className="hn-dropzone"
      data-dragging={dragging || undefined}
      aria-disabled={disabled || undefined}
      onClick={() => !disabled && !uploading && inputRef.current?.click()}
      onDragEnter={(event) => {
        event.preventDefault();
        if (!disabled) setDragging(true);
      }}
      onDragOver={(event) => event.preventDefault()}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={handleDrop}
    >
      <input
        ref={inputRef}
        id={id}
        className="hn-visually-hidden"
        type="file"
        accept={accept}
        tabIndex={-1}
        disabled={disabled || uploading}
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) void upload(file);
        }}
      />
      <Upload size={18} aria-hidden="true" />
      <Button
        size="sm"
        loading={uploading}
        disabled={disabled}
        onClick={(event) => {
          event.stopPropagation();
          inputRef.current?.click();
        }}
      >
        Choose file
      </Button>
      <span className="hn-hint">{hint} — or drop a file here.</span>
      {progress !== null && (
        <div
          className="hn-progress"
          role="progressbar"
          aria-label="Upload progress"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={progress}
        >
          <span style={{ width: `${progress}%` }} />
        </div>
      )}
      {error && (
        <span className="hn-field-error" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}

/* ── Presence ─────────────────────────────────────────────────────────────────────── */

export type PresenceValue = "online" | "idle" | "dnd" | "invisible" | "offline";

export const PRESENCE_OPTIONS: ReadonlyArray<{
  value: "online" | "idle" | "dnd" | "invisible";
  label: string;
  description: string;
}> = [
  { value: "online", label: "Online", description: "" },
  { value: "idle", label: "Idle", description: "" },
  { value: "dnd", label: "Do Not Disturb", description: "You will not receive notifications." },
  { value: "invisible", label: "Invisible", description: "You will appear offline." },
];

export const PRESENCE_LABELS: Record<PresenceValue, string> = {
  online: "Online",
  idle: "Idle",
  dnd: "Do Not Disturb",
  invisible: "Invisible",
  offline: "Offline",
};

const PRESENCE_COLORS: Record<PresenceValue, string> = {
  online: "#3fb97a",
  idle: "#e8b35a",
  dnd: "#e5484d",
  invisible: "#80848e",
  offline: "#80848e",
};

export interface PresenceIndicatorProps {
  status: PresenceValue;
  size?: number;
  /** Adds a ring in the surface colour, for overlapping an avatar. */
  ring?: boolean;
  labelled?: boolean;
  className?: string;
  style?: CSSProperties;
}

/** Presence glyph: dot (online), crescent (idle), barred disc (DND), hollow ring (offline). */
export function PresenceIndicator({ status, size = 12, ring, labelled, className, style }: PresenceIndicatorProps) {
  const label = PRESENCE_LABELS[status];
  return (
    <span
      className={className}
      style={{
        display: "inline-flex",
        width: size,
        height: size,
        color: PRESENCE_COLORS[status],
        borderRadius: "50%",
        boxShadow: ring ? "0 0 0 2.5px var(--surface)" : undefined,
        background: ring ? "var(--surface)" : undefined,
        ...style,
      }}
      role={labelled ? "img" : undefined}
      aria-label={labelled ? label : undefined}
      aria-hidden={labelled ? undefined : true}
      title={label}
    >
      <svg viewBox="0 0 16 16" width={size} height={size} focusable="false" aria-hidden="true">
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
            <rect x="3.6" y="6.6" width="8.8" height="2.8" rx="1.4" fill="var(--surface)" />
          </>
        )}
        {(status === "invisible" || status === "offline") && (
          <circle cx="8" cy="8" r="5.6" fill="none" stroke="currentColor" strokeWidth="4.8" />
        )}
      </svg>
    </span>
  );
}

/* ── Routing helpers ──────────────────────────────────────────────────────────────── */

export function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

/** The route of an old address: goes to the same page below `to` instead of `from`. */
export function Moved({ from, to }: { from: string; to: string }) {
  const { pathname, search, hash } = useLocation();
  return <Navigate to={{ pathname: to + pathname.slice(from.length), search, hash }} replace />;
}

/** Sets the document title. Pass a page name; `suffix` is appended as "Page · Suffix". */
export function usePageTitle(title: string, suffix?: string) {
  useEffect(() => {
    document.title = suffix && title !== suffix ? `${title} · ${suffix}` : title;
  }, [title, suffix]);
}
