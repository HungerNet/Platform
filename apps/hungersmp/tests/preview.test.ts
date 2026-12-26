import { deflateSync, inflateSync } from "node:zlib";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HEAD_SIZE, headPng } from "../src/head";
import { metaFor, previewApiPath, previewRoute } from "../src/preview";
import { PAGES } from "../src/sitePages";
import worker from "../worker";

const ORIGIN = "https://hungersmp.com";
const SKIN = "ab".repeat(32);
const at = (path: string) => previewRoute(new URL(path, ORIGIN));
const board = { key: "mob-kills", label: "Mob kills", unit: "count" };
const entries = [
  { rank: 1, value: 1200, player: { name: "Alex", skin: SKIN } },
  { rank: 2, value: 300, player: { name: "Bea", skin: null } },
];
const player = {
  name: "Alex",
  skin: SKIN,
  stats: [
    { key: "deaths", label: "Deaths", unit: "count", value: 12, rank: 9 },
    { key: "mob-kills", label: "Mob kills", unit: "count", value: 1200, rank: 1 },
    { key: "playtime", label: "Time played", unit: "duration", value: 360_000, rank: 3 },
    { key: "distance", label: "Distance travelled", unit: "distance", value: 0, rank: null },
  ],
};

describe("which pages get a preview", () => {
  it("knows players and leaderboards", () => {
    expect(at("/player/.Gamer_1")).toEqual({ kind: "player", name: ".Gamer_1" });
    expect(at("/leaderboards?board=deaths&period=week&date=2026-12-14&page=2")).toEqual({ kind: "leaderboard", board: "deaths", period: "week", date: "2026-12-14" });
  });

  it("leaves the rest alone, and doesn't pass on nonsense", () => {
    for (const path of ["/", "/leaderboards", "/leaderboards?period=week", "/leaderboards?board=../x", "/rules", "/nope", "/player/a/b", "/player/%E0%A4%A", "/player/two%20words", "/player/%3Cb%3E", "/constructor"]) expect(at(path), path).toBeNull();
    expect(at("/leaderboards?board=playtime&period=year&date=1")).toEqual({ kind: "leaderboard", board: "playtime", period: null, date: null });
  });

  it("asks the API for the top three, or the player", () => {
    const path = (address: string) => previewApiPath(at(address)!);
    expect(path("/player/Alex")).toBe("/api/v1/minecraft/servers/hungersmp/players/Alex");
    expect(path("/leaderboards?board=playtime&period=month&date=2026-11-01")).toBe("/api/v1/minecraft/servers/hungersmp/leaderboards/playtime?limit=3&period=month&date=2026-11-01");
    expect(path("/leaderboards?board=playtime&date=2026-11-01")).toBe("/api/v1/minecraft/servers/hungersmp/leaderboards/playtime?limit=3");
  });
});

describe("what a preview says", () => {
  it("shows a player's time and what they're best at", () => {
    expect(metaFor(at("/player/alex")!, player, ORIGIN)).toEqual({
      title: "Alex · Hunger SMP",
      description: "Time played: 4 d 4 h (#3) · Mob kills: 1,200 (#1) · Deaths: 12 (#9)",
      url: `${ORIGIN}/player/Alex`,
      image: `${ORIGIN}/heads/${SKIN}.png`,
      type: "profile",
    });
    expect(metaFor(at("/player/alex")!, null, ORIGIN)).toBeNull();
    expect(metaFor(at("/player/a")!, { name: "A", skin: '"><script>', stats: [] }, ORIGIN)?.image).toBe(`${ORIGIN}/favicons/android-chrome-512x512.png`);
  });

  it("shows who leads, and when", () => {
    const week = { kind: "week", start: "2026-12-21", end: "2026-12-27", previous: "2026-12-20", next: null, counted_from: null };
    const now = metaFor(at("/leaderboards?board=mob-kills&period=week")!, { board, entries, period: week }, ORIGIN);
    expect(now).toMatchObject({
      title: "Mob kills this week · Hunger SMP",
      description: "1. Alex, 1,200 · 2. Bea, 300",
      url: `${ORIGIN}/leaderboards?board=mob-kills&period=week`,
      image: `${ORIGIN}/heads/${SKIN}.png`,
    });
    const past = metaFor(at("/leaderboards?board=mob-kills&period=week&date=2026-12-23")!, { board, entries, period: { ...week, next: "2026-12-28" } }, ORIGIN);
    expect(past?.title).toMatch(/^Mob kills in the week of Dec 21\s–\s27, 2026 · Hunger SMP$/);
    expect(past?.url).toBe(`${ORIGIN}/leaderboards?board=mob-kills&period=week&date=2026-12-21`);
    const month = { ...week, kind: "month", start: "2026-11-01", end: "2026-11-30", next: "2026-12-01" };
    expect(metaFor(at("/leaderboards?board=mob-kills")!, { board, entries: [], period: month }, ORIGIN)).toMatchObject({ title: "Mob kills in November 2026 · Hunger SMP" });
    expect(metaFor(at("/leaderboards?board=mob-kills")!, { board, entries, period: null }, ORIGIN)?.title).toBe("Mob kills · Hunger SMP");
    expect(metaFor(at("/leaderboards?board=mob-kills")!, null, ORIGIN)?.title).toBe("Leaderboards · Hunger SMP");
  });
});

