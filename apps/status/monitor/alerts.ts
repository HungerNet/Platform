/** Emails about outages. Who gets them is the Worker secret `ALERT_TO` (docs/status.md). */
import { COMPONENTS, type Outage, type StatusData } from "../src/data";
import { duration } from "../src/view";

export interface Mail {
  subject: string;
  text: string;
  html: string;
}

export type Send = (to: string, mail: Mail) => Promise<unknown>;

/** What the monitor remembers between rounds. Never part of `/status.json`. */
export interface AlertState {
  /** Addresses that were told that these emails are on. */
  welcomed: string[];
  /** What an email says is down, and since when. */
  reported: Record<string, string>;
  /** After a failed attempt: when to try again. */
  welcome_after: number;
  report_after: number;
}

export const NO_ALERTS: AlertState = { welcomed: [], reported: {}, welcome_after: 0, report_after: 0 };

// Rounds don't come to the second, so these are half a minute less than what the emails say.
/** 3 minutes: restarting the API or the Minecraft server isn't worth an email. */
const DOWN_FOR = 2.5 * 60_000;
/** 5 minutes, so that something that comes and goes is one outage, not ten emails. */
const UP_FOR = 4.5 * 60_000;
const TRY_AGAIN_AFTER = 5 * 60_000;
/** The next round of checks waits for the emails of this one. */
const SEND_TIMEOUT = 15_000;
const MOST_RECIPIENTS = 10;

const PAGE = "https://status.hungernet.dev";
const WHY = "You get these because your address is in the ALERT_TO secret of the status Worker on Cloudflare. Remove it there to stop them.";

/** The addresses in `ALERT_TO`, separated by commas, spaces or lines. */
export function recipientsIn(setting: string | undefined): string[] {
  const addresses = (setting ?? "").split(/[\s,;]+/).filter((address) => /^[^@<>]+@[^@<>]+\.[^@<>]+$/.test(address));
  return [...new Set(addresses.map((address) => address.toLowerCase()))].slice(0, MOST_RECIPIENTS);
}

// Words ---------------------------------------------------------------------------------------

const nameOf = (id: string) => COMPONENTS.find((component) => component.id === id)?.name ?? id;

const moment = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "UTC" });
const at = (time: string) => `${moment.format(new Date(time))} UTC`;

const escapeHtml = (text: string) => text.replace(/[&<>"]/g, (character) => `&#${character.charCodeAt(0)};`);

type Section = [title: string, lines: string[]];

function mail(subject: string, sections: Section[]): Mail {
  return {
    subject,
    text: [...sections.map(([title, lines]) => [title, ...lines.map((line) => `- ${line}`)].join("\n")), PAGE, WHY].join("\n\n") + "\n",
    html: [
      ...sections.map(([title, lines]) => `<p><strong>${escapeHtml(title)}</strong></p><ul>${lines.map((line) => `<li>${escapeHtml(line)}</li>`).join("")}</ul>`),
      `<p><a href="${PAGE}">${PAGE.slice("https://".length)}</a></p>`,
      `<p style="color:#666;font-size:13px">${escapeHtml(WHY)}</p>`,
    ].join("\n"),
  };
}

const welcome = () =>
  mail("Outage emails are on", [
    ["You'll get an email when one of these has been down for 3 minutes, and another when it has been working again for 5:", COMPONENTS.map(({ name }) => name)],
  ]);

/** "Minecraft server", "API and Vigil", "5 things". */
const things = (names: string[]) => (names.length > 3 ? `${names.length} things` : new Intl.ListFormat("en", { type: "conjunction" }).format(names));

/** The order they have on the page. */
const byPlace = (a: Outage, b: Outage) => COMPONENTS.findIndex(({ id }) => id === a.component) - COMPONENTS.findIndex(({ id }) => id === b.component);

function report(down: Outage[], back: Array<{ outage: Outage; since: string }>): Mail {
  const parts: Array<[title: string, names: string[], lines: string[]]> = [
    ["Down", down.map(({ component }) => nameOf(component)), down.map(({ component, reason, started_at }) => `${nameOf(component)}: ${reason}. Since ${at(started_at)}.`)],
    [
      "Working again",
      back.map(({ outage }) => nameOf(outage.component)),
      back.map(({ outage, since }) => {
        const until = outage.ended_at!;
        return `${nameOf(outage.component)}: was down for ${duration(Date.parse(until) - Date.parse(since))}, from ${at(since)} to ${at(until)}.`;
      }),
    ],
  ];
  const used = parts.filter(([, names]) => names.length > 0);
  return mail(
    used.map(([title, names]) => `${title}: ${things(names)}`).join(". "),
    used.map(([title, , lines]) => [title, lines]),
  );
}

// Sending -------------------------------------------------------------------------------------

/** Resolves to the addresses it was sent to. Failures are only logged. */
async function deliver(to: string[], message: Mail, send: Send): Promise<string[]> {
  const results = await Promise.allSettled(
    to.map((address) => {
      let timer: ReturnType<typeof setTimeout>;
      const late = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("Timed out")), SEND_TIMEOUT);
      });
      // `async`, so that a `send` that throws right away is a failure like any other.
      return Promise.race([(async () => send(address, message))(), late]).finally(() => clearTimeout(timer));
    }),
  );
  return to.filter((_, index) => {
    const result = results[index];
    if (result.status === "fulfilled") return true;
    const error = result.reason as { code?: unknown; message?: unknown } | undefined;
    // Which one in ALERT_TO, not the address itself.
    console.error("alert_email_failed", { recipient: index + 1, code: error?.code ?? null, message: String(error?.message ?? error) });
    return false;
  });
}

/** Compares a finished round with what was already reported, and writes to `to` about the difference. */
export async function sendAlerts(before: AlertState, to: string[], data: StatusData, send: Send, now: number): Promise<AlertState> {
  if (to.length === 0) return NO_ALERTS;
  const state: AlertState = { ...before, welcomed: before.welcomed.filter((address) => to.includes(address)), reported: { ...before.reported } };

  const unwelcomed = to.filter((address) => !state.welcomed.includes(address));
  if (unwelcomed.length > 0 && now >= state.welcome_after) {
    const reached = await deliver(unwelcomed, welcome(), send);
    state.welcomed.push(...reached);
    state.welcome_after = reached.length === unwelcomed.length ? 0 : now + TRY_AGAIN_AFTER;
  }

  const back: Array<{ outage: Outage; since: string }> = [];
  for (const [id, since] of Object.entries(state.reported)) {
    const outage = data.outages.find(({ component }) => component === id);
    // No longer checked, or so long ago that the record of it is gone.
    if (!outage) delete state.reported[id];
    else if (outage.ended_at !== null && now - Date.parse(outage.ended_at) >= UP_FOR) back.push({ outage, since });
  }
  const down = data.outages.filter(
    ({ component, started_at, ended_at, last_down_at }) =>
      ended_at === null &&
      !(component in state.reported) &&
      // The last check found it down; one that couldn't tell doesn't count.
      last_down_at === data.checked_at &&
      now - Date.parse(started_at) >= DOWN_FOR,
  );
  if (down.length + back.length === 0 || now < state.report_after) return state;
  down.sort(byPlace);
  back.sort((a, b) => byPlace(a.outage, b.outage));

  if ((await deliver(to, report(down, back), send)).length === 0) return { ...state, report_after: now + TRY_AGAIN_AFTER };
  for (const { component, started_at } of down) state.reported[component] = started_at;
  for (const { outage } of back) delete state.reported[outage.component];
  return { ...state, report_after: 0 };
}
