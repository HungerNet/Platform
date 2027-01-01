import { AppProviders } from "@hungernet/auth";
import { fakeApi, refuse } from "@hungernet/testing";
import type { FeastAndFamine } from "@hungernet/types";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { App } from "../src/App";
import { abilityText, between, dropsIn, duration, itemNotes, percent, weaponRules } from "../src/feastAndFamine";
import defaults from "../src/feastAndFamineDefaults.json";

/** What the mod sends with the settings it ships with, in Famine II. */
const faf = {
  ...defaults,
  linked: true,
  live: true,
  reported_at: "2026-12-20T10:00:00Z",
  world: { state: "famine_2", tier: null, age_seconds: 4980, change_coming: false, surge: false, champions: [] },
} as unknown as FeastAndFamine;
const UNLINKED: FeastAndFamine = { installed: false, live: false, reported_at: null, mod_version: null, states: [], timings: null, drops: null, creatures: null, world: null };

function open(answer: unknown, path = "/feast-and-famine") {
  const api = fakeApi({ "GET /minecraft/servers/hungersmp": refuse(404, "not_found", "Server not found"), "GET /minecraft/servers/hungersmp/feast-and-famine": answer });
  window.history.replaceState(null, "", path);
  render(
    <AppProviders app="hungersmp">
      <App />
    </AppProviders>,
  );
  return api;
}

const row = (table: HTMLElement, name: string) => within(within(table).getByRole("rowheader", { name }).closest("tr")!);

describe("the Feast & Famine page", () => {
  it("shows the world right now and the server's timings", async () => {
    open(faf);
    expect(await screen.findByText("For 1 h 23 min")).toBeInTheDocument();
    const timings = screen.getByRole("region", { name: "How long states last" });
    expect(row(timings, "Balance").getByText("3 h")).toBeInTheDocument();
    expect(row(timings, "Famine II").getByText("8–15 min")).toBeInTheDocument();
    expect(screen.getByText("Restless after 1 h 4 min, Crossroads after 2 h 33 min")).toBeInTheDocument();
    expect(screen.getByText(/settings the server is using right now/)).toBeInTheDocument();
  });

  it("says when the server is paused, and doesn't invent an age", async () => {
    open({ ...faf, world: { ...faf.world, age_seconds: 0, paused: true } });
    expect(await screen.findByText("Paused until someone joins")).toBeInTheDocument();
    expect(screen.getByText("For less than a minute")).toBeInTheDocument();
  });

  it("has a dev page with the mod's defaults, whatever the server uses", async () => {
    const api = open({ ...faf, timings: null, drops: null, creatures: null }, "/feast-and-famine/dev");
    expect(await screen.findByRole("heading", { level: 1, name: "Feast & Famine (Dev)" })).toBeInTheDocument();
    expect(row(screen.getByRole("region", { name: "How long states last" }), "Balance").getByText("3 h")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "The Mirage" })).toBeInTheDocument();
    expect(screen.getByText(/the mod's default settings/)).toBeInTheDocument();
    expect(screen.queryByText("The world right now")).not.toBeInTheDocument();
    expect(api.calls.filter((call) => call.path.includes("feast-and-famine"))).toEqual([]);
  });

  it("shows what can drop, starting with the state it is in", async () => {
    open(faf);
    const pool = await screen.findByRole("list", { name: "Bonus drops in Famine II" });
    expect(within(pool).getByText(/Diamond$/)).toBeInTheDocument();
    expect(within(pool).queryByText("Totem of undying")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("radio", { name: "Blight" }));
    expect(within(screen.getByRole("list", { name: "Bonus drops in Blight" })).getByText("Totem of undying")).toBeInTheDocument();
    expect(screen.getByText("Voidrender")).toBeInTheDocument();
    expect(screen.getByText("Shatter the Mirage")).toBeInTheDocument();
  });

  it("shows how strong Blighted Creatures and Scourges are, and what they can do", async () => {
    open(faf);
    const blighted = await screen.findByRole("region", { name: "How strong Blighted Creatures are" });
    expect(row(blighted, "Witch").getByText("×1.5")).toBeInTheDocument();
    expect(row(blighted, "Witch").getByText("Swift, Bulwark")).toBeInTheDocument();
    const mirage = within(screen.getByRole("heading", { name: "The Mirage" }).closest("li")!);
    expect(mirage.getByText("400")).toBeInTheDocument();
    expect(screen.getByText(/draw out the next by defeating 12 Blighted Creatures, and 6 more/)).toBeInTheDocument();
    expect(screen.getAllByText("In some Blights")).toHaveLength(6);
    expect(screen.getByText("Grave Bread")).toBeInTheDocument();
    expect(mirage.getByText("Illusioner · 28.6% of Scourges")).toBeInTheDocument();
    expect(mirage.getByRole("heading", { name: "Below 66% health" })).toBeInTheDocument();
    expect(mirage.getByText("Shatterglass")).toBeInTheDocument();
    expect(mirage.getByText("Combine two in an anvil for one more level of Multishot, up to Multishot X.")).toBeInTheDocument();
    expect(mirage.getByText("Takes no other enchantments.")).toBeInTheDocument();
  });

  it("shows both of the Drowned King's weapons, and how likely each is", async () => {
    open(faf);
    const king = within((await screen.findByRole("heading", { name: "The Drowned King" })).closest("li")!);
    expect(king.getByRole("heading", { name: "Drops one of these 50% of the time" })).toBeInTheDocument();
    expect(king.getByText("Tidebreaker")).toBeInTheDocument();
    expect(king.getByText("Stormcaller")).toBeInTheDocument();
    expect(king.getAllByText("50% of its weapons")).toHaveLength(2);
    expect(king.getByText(/lightning strikes wherever it lands/)).toBeInTheDocument();
    expect(king.getByText(/^With Channeling III, real lightning/)).toBeInTheDocument();
  });

  it("shows Scourges with only what is shared about them", async () => {
    open({ ...faf, drops: null });
    expect(await screen.findByRole("heading", { name: "The Hollow" })).toBeInTheDocument();
    expect(screen.queryByText("Voidrender")).not.toBeInTheDocument();
  });

  it("still works with an API that doesn't send weapons yet", async () => {
    const champions = faf.drops!.champions.map((champion) => ({ ...champion, weapons: undefined }));
    open({ ...faf, drops: { ...faf.drops, champions } });
    expect(await screen.findByRole("heading", { name: "The Hollow" })).toBeInTheDocument();
    expect(screen.queryByText("Voidrender")).not.toBeInTheDocument();
  });

  it("follows what the owner shares and calls states", async () => {
    open({ ...faf, drops: null, states: [{ id: "blight", name: "The Rot" }] });
    expect(await screen.findByRole("heading", { name: "The Rot" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Timings" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Drops" })).not.toBeInTheDocument();
  });

  it("says how old the settings are when the server stopped reporting", async () => {
    open({ ...faf, live: false, world: null });
    expect(await screen.findByText(/The server last reported/)).toBeInTheDocument();
    expect(screen.queryByText("The world right now")).not.toBeInTheDocument();
  });

  it("explains the mod without a linked server", async () => {
    open(UNLINKED);
    expect(await screen.findByText(/isn't sharing its numbers/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Famine III" })).toBeInTheDocument();
  });

  it("is on the home page, with the world right now", async () => {
    open({ ...faf, world: { ...faf.world, change_coming: true } }, "/");
    expect(await screen.findByText("Something is about to change")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "See timings and drops" })).toHaveAttribute("href", "/feast-and-famine");
  });
});