/** A 64-wide PNG from a color per pixel; `type` 6 has transparency, 3 a palette. */
function png(height: number, color: (x: number, y: number) => number[], type: 6 | 3 = 6, filter = 0): Uint8Array<ArrayBuffer> {
  const palette: number[][] = [];
  const bytes = type === 6 ? 4 : 1;
  const rows: number[][] = [];
  for (let y = 0; y < height; y++) {
    const row: number[] = [];
    for (let x = 0; x < 64; x++) {
      const value = color(x, y);
      if (type === 6) row.push(...value);
      else {
        let index = palette.findIndex((known) => known.join() === value.join());
        if (index < 0) index = palette.push(value) - 1;
        row.push(index);
      }
    }
    rows.push(row);
  }
  const raw = rows.flatMap((row, y) => [
    filter,
    ...row.map((value, x) => {
      const left = row[x - bytes] ?? 0;
      const up = rows[y - 1]?.[x] ?? 0;
      const corner = x >= bytes ? (rows[y - 1]?.[x - bytes] ?? 0) : 0;
      const guess = left + up - corner;
      const near = [left, up, corner].sort((a, b) => Math.abs(guess - a) - Math.abs(guess - b))[0]!;
      return (value - ([0, left, up, (left + up) >> 1, near][filter] ?? 0)) & 255;
    }),
  ]);
  const chunk = (name: string, body: Buffer) => {
    const size = Buffer.alloc(4);
    size.writeUInt32BE(body.length);
    return Buffer.concat([size, Buffer.from(name), body, Buffer.alloc(4)]);
  };
  const header = Buffer.from([0, 0, 0, 64, 0, 0, 0, height, 8, type, 0, 0, 0]);
  return Uint8Array.from(
    Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk("IHDR", header),
      ...(type === 3 ? [chunk("PLTE", Buffer.from(palette.flatMap((entry) => entry.slice(0, 3)))), chunk("tRNS", Buffer.from(palette.map((entry) => entry[3]!)))] : []),
      chunk("IDAT", deflateSync(Buffer.from(raw))),
      chunk("IEND", Buffer.alloc(0)),
    ]),
  );
}

/** The color of one of the 8×8 pixels in the picture `headPng` makes. */
function pixel(picture: Uint8Array, x: number, y: number): number[] {
  const file = Buffer.from(picture);
  const find = (name: string) => {
    const start = file.indexOf(name) + 4;
    return file.subarray(start, start + file.readUInt32BE(start - 8));
  };
  const step = HEAD_SIZE / 8;
  const index = inflateSync(find("IDAT"))[(y * step + 1) * (HEAD_SIZE + 1) + 1 + x * step + 1]!;
  return [...find("PLTE").subarray(index * 3, index * 3 + 3)];
}

const inFace = (x: number, y: number) => x >= 8 && x < 16 && y >= 8 && y < 16;
const inHat = (x: number, y: number) => x >= 40 && x < 48 && y >= 8 && y < 16;
/** A red-green face whose top row is covered by a blue hat. */
const skin = (x: number, y: number) => (inFace(x, y) ? [x * 10, y * 10, 0, 255] : inHat(x, y) && y === 8 ? [0, 0, 200, 255] : [9, 9, 9, 0]);

describe("a player's head", () => {
  it.each([0, 1, 2, 3, 4])("is cut out of the skin, hat included (filter %i)", async (filter) => {
    const picture = (await headPng(png(64, skin, 6, filter)))!;
    expect(pixel(picture, 0, 0)).toEqual([0, 0, 200]);
    expect(pixel(picture, 0, 1)).toEqual([80, 90, 0]);
    expect(pixel(picture, 7, 7)).toEqual([150, 150, 0]);
  });

  it("works for skins with a palette", async () => {
    const picture = (await headPng(png(64, skin, 3)))!;
    expect(pixel(picture, 3, 0)).toEqual([0, 0, 200]);
    expect(pixel(picture, 3, 5)).toEqual([110, 130, 0]);
  });

  it("ignores the solid hat area of old skins, like the game", async () => {
    const old = (x: number, y: number) => (inFace(x, y) ? [200, 100, 50, 255] : [0, 0, 0, 255]);
    expect(pixel((await headPng(png(32, old)))!, 0, 0)).toEqual([200, 100, 50]);
  });

  it("refuses anything that isn't a skin", async () => {
    const good = png(64, skin);
    for (const bad of [new Uint8Array(), Uint8Array.from(Buffer.from("<html>")), png(16, skin), good.slice(0, 60), good.slice(0, good.length - 200)]) {
      expect(await headPng(bad)).toBeNull();
    }
  });
});

