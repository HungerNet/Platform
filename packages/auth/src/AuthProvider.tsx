import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { ApiClientError, createApiClient, isOutage } from "@hungernet/api-client";
import type { AuthSession, PresenceStatus, User } from "@hungernet/types";
import { useQueryClient } from "@tanstack/react-query";
import { LegalBanner } from "./LegalBanner";
import { startPresenceHeartbeat } from "./presence";

export type AuthStatus = "loading" | "authenticated" | "unauthenticated";
export type ApiClient = ReturnType<typeof createApiClient>;

export interface AuthState {
  status: AuthStatus;
  user: User | null;
}

export interface AuthContextValue extends AuthState {
  /**
   * Whether someone is signed in can't be found out right now, because the API doesn't answer.
   * `status` stays "loading" and the provider keeps asking; pages can show `<Unreachable />`.
   */
  unreachable: boolean;
  /** API client bound to this app (session cookie for Account, app token elsewhere). */
  client: ApiClient;
  refresh: () => Promise<void>;
  signOut: () => Promise<void>;
  /** Patch the cached user after a successful mutation (e.g. presence change). */
  updateUser: (patch: Partial<User>) => void;
}

export interface AuthProviderProps {
  children: ReactNode;
  clientId?: string;
  /**
   * Send presence heartbeats while a tab is open. Off by default: only platform apps
   * (hungernet.dev, Account, Admin) opt in; product and marketing sites do not track presence.
   */
  presence?: boolean;
}

interface UserInfoPayload {
  id: string;
  username: string;
  display_name: string;
  avatar_url: string | null;
  permissions?: string[];
  presence?: PresenceStatus;
  custom_status?: string | null;
}

/** After an attempt without an answer, the next one follows this many milliseconds later. */
const RETRY_AFTER_MS = [2_000, 5_000, 15_000, 30_000, 60_000];

const AuthContext = createContext<AuthContextValue | null>(null);

function fromSession(session: AuthSession | null): User | null {
  const profile = session?.user;
  if (!profile) return null;
  return {
    id: profile.id,
    username: profile.username,
    displayName: profile.displayName,
    avatarUrl: profile.avatarUrl ?? null,
    status: "active",
    createdAt: new Date().toISOString(),
    permissions: profile.permissions ?? [],
    presence: profile.presence ?? "online",
    customStatus: profile.customStatus ?? null,
  };
}

function fromUserInfo(profile: UserInfoPayload): User {
  return {
    id: profile.id,
    username: profile.username,
    displayName: profile.display_name,
    avatarUrl: profile.avatar_url,
    status: "active",
    createdAt: new Date().toISOString(),
    permissions: profile.permissions ?? [],
    presence: profile.presence ?? "online",
    customStatus: profile.custom_status ?? null,
  };
}

export function AuthProvider({ children, clientId, presence = false }: AuthProviderProps) {
  const apiClientId = clientId === "account" ? undefined : clientId;
  const client = useMemo(
    () => createApiClient({ credentials: "include", clientId: apiClientId }),
    [apiClientId],
  );
  const [state, setState] = useState<AuthState>({ status: "loading", user: null });
  const [unanswered, setUnanswered] = useState(0);
  const latest = useRef(0);
  const cache = useQueryClient();

  /** Who is signed in; `null` for a visitor. Throws when there's no telling. */
  const whoIsIt = useCallback(async (): Promise<User | null> => {
    const visitor = (error: unknown) => {
      if (error instanceof ApiClientError && !isOutage(error.status)) return null;
      throw error;
    };
    const user = fromSession(await client.get<AuthSession>("/auth/session").catch(visitor));
    if (user || !apiClientId) return user;
    const profile = await client.get<UserInfoPayload>("/auth/userinfo").catch(visitor);
    return profile ? fromUserInfo(profile) : null;
  }, [apiClientId, client]);

  const refresh = useCallback(async () => {
    const attempt = ++latest.current;
    try {
      const user = await whoIsIt();
      if (attempt !== latest.current) return;
      setState({ status: user ? "authenticated" : "unauthenticated", user });
      setUnanswered(0);
    } catch {
      // An outage signs nobody out: what was known stays, and the effect below asks again.
      if (attempt === latest.current) setUnanswered((count) => count + 1);
    }
  }, [whoIsIt]);

  useEffect(() => {
    if (unanswered === 0) return;
    const again = () => void refresh();
    const timer = window.setTimeout(again, RETRY_AFTER_MS[Math.min(unanswered, RETRY_AFTER_MS.length) - 1]);
    window.addEventListener("online", again);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("online", again);
    };
  }, [refresh, unanswered]);

  const signOut = useCallback(async () => {
    if (apiClientId) client.clearAccessToken();
    await client.post("/auth/logout", {}).catch(() => undefined);
    if (apiClientId) client.clearAccessToken();
    latest.current += 1; // an answer still on its way is about the session that just ended
    setUnanswered(0);
    setState({ status: "unauthenticated", user: null });
    // Nothing the account could see may outlive it (shared computers).
    cache.removeQueries({ queryKey: ["api"] });
  }, [apiClientId, cache, client]);

  const updateUser = useCallback((patch: Partial<User>) => {
    setState((current) =>
      current.user ? { ...current, user: { ...current.user, ...patch } } : current,
    );
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const signedInUserId = state.status === "authenticated" ? state.user?.id : undefined;
  useEffect(() => {
    if (!presence || !signedInUserId || typeof window === "undefined") return;
    return startPresenceHeartbeat(client, (next) =>
      updateUser({ presence: next.status, customStatus: next.custom_status }),
    );
  }, [client, presence, signedInUserId, updateUser]);

  const value = useMemo<AuthContextValue>(
    () => ({ ...state, unreachable: state.status === "loading" && unanswered > 0, client, refresh, signOut, updateUser }),
    [state, unanswered, client, refresh, signOut, updateUser],
  );

  return (
    <AuthContext.Provider value={value}>
      {children}
      {signedInUserId && <LegalBanner />}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used within an AuthProvider");
  return context;
}

/** True only when the user can open the admin application (`admin.access`). */
export function canAccessAdmin(user: User | null | undefined): boolean {
  return Boolean(user?.permissions?.includes("admin.access"));
}

export function RequireAuth({ children, fallback = null }: { children: ReactNode; fallback?: ReactNode }) {
  const { status, user } = useAuth();
  if (status === "loading" || !user) return <>{fallback}</>;
  return <>{children}</>;
}

export function RequirePermission({
  permission,
  children,
  fallback = null,
}: {
  permission: string;
  children: ReactNode;
  fallback?: ReactNode;
}) {
  const { user } = useAuth();
  if (!(user?.permissions ?? []).includes(permission)) return <>{fallback}</>;
  return <>{children}</>;
}
