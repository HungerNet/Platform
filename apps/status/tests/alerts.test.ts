import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NO_ALERTS, recipientsIn, sendAlerts, type AlertState, type Mail } from "../monitor/alerts";
import type { Result } from "../monitor/checks";
import { EMPTY, record } from "../monitor/history";
import { COMPONENTS, type StatusData } from "../src/data";

const MINUTE = 60_000;
const START = Date.UTC(2026, 11, 22, 14, 3);
const ME = "me@example.com";
const up: Result = { up: true, milliseconds: 100 };
const down: Result = { up: false, reason: "Didn't answer" };

/** The monitor, a minute at a time. */
class Monitor {
  data: StatusData = EMPTY;
  state: AlertState = NO_ALERTS;
  now = START - MINUTE;
  to = [ME];
  sent: Array<Mail & { to: string; minute: number }> = [];
  /** Addresses that can't be written to. */
  refused = new Set<string>();

  async round(results: Record<string, Result>) {
    this.now += MINUTE;
    this.data = record(this.data, new Map(Object.entries(results)), this.now);
    const send = async (to: string, mail: Mail) => {
      if (this.refused.has(to)) throw Object.assign(new Error("Not verified"), { code: "E_RECIPIENT_NOT_ALLOWED" });
      this.sent.push({ to, minute: (this.now - START) / MINUTE, ...mail });
    };
    this.state = await sendAlerts(this.state, this.to, this.data, send, this.now);
  }

  /** `results` for the Minecraft server, one a minute. */
  async minutes(...results: Result[]) {
    for (const result of results) await this.round({ minecraft: result, api: up });
  }

  get subjects() {
    return this.sent.map(({ minute, subject }) => `${minute} ${subject}`);
  }
}

const times = (count: number, result: Result) => Array.from({ length: count }, () => result);

let monitor: Monitor;
let logged: ReturnType<typeof vi.spyOn>;

beforeEach(async () => {
  logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
  monitor = new Monitor();
  monitor.state = { ...NO_ALERTS, welcomed: [ME] };
});

afterEach(() => {
  logged.mockRestore();
  vi.useRealTimers();
});

describe("ALERT_TO", () => {
  it("holds one address or several", () => {
    expect(recipientsIn("me@example.com")).toEqual(["me@example.com"]);
    expect(recipientsIn(" Me@Example.com, you@example.com;\nme@example.com ")).toEqual(["me@example.com", "you@example.com"]);
  });

  it("is nobody when it's missing or not an address", () => {
    for (const setting of [undefined, "", " , ", "me", "me@localhost", "<me@example.com>"]) expect(recipientsIn(setting)).toEqual([]);
  });
});

describe("outage emails", () => {
  it("say what's down after 3 minutes, and that it's back after 5", async () => {
    await monitor.minutes(...times(12, down), ...times(12, up));
    expect(monitor.subjects).toEqual(["3 Down: Minecraft server", "17 Working again: Minecraft server"]);
    const [first, second] = monitor.sent;
    expect(first.text).toContain("Down\n- Minecraft server: Didn't answer. Since Dec 22, 14:03 UTC.\n\nhttps://status.hungernet.dev\n");
    expect(second.text).toContain("Working again\n- Minecraft server: was down for 12 minutes, from Dec 22, 14:03 UTC to Dec 22, 14:15 UTC.\n");
    expect(first.html).toContain("<li>Minecraft server: Didn't answer. Since Dec 22, 14:03 UTC.</li>");
    expect(monitor.state).toEqual({ ...NO_ALERTS, welcomed: [ME] });
  });

  it("don't come for a restart", async () => {
    await monitor.minutes(down, down, down, ...times(10, up));
    expect(monitor.sent).toEqual([]);
  });

  it("treat something that comes and goes as one outage", async () => {
    await monitor.minutes(...times(4, down), up, up, down, up, up, up, down, ...times(10, up));
    expect(monitor.subjects).toEqual(["3 Down: Minecraft server", "16 Working again: Minecraft server"]);
    expect(monitor.sent[1].text).toContain("was down for 11 minutes");
  });

  it("put everything that happens together in one", async () => {
    const all = (result: Result) => Object.fromEntries(COMPONENTS.map(({ id }) => [id, result]));
    for (let minute = 0; minute < 5; minute++) await monitor.round(all(down));
    expect(monitor.subjects).toEqual([`3 Down: ${COMPONENTS.length} things`]);
    for (const { name } of COMPONENTS) expect(monitor.sent[0].text).toContain(`- ${name}: Didn't answer.`);
  });

  it("can say both", async () => {
    for (let minute = 0; minute < 4; minute++) await monitor.round({ api: down, vigilclient: down, hungersmp: up });
    for (let minute = 0; minute < 6; minute++) await monitor.round({ api: up, vigilclient: up, hungersmp: minute < 2 ? up : down });
    expect(monitor.subjects).toEqual(["3 Down: API and Vigil", "9 Down: Hunger SMP website. Working again: API and Vigil"]);
  });

  it("don't count checks that couldn't tell", async () => {
    await monitor.minutes(down, ...times(10, null));
    expect(monitor.sent).toEqual([]);
    await monitor.minutes(down);
    expect(monitor.subjects).toEqual(["11 Down: Minecraft server"]);
    await monitor.minutes(...times(10, null));
    expect(monitor.sent).toHaveLength(1);
  });

  it("escape what they quote", async () => {
    await monitor.minutes(...times(4, { up: false, reason: '<b>"&' }));
    expect(monitor.sent[0].html).toContain("Minecraft server: &#60;b&#62;&#34;&#38;. Since");
    expect(monitor.sent[0].text).toContain('Minecraft server: <b>"&. Since');
  });

  it("forget something that's no longer checked", async () => {
    await monitor.minutes(...times(4, down));
    await monitor.round({ api: up });
    expect(monitor.sent).toHaveLength(1);
    expect(monitor.state.reported).toEqual({});
  });
});

