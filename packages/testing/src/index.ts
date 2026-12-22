import "./matchers";
import { vi } from "vitest";

export interface FakeRequest {
  method: string;
  /** Without `/api/v1` and the query string. */
  path: string;
  query: URLSearchParams;
  /** The parsed JSON body, if there was one. */
  body: Record<string, unknown>;
  headers: Headers;
}

/** An answer with its own status, e.g. `reply(429, …, { "Retry-After": "60" })`. */
export class Reply {
  constructor(
    readonly status: number,
    readonly body?: unknown,
    readonly headers: Record<string, string> = {},
  ) {}
}
export const reply = (status: number, body?: unknown, headers?: Record<string, string>) => new Reply(status, body, headers);

/** The API's error shape. */
export const refuse = (status: number, code: string, message: string) => reply(status, { code, message });

type Answer = unknown | ((request: FakeRequest) => unknown);

export interface FakeApi {
  /** Every request, oldest first. */
  calls: FakeRequest[];
  /** The bodies sent to one route, oldest first. */
  sent: (route: string) => Array<Record<string, unknown>>;
  /** Add or replace answers during a test. */
  on: (routes: Record<string, Answer>) => void;
}

const DEFAULTS: Record<string, Answer> = {
  "GET /auth/csrf": { csrfToken: "test-csrf" },
  "GET /auth/session": { authenticated: false, user: null },
  "POST /auth/refresh": () => refuse(401, "unauthorized", "Not signed in"),
};

/**
 * Stand in for the API: replaces `fetch` until the test ends. Routes are `"METHOD /path"`; the
 * answer is the JSON body, a `reply(…)`, or a function of the request.
 */
export function fakeApi(routes: Record<string, Answer> = {}): FakeApi {
  const table = new Map<string, Answer>(Object.entries({ ...DEFAULTS, ...routes }));
  const calls: FakeRequest[] = [];

  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init: RequestInit = {}) => {
    if (init.signal?.aborted) throw new DOMException("Aborted", "AbortError");
    const url = new URL(input instanceof Request ? input.url : String(input), window.location.origin);
    const request: FakeRequest = {
      method: (init.method ?? "GET").toUpperCase(),
      path: url.pathname.replace(/^\/api\/v1/, ""),
      query: url.searchParams,
      body: typeof init.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : {},
      headers: new Headers(init.headers),
    };
    calls.push(request);
    const route = `${request.method} ${request.path}`;
    const answer = table.has(route) ? table.get(route) : refuse(404, "not_found", `No answer planned for ${route}`);
    const result: unknown = typeof answer === "function" ? await (answer as (r: FakeRequest) => unknown)(request) : answer;
    const { status, body, headers } = result instanceof Reply ? result : new Reply(200, result);
    return new Response(status === 204 ? null : JSON.stringify(body ?? null), {
      status,
      headers: { "Content-Type": "application/json", ...headers },
    });
  });

  return {
    calls,
    sent: (route) => calls.filter((call) => `${call.method} ${call.path}` === route).map((call) => call.body),
    on: (more) => Object.entries(more).forEach(([route, answer]) => table.set(route, answer)),
  };
}

/** `GET /auth/session` for someone signed in. */
export function signedInSession(user: Partial<{ id: string; username: string; displayName: string; permissions: string[] }> = {}) {
  return {
    authenticated: true,
    user: { id: "user-1", username: "sam", displayName: "Sam", avatarUrl: null, permissions: [], ...user },
  };
}
