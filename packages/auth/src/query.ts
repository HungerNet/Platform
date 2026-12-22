/**
 * Loading data, on TanStack Query: one cache per page load, cancelled requests, no duplicate
 * fetches, one retry when the network or server fails. Pages use these hooks instead of
 * fetching in `useEffect`.
 *
 *   const teams = useApiQuery<Team[]>("/teams/mine");
 *   const project = useLoader(["project", slug], (signal) => fetchProject(slug, signal));
 *
 * After a change, put the API's answer straight in (`setData`), fetch again (`reload`), or
 * refresh everything under a path (`useRefresh`).
 */
import { ApiClientError } from "@hungernet/api-client";
import {
  keepPreviousData,
  QueryClient,
  QueryClientProvider,
  useQuery,
  useQueryClient,
  type QueryKey,
} from "@tanstack/react-query";
import { useCallback } from "react";
import { useAuth } from "./AuthProvider";

export { QueryClientProvider };

const RETRY_DELAY_MS = 800;

/** Worth another try: the network dropped or the server hiccupped, not "no" for an answer. */
function shouldRetry(failures: number, error: unknown): boolean {
  if (failures >= 1) return false;
  return !(error instanceof ApiClientError) || error.status >= 500;
}

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: shouldRetry,
        retryDelay: RETRY_DELAY_MS,
        // Coming back to a tab must not reload a form someone is filling in.
        refetchOnWindowFocus: false,
      },
    },
  });
}

export interface LoaderOptions {
  /** Wait (e.g. until someone is signed in). */
  enabled?: boolean;
  /** Keep showing the last result while the next one loads (searches, pages of a list). */
  keepPrevious?: boolean;
  /** How long a result is reused without asking again, in milliseconds. */
  staleTime?: number;
  /** Fetch again this often while the tab is visible, in milliseconds. */
  refetchInterval?: number | false;
  /** Never show an earlier result first: for editors, which copy it into a form. */
  fresh?: boolean;
}

export interface Loaded<T> {
  data: T | undefined;
  /** Why the last attempt failed; `null` when it worked. */
  error: unknown;
  /** A request is running, first or again. */
  loading: boolean;
  reload: () => Promise<void>;
  /** Replace the data after a change, without a request. */
  setData: (next: T | ((current: T | undefined) => T | undefined)) => void;
}

/** Load anything, cached under `key`. `load` must pass its signal on so requests can stop. */
export function useLoader<T>(
  key: QueryKey,
  load: (signal: AbortSignal) => Promise<T>,
  { enabled = true, keepPrevious = false, staleTime = 0, refetchInterval = false, fresh = false }: LoaderOptions = {},
): Loaded<T> {
  const cache = useQueryClient();
  const hash = JSON.stringify(key);
  const query = useQuery<T>({
    queryKey: key,
    queryFn: ({ signal }) => load(signal),
    enabled,
    staleTime,
    refetchInterval,
    gcTime: fresh ? 0 : undefined,
    placeholderData: keepPrevious ? keepPreviousData : undefined,
  });
  const { refetch } = query;
  const reload = useCallback(async () => {
    await refetch();
  }, [refetch]);
  const setData = useCallback<Loaded<T>["setData"]>(
    (next) => {
      cache.setQueryData<T>(JSON.parse(hash) as QueryKey, next as T);
    },
    [cache, hash],
  );
  // Trying again with nothing to show clears the error, so pages go back to "loading".
  const retrying = query.isFetching && query.data === undefined;
  return { data: query.data, error: retrying ? null : query.error, loading: query.isFetching, reload, setData };
}

function apiKey(userId: string | undefined, path: string | null): QueryKey {
  return ["api", userId ?? null, path];
}

/** `GET` a path of the API as the signed-in account; the path is the cache key. */
export function useApiQuery<T>(path: string | null, options: LoaderOptions = {}): Loaded<T> {
  const { client, user } = useAuth();
  return useLoader<T>(apiKey(user?.id, path), (signal) => client.get<T>(path ?? "", { signal }), {
    ...options,
    enabled: path !== null && options.enabled !== false,
  });
}

/** `refresh("/admin/email")` fetches every loaded path that starts with that again. */
export function useRefresh() {
  const cache = useQueryClient();
  return useCallback(
    (prefix: string) =>
      cache.invalidateQueries({
        predicate: ({ queryKey }) =>
          queryKey[0] === "api" && typeof queryKey[2] === "string" && queryKey[2].startsWith(prefix),
      }),
    [cache],
  );
}