describe("numbers in words", () => {
  it("durations", () => {
    expect([45, 90, 300, 3601, 5403.1, 86_400 + 60].map(duration)).toEqual(["45 s", "1 min 30 s", "5 min", "1 h", "1 h 30 min", "1 d"]);
    expect(between({ min: 900, typical: 1200, max: 1500 })).toBe("15–25 min");
    expect(between({ min: 45, typical: 60, max: 90 })).toBe("45 s – 1 min 30 s");
    expect(between({ min: 60, typical: 60, max: 60 })).toBe("1 min");
  });

  it("chances", () => {
    expect([0, 0.00001, 0.004, 0.015, 0.75, 1].map(percent)).toEqual(["0%", "<0.01%", "0.4%", "1.5%", "75%", "100%"]);
    for (const state of ["famine_1", "blight"] as const) {
      expect(dropsIn(faf.drops!.pool, state).reduce((sum, entry) => sum + entry.share, 0)).toBeCloseTo(1);
    }
    expect(dropsIn(faf.drops!.pool, "plenty")).toEqual([]);
  });

  it("abilities, all that the mod has", () => {
    for (const champion of faf.creatures!.champions) {
      for (const ability of [...champion.abilities, ...champion.phases.flatMap((phase) => phase.abilities)]) {
        expect(abilityText(ability)).not.toMatch(/^$|NaN|undefined|\b0 (s|blocks)/);
      }
    }
    expect(abilityText({ type: "curse", settings: { effect: "minecraft:blindness", level: 1, duration: 3, cooldown: 18, warning: 1.5, range: 14 } })).toBe(
      "Everyone within 14 blocks gets Blindness for 3 s. You can walk out of it in time. Rests 18 s, 1.5 s of warning.",
    );
    expect(abilityText({ type: "from_the_future", settings: {} })).toBe("");
  });

  it("items", () => {
    const hollow = faf.drops!.champions.find((champion) => champion.id === "hollow")!;
    expect(itemNotes(hollow.weapons[0]!)).toBe("Netherite sword, Sharpness VII, Sweeping edge III");
    expect(weaponRules(hollow.weapons[0]!)).toEqual(["Takes no other enchantments."]);
    expect(itemNotes({ ...hollow.weapons[0]!, reach: 1 })).toContain("+1 reach");
  });
});
