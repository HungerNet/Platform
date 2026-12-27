import { AppProviders } from "@hungernet/auth";
import { fakeApi, refuse } from "@hungernet/testing";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { App } from "../src/App";
import { GUIDES } from "../src/pages/api/guides";
import { PAGES } from "../src/sitePages";

const catalogue = {
  open: true, api_url: "https://api.hungersmp.com", intro: "Be **kind**.",
  scopes: [{ node: "events.read", group: "Events", label: "Game events", description: "Joins and leaves", level: "review", preselected: false, warning: null }],
  tiers: [{ id: "t", name: "Standard", description: null, level: "auto", burst: 10, rps: 5 }], lifetimes: [{ days: 0, level: "reason" }],
  max_tokens: 3, min_account_days: 7, min_reason_length: 20, require_verified_email: true, require_linked_player: false, collect_days: 14,
};

function open(path: string, answer: unknown = catalogue) {
  fakeApi({ "GET /hungerapi": answer });
  window.history.replaceState(null, "", path);
  render(
    <AppProviders app="hungersmp">
      <App />
    </AppProviders>,
  );
}

describe("HungerAPI", () => {
  it("shows what people can have now", async () => {
    open("/api");
    const table = await screen.findByRole("table", { name: "Scopes" });
    expect(within(table).getByText("streamEvents()")).toBeInTheDocument();
    expect(within(table).getByText("Reviewed")).toBeInTheDocument();
    expect(screen.getByText("kind").tagName).toBe("STRONG");
    expect(screen.getByText(/has to be 7 days old/)).toBeInTheDocument();
  });

  it("still helps while the API can't be reached", async () => {
    open("/api", refuse(503, "unavailable", "Down"));
    expect(await screen.findByText(/can't be shown right now/)).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Python" })).toHaveTextContent("BridgeClient");
  });

  it.each(GUIDES.map((guide) => [guide.path, guide] as const))("%s is a whole page", (path, guide) => {
    open(path);
    expect(screen.getByRole("heading", { level: 1, name: guide.title })).toBeInTheDocument();
    expect(screen.getAllByRole("region").length).toBeGreaterThan(0);
    // Links between guides lead somewhere.
    for (const [, to] of guide.text.matchAll(/\]\((\/[^)]*)\)/g)) expect(Object.keys(PAGES)).toContain(to);
  });
});