describe("the worker", () => {
  const INDEX = `<html><head>
    <meta name="description" content="Generic." />
    <title>Hunger SMP</title>
    <meta property="og:title" content="Hunger SMP" />
  </head><body><main>Not found</main></body></html>`;
  const env = {
    ASSETS: {
      fetch: async (request: Request) => {
        const { pathname } = new URL(request.url);
        return new Response(INDEX, { status: pathname === "/_app" || pathname in PAGES ? 200 : 404, headers: { "Content-Type": "text/html" } });
      },
    },
  };
  const context = { waitUntil: (promise: Promise<unknown>) => void promise };
  const get = (path: string) => worker.fetch(new Request(ORIGIN + path), env, context);
  afterEach(() => vi.unstubAllGlobals());

  it("fills in a player's page and keeps it out of search engines", async () => {
    vi.stubGlobal("fetch", async () => Response.json({ ...player, name: "A$&lex" }));
    const response = await get("/player/Alex");
    const html = await response.text();
    expect(html).toContain("<title>A$&amp;lex · Hunger SMP</title>");
    expect(html.match(/og:title/g)).toHaveLength(1);
    expect(html).toContain(`<meta property="og:image" content="${ORIGIN}/heads/${SKIN}.png" />`);
    expect(html).toContain('<meta property="og:site_name" content="Hunger SMP" />');
    expect(response.headers.get("X-Robots-Tag")).toBe("noindex");
  });

  it("titles a chosen leaderboard after itself, and leaves the page of all of them alone", async () => {
    vi.stubGlobal("fetch", async () => Response.json({ board, entries, period: null }));
    expect(await (await get("/leaderboards")).text()).toBe(INDEX); // the page as it was built
    const chosen = await get("/leaderboards?board=mob-kills");
    expect(await chosen.text()).toContain("<title>Mob kills · Hunger SMP</title>");
    expect(chosen.headers.get("X-Robots-Tag")).toBeNull();
  });

  it("tells an outage from a player who doesn't exist", async () => {
    vi.stubGlobal("fetch", async () => {
      throw new Error("down");
    });
    for (const path of ["/player/Alex", "/user/alex"]) expect((await get(path)).status, path).toBe(503);
    for (const path of ["/rules", "/leaderboards"]) expect((await get(path)).status, path).toBe(200);
    vi.stubGlobal("fetch", async () => new Response("{}", { status: 404 }));
    expect((await get("/player/Nobody")).status).toBe(404);
  });

  it("sends old and HungerNet addresses on to the player's page", async () => {
    const api = vi.fn<(url: URL) => Promise<Response>>(async () => Response.json({ name: "SamPlays" }));
    vi.stubGlobal("fetch", api);
    const at = async (path: string, method = "GET") => {
      const response = await worker.fetch(new Request(ORIGIN + path, { method }), env, context);
      return [response.status, response.headers.get("Location")];
    };
    expect(await at("/players/.Gamer_1/")).toEqual([301, `${ORIGIN}/player/.Gamer_1`]);
    expect(await at("/players/Alex", "HEAD")).toEqual([301, `${ORIGIN}/player/Alex`]);
    expect(api).not.toHaveBeenCalled();
    expect(await at("/user/sam?x=1")).toEqual([302, `${ORIGIN}/player/SamPlays?x=1`]);
    expect(String(api.mock.calls[0]![0])).toBe("https://api.hungernet.dev/api/v1/minecraft/servers/hungersmp/users/sam");

    api.mockImplementation(async () => new Response("{}", { status: 404 }));
    for (const path of ["/user/nobody", "/user/a/b", "/players/a/b"]) expect((await at(path))[0], path).toBe(404);
    expect((await at("/players"))[0]).toBe(200);
  });

  it("draws heads once, from Mojang's textures only", async () => {
    const kept = new Map<string, Response>();
    vi.stubGlobal("caches", {
      default: { match: async (key: Request) => kept.get(key.url)?.clone(), put: async (key: Request, value: Response) => void kept.set(key.url, value) },
    });
    const fetched = vi.fn<(url: string) => Promise<Response>>(async () => new Response(png(64, skin)));
    vi.stubGlobal("fetch", fetched);
    for (let time = 0; time < 2; time++) {
      const response = await get(`/heads/${SKIN}.png`);
      expect(response.headers.get("Content-Type")).toBe("image/png");
      expect(pixel(new Uint8Array(await response.arrayBuffer()), 0, 1)).toEqual([80, 90, 0]);
    }
    expect(fetched.mock.calls.map(([url]) => url)).toEqual([`https://textures.minecraft.net/texture/${SKIN}`]);

    fetched.mockImplementation(async () => new Response("no", { status: 404 }));
    expect((await get(`/heads/${"cd".repeat(32)}.png`)).status).toBe(404);
  });
});
