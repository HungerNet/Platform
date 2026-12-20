import { SudoCancelledError, useAuth } from "@hungernet/auth";
import { ApiClientError } from "@hungernet/api-client";
import { useCallback, useEffect, useRef, useState } from "react";

export interface AdminUser {
  id: string;
  username: string;
  email: string | null;
  display_name: string;
  status: "active" | "disabled";
  roles: string[];
  avatar_url: string | null;
  is_superuser: boolean;
  totp_enabled: boolean;
  created_at: string | null;
}

export interface AdminUserDetail extends AdminUser {
  bio: string | null;
  profile_visibility: "public" | "private";
  created_at: string;
  updated_at: string;
  role_ids: string[];
  identities: Array<{
    id: string;
    provider: string;
    provider_subject: string;
    provider_email: string | null;
    created_at: string;
    last_login_at: string | null;
  }>;
  sessions: Array<{
    id: string;
    device_label: string | null;
    created_at: string;
    last_seen_at: string;
    expires_at: string;
    revoked_at: string | null;
  }>;
  permissions: string[];
  storage: { avatar_filename: string | null; avatar_exists: boolean; avatar_bytes: number };
}

export interface Role {
  id: string;
  key: string;
  name: string;
  description: string | null;
  color: string;
  is_system: boolean;
  requires_mfa: boolean;
  permissions: string[];
  member_count: number;
}

export interface PermissionCatalog {
  items: string[];
  descriptions: Record<string, string>;
  groups: Record<string, string[]>;
}

export interface AuditEvent {
  id: string;
  actor_user_id: string | null;
  actor: { id: string; username: string; display_name: string; avatar_url: string | null } | null;
  action: string;
  target_type: string;
  target_id: string;
  target_label: string | null;
  details: string | null;
  created_at: string;
}

export interface Page<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
}

export const SUPERUSER_ROLE = "superuser";

export function useHasPermission() {
  const { user } = useAuth();
  const permissions = new Set(user?.permissions ?? []);
  return (node: string) => permissions.has(node);
}

/** Message for a failed admin request; null when a Sudo prompt was cancelled. */
export function failure(cause: unknown, fallback: string): string | null {
  if (cause instanceof SudoCancelledError) return null;
  if (cause instanceof ApiClientError && cause.fields?.length) {
    return cause.fields.map((field) => field.message.replace(/^Value error,\s*/, "")).join(" ");
  }
  return cause instanceof Error && cause.message ? cause.message : fallback;
}

const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const dateOnly = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

export function formatDateTime(value: string | null | undefined) {
  return value ? dateTime.format(new Date(value)) : "—";
}
export function formatDate(value: string | null | undefined) {
  return value ? dateOnly.format(new Date(value)) : "—";
}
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
  for (const [unit, size] of units) if (Math.abs(seconds) >= size) return format.format(Math.round(seconds / size), unit);
  return "just now";
}

/** Debounced copy of a value (for search inputs). */
export function useDebounced<T>(value: T, delay = 250): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

/**
 * Load data with loading/error state. `reload()` refetches; stale responses are dropped.
 */
export function useResource<T>(load: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | undefined>(undefined);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const request = useRef(0);
  const loader = useRef(load);
  loader.current = load;

  const reload = useCallback(async () => {
    const id = ++request.current;
    setLoading(true);
    try {
      const result = await loader.current();
      if (id === request.current) {
        setData(result);
        setError(null);
      }
    } catch (cause) {
      if (id === request.current) setError(cause);
    } finally {
      if (id === request.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
    // deps are the caller's query inputs
  }, deps);

  return { data, error, loading, reload, setData };
}
