/**
 * status.hungernet.dev Worker. It checks every site, the API and the Minecraft server itself,
 * once a minute, and keeps the results itself, so the page still works when they don't.
 *
 * - `scheduled` (the Cron Trigger) asks the one `StatusMonitor` object to run the checks
 * - `StatusMonitor` runs them and stores the results
 * - `GET /status.json` is what the page reads; everything else is the page
 *
 * See docs/status.md.
 */
import { connect } from "cloudflare:sockets";
import { DurableObject } from "cloudflare:workers";
import { checkAll } from "./monitor/checks";
import { EMPTY, record } from "./monitor/history";
import { COMPONENTS, type StatusData } from "./src/data";

interface Environment {
  ASSETS: Fetcher;
  MONITOR: DurableObjectNamespace<StatusMonitor>;
}

const KEY = "status";
/** Seconds an answer may be reused. New results come once a minute. */
const FRESH_SECONDS = 20;

export class StatusMonitor extends DurableObject<Environment> {
  private running: Promise<void> | null = null;

  /** Check everything. Called while a round is still going, it waits for that one instead. */
  check(): Promise<void> {
    this.running ??= this.round().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async round(): Promise<void> {
    const results = await checkAll(COMPONENTS, { fetch: (url, init) => fetch(url, init), connect });
    this.ctx.storage.kv.put(KEY, record(this.read(), results, Date.now()));
  }

  read(): StatusData {
    return this.ctx.storage.kv.get<StatusData>(KEY) ?? EMPTY;
  }
}

/** The one object there is. It's made near the Hunger SMP, in the eastern United States. */
function monitor(env: Environment) {
  return env.MONITOR.get(env.MONITOR.idFromName("main"), { locationHint: "enam" });
}

async function statusJson(request: Request, env: Environment, ctx: ExecutionContext): Promise<Response> {
  // Without the query string, so nobody can get around the cache.
  const key = new URL("/status.json", request.url).href;
  const cached = await caches.default.match(key);
  if (cached) return cached;
  try {
    const response = Response.json(await monitor(env).read(), {
      headers: { "Cache-Control": `public, max-age=${FRESH_SECONDS}` },
    });
    ctx.waitUntil(caches.default.put(key, response.clone()));
    return response;
  } catch (error) {
    console.error("status_read_failed", error);
    return Response.json({ message: "The status can't be read right now." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}

export default {
  async fetch(request, env, ctx) {
    if (new URL(request.url).pathname !== "/status.json") return env.ASSETS.fetch(request);
    if (request.method !== "GET" && request.method !== "HEAD") return new Response(null, { status: 405, headers: { Allow: "GET, HEAD" } });
    return statusJson(request, env, ctx);
  },
  async scheduled(_controller, env) {
    await monitor(env).check();
  },
} satisfies ExportedHandler<Environment>;
