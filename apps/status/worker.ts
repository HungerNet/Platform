/**
 * status.hungernet.dev Worker. It checks every site, the API and the Minecraft server itself,
 * once a minute, and keeps the results itself, so the page still works when they don't.
 *
 * - `scheduled` (the Cron Trigger) asks the one `StatusMonitor` object to run the checks
 * - `StatusMonitor` runs them and stores the results
 * - when something goes down or comes back, it writes to the addresses in `ALERT_TO`
 * - `GET /status.json` is what the page reads; everything else is the page
 *
 * See docs/status.md.
 */
import { connect } from "cloudflare:sockets";
import { DurableObject } from "cloudflare:workers";
import { NO_ALERTS, recipientsIn, sendAlerts, type AlertState } from "./monitor/alerts";
import { checkAll } from "./monitor/checks";
import { EMPTY, record } from "./monitor/history";
import { COMPONENTS, type StatusData } from "./src/data";

interface Environment {
  ASSETS: Fetcher;
  MONITOR: DurableObjectNamespace<StatusMonitor>;
  EMAIL: SendEmail;
  /** Who gets the outage emails. A secret, because the repository is public; without it there are none. */
  ALERT_TO?: string;
  ALERT_FROM: string;
}

const KEY = "status";
const ALERTS_KEY = "alerts";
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
    const data = record(this.read(), results, Date.now());
    this.ctx.storage.kv.put(KEY, data);
    try {
      await this.alert(data);
    } catch (error) {
      console.error("alerts_failed", error);
    }
  }

  private async alert(data: StatusData): Promise<void> {
    const before = this.ctx.storage.kv.get<AlertState>(ALERTS_KEY) ?? NO_ALERTS;
    const from = { name: "HungerNet status", email: this.env.ALERT_FROM };
    const after = await sendAlerts(before, recipientsIn(this.env.ALERT_TO), data, (to, mail) => this.env.EMAIL.send({ from, to, ...mail }), Date.now());
    if (JSON.stringify(after) !== JSON.stringify(before)) this.ctx.storage.kv.put(ALERTS_KEY, after);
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

/** What isn't a file. For a page, the app says that there is none here. */
async function notFound(request: Request, env: Environment): Promise<Response> {
  const isPage = (request.method === "GET" || request.method === "HEAD") && !/\.\w+$/.test(new URL(request.url).pathname);
  if (!isPage) return new Response("Not found", { status: 404 });
  const app = await env.ASSETS.fetch(new URL("/", request.url));
  // The file's own headers have the security policy, which knows its scripts.
  const headers = new Headers(app.headers);
  headers.delete("ETag");
  headers.set("Cache-Control", "no-store");
  headers.set("X-Robots-Tag", "noindex");
  return new Response(request.method === "HEAD" ? null : app.body, { status: 404, headers });
}

export default {
  async fetch(request, env, ctx) {
    if (new URL(request.url).pathname !== "/status.json") {
      const file = await env.ASSETS.fetch(request);
      return file.status === 404 ? notFound(request, env) : file;
    }
    if (request.method !== "GET" && request.method !== "HEAD") return new Response(null, { status: 405, headers: { Allow: "GET, HEAD" } });
    return statusJson(request, env, ctx);
  },
  async scheduled(_controller, env) {
    await monitor(env).check();
  },
} satisfies ExportedHandler<Environment>;
