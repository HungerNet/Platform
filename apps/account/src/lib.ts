import type { ProfileGradient, ProfileLink } from "@hungernet/types";
import { SudoCancelledError, useApiQuery } from "@hungernet/auth";
import { ApiClientError } from "@hungernet/api-client";

export interface ProfileRecord {
  id?: string;
  username: string;
  email: string | null;
  email_verified: boolean;
  /** A requested new address that still has to be confirmed. */
  pending_email: string | null;
  /** The platform can send email, so confirmations and resets work. */
  email_available: boolean;
  display_name: string;
  bio: string | null;
  avatar_url: string | null;
  profile_background_url: string | null;
  profile_gradient: ProfileGradient | null;
  profile_links: ProfileLink[];
  profile_readme: string | null;
  accent_color: string | null;
  show_starred: boolean;
  show_teams: boolean;
  show_presence: boolean;
  totp_enabled?: boolean;
  mfa_required?: boolean;
  has_password?: boolean;
}

/** The signed-in account's own record; every page shares one cached copy. */
export function useAccount() {
  return useApiQuery<ProfileRecord>("/users/me");
}

export const PASSWORD_HINT = "At least 12 characters, including a symbol.";

const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const dateOnly = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

export function formatDateTime(value: string | null | undefined): string {
  return value ? dateTime.format(new Date(value)) : "—";
}

export function formatDate(value: string | null | undefined): string {
  return value ? dateOnly.format(new Date(value)) : "—";
}

/** "3 minutes ago" style relative time. */
export function relativeTime(value: string | null | undefined): string {
  if (!value) return "never";
  const seconds = Math.round((new Date(value).getTime() - Date.now()) / 1000);
  const units: Array<[Intl.RelativeTimeFormatUnit, number]> = [
    ["year", 31536000],
    ["month", 2592000],
    ["week", 604800],
    ["day", 86400],
    ["hour", 3600],
    ["minute", 60],
  ];
  const format = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
  for (const [unit, size] of units) {
    if (Math.abs(seconds) >= size) return format.format(Math.round(seconds / size), unit);
  }
  return "just now";
}

/** User-facing message for a failed request; null for a cancelled sudo prompt. */
export function failure(cause: unknown, fallback: string): string | null {
  if (cause instanceof SudoCancelledError) return null;
  if (cause instanceof ApiClientError && cause.fields?.length) {
    return cause.fields.map((field) => field.message.replace(/^Value error,\s*/, "")).join(" ");
  }
  return cause instanceof Error && cause.message ? cause.message : fallback;
}