describe("a failed email", () => {
  it("is tried again after 5 minutes, and logged without the address", async () => {
    monitor.refused.add(ME);
    await monitor.minutes(...times(6, down));
    expect(logged).toHaveBeenCalledTimes(1);
    expect(logged).toHaveBeenCalledWith("alert_email_failed", { recipient: 1, code: "E_RECIPIENT_NOT_ALLOWED", message: "Not verified" });
    monitor.refused.clear();
    await monitor.minutes(...times(6, down));
    expect(monitor.subjects).toEqual(["8 Down: Minecraft server"]);
  });

  it("isn't sent once the outage is over", async () => {
    monitor.refused.add(ME);
    await monitor.minutes(...times(5, down), up);
    monitor.refused.clear();
    await monitor.minutes(...times(20, up));
    expect(monitor.sent).toEqual([]);
  });

  it("doesn't keep the others from getting theirs", async () => {
    monitor.to = ["wrong@example.com", ME];
    monitor.state = { ...NO_ALERTS, welcomed: monitor.to };
    monitor.refused.add("wrong@example.com");
    await monitor.minutes(...times(10, down));
    expect(monitor.sent.map(({ to, minute }) => [to, minute])).toEqual([[ME, 3]]);
  });

  it("doesn't hold up the checks", async () => {
    vi.useFakeTimers({ now: START });
    const data = [0, 1, 2, 3].reduce((before, minute) => record(before, new Map([["minecraft", down]]), START + minute * MINUTE), EMPTY);
    const waiting = sendAlerts(monitor.state, [ME], data, () => new Promise(() => undefined), START + 3 * MINUTE);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(await waiting).toEqual({ ...monitor.state, report_after: START + 8 * MINUTE });
  });
});

describe("a new address", () => {
  beforeEach(() => {
    monitor.state = NO_ALERTS;
  });

  it("is told once that the emails are on", async () => {
    await monitor.minutes(up, up);
    expect(monitor.subjects).toEqual(["0 Outage emails are on"]);
    for (const { name } of COMPONENTS) expect(monitor.sent[0].text).toContain(`- ${name}\n`);
    monitor.to = [ME, "you@example.com"];
    await monitor.minutes(up, up);
    expect(monitor.sent.slice(1).map(({ to, minute }) => [to, minute])).toEqual([["you@example.com", 2]]);
  });

  it("is told again after it was removed", async () => {
    await monitor.minutes(up);
    monitor.to = [];
    await monitor.minutes(up);
    expect(monitor.state).toEqual(NO_ALERTS);
    monitor.to = [ME];
    await monitor.minutes(up);
    expect(monitor.subjects).toEqual(["0 Outage emails are on", "2 Outage emails are on"]);
  });

  it("is tried every 5 minutes until it works, and doesn't delay outages", async () => {
    monitor.refused.add(ME);
    monitor.to = [ME, "you@example.com"];
    await monitor.minutes(...times(5, down));
    expect(monitor.sent.map(({ to, minute, subject }) => [to, minute, subject])).toEqual([
      ["you@example.com", 0, "Outage emails are on"],
      ["you@example.com", 3, "Down: Minecraft server"],
    ]);
    monitor.refused.clear();
    await monitor.minutes(down);
    expect(monitor.sent.at(-1)).toMatchObject({ to: ME, minute: 5, subject: "Outage emails are on" });
  });

  it("hears about something that was already down", async () => {
    monitor.to = [];
    await monitor.minutes(...times(10, down));
    monitor.to = [ME];
    await monitor.minutes(down);
    expect(monitor.subjects).toEqual(["10 Outage emails are on", "10 Down: Minecraft server"]);
  });
});
