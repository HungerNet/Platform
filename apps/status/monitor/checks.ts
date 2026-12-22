/** Finding out whether something works, from the outside, like a visitor would. */
import type { Component } from "../src/data";
import { PingError, pingMinecraft, type Connect } from "./minecraft";

export type Result =
  | { up: true; milliseconds: number; players?: number; max_players?: number }
  /** `reason` is shown to everyone. */
  | { up: false; reason: string }
  /** Couldn't tell. */
  | null;

export interface Network {
  fetch: (url: string, init?: RequestInit) => Promise<Response>;
  connect: Connect;
}

const TIMEOUT = 8_000;
/** One lost packet isn't an outage, so a failure only counts when it happens twice. */
const RETRY_AFTER = 4_000;
/** Workers wait for at most six answers at a time; a queue would look like slow sites. */
const AT_ONCE = 5;
const USER_AGENT = "Mozilla/5.0 (compatible; StatusCheck/1.0; +https://status.hungernet.dev)";

const NO_ANSWER = "Didn't answer";

const wait = (milliseconds: number) => new Promise<void>((resolve) => setTimeout(resolve, milliseconds));

/** Cloudflare's own errors for "the server behind this doesn't respond" (520 to 526, and 530). */
const isUnreachable = (status: number) => (status >= 520 && status <= 526) || status === 530;

async function checkSite(url: string, network: Network): Promise<Result> {
  const started = Date.now();
  let response: Response;
  try {
    response = await network.fetch(url, {
      headers: { "User-Agent": USER_AGENT, "Cache-Control": "no-cache" },
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT),
    });
  } catch {
    return { up: false, reason: NO_ANSWER };
  }
  const milliseconds = Date.now() - started;
  await response.body?.cancel().catch(() => undefined);
  // Cloudflare took the check for a bot. That says nothing about the site.
  if (response.headers.get("cf-mitigated") === "challenge") return null;
  if (response.status < 400) return { up: true, milliseconds };
  return { up: false, reason: isUnreachable(response.status) ? NO_ANSWER : `Answered with an error (${response.status})` };
}

async function checkMinecraft(address: string, network: Network): Promise<Result> {
  try {
    const { milliseconds, players, max_players } = await pingMinecraft(address, network, TIMEOUT);
    return { up: true, milliseconds, players, max_players };
  } catch (error) {
    return { up: false, reason: error instanceof PingError ? error.message : NO_ANSWER };
  }
}

const attempt = (component: Component, network: Network) =>
  component.kind === "minecraft" ? checkMinecraft(component.address, network) : checkSite(component.url, network);

export async function check(component: Component, network: Network, retryAfter = RETRY_AFTER): Promise<Result> {
  const first = await attempt(component, network);
  if (!first || first.up) return first;
  await wait(retryAfter);
  return attempt(component, network);
}

/** Every component's result, in the order of `components`. */
export async function checkAll(components: readonly Component[], network: Network, retryAfter = RETRY_AFTER): Promise<Map<string, Result>> {
  const results = new Map<string, Result>(components.map(({ id }) => [id, null]));
  const waiting = [...components];
  const work = async () => {
    for (let next = waiting.shift(); next; next = waiting.shift()) {
      results.set(next.id, await check(next, network, retryAfter));
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, work));
  return results;
}
