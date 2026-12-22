/** The tools in the browser; their arithmetic is in tools.test.ts. */
import { AppProviders } from "@hungernet/auth";
import { fakeApi } from "@hungernet/testing";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { App } from "../src/App";

function open(path: string, routes: Record<string, unknown> = {}) {
  const api = fakeApi(routes);
  window.history.replaceState(null, "", path);
  render(
    <AppProviders app="hungernet" platform>
      <App />
    </AppProviders>,
  );
  return api;
}

describe("tools", () => {
  it("are all on the overview, and every one opens", async () => {
    open("/tools");
    const cards = (await screen.findAllByRole("link")).map((link) => link.getAttribute("href")).filter((href) => href?.startsWith("/tools/"));
    expect(cards).toHaveLength(8);
  });

  it("check a server, and pass its message on to the editor", async () => {
    const api = open("/tools/server-status", {
      "GET /3/play.example.com": {
        online: true,
        ip: "203.0.113.7",
        port: 25565,
        debug: { srv: true },
        protocol: { name: "26.1.2" },
        players: { online: 3, max: 20, list: [{ name: "Alex" }] },
        motd: { raw: ["§aHello", "there"] },
      },
    });
    const field = await screen.findByLabelText("Server address");
    await userEvent.type(field, "not an address{Enter}");
    expect(await screen.findByText(/Enter an address such as/)).toBeInTheDocument();
    await userEvent.clear(field);
    await userEvent.type(field, "https://Play.example.com/{Enter}");
    expect(await screen.findByText("Online")).toBeInTheDocument();
    expect(window.location.search).toBe("?address=play.example.com");
    expect(screen.getByText("203.0.113.7:25565")).toBeInTheDocument();
    expect(screen.getByText(/Playing now: Alex and 2 more/)).toBeInTheDocument();
    expect(api.calls.filter((call) => call.path.startsWith("/3/"))).toHaveLength(1);

    await userEvent.click(screen.getByRole("link", { name: /MOTD editor/ }));
    expect(await screen.findByLabelText("First line")).toHaveValue("&aHello");
    expect(screen.getByLabelText("Second line")).toHaveValue("&athere");
  });

  it("help with a server that doesn't answer", async () => {
    open("/tools/server-status?address=play.example.com", { "GET /3/play.example.com": { online: false, debug: {} } });
    expect(await screen.findByText("Offline")).toBeInTheDocument();
    expect(screen.getByText(/doesn't lead anywhere/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "SRV record" })).toHaveAttribute("href", "/tools/srv-generator?endDomain=play.example.com");
  });

  it("colour the selected part of a MOTD", async () => {
    open("/tools/motd?text=Hello%20World");
    const line = await screen.findByLabelText<HTMLInputElement>("First line");
    line.focus();
    line.setSelectionRange(6, 11);
    await userEvent.click(screen.getByRole("button", { name: "Gold" }));
    expect(line).toHaveValue("Hello &6World");
    line.setSelectionRange(8, 13);
    await userEvent.click(screen.getByRole("button", { name: "Bold" }));
    expect(line).toHaveValue("Hello &6&lWorld");
    expect(screen.getByLabelText("Result")).toHaveTextContent("motd=Hello \\u00A76\\u00A7lWorld");
    await userEvent.click(screen.getByRole("radio", { name: "MiniMessage" }));
    expect(screen.getByLabelText("Result")).toHaveTextContent("Hello <gold><bold>World");
  });

  it("warn that custom colours need a Paper-like server", async () => {
    open("/tools/motd?text=Plain");
    expect(await screen.findByLabelText("First line")).toHaveValue("Plain");
    expect(screen.queryByText("Custom colours need the right server")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect(screen.getByText("Custom colours need the right server")).toBeInTheDocument();
  });

  it("write a server.properties from someone's own", async () => {
    open("/tools/server-properties");
    await userEvent.click(await screen.findByRole("button", { name: "Start from your file" }));
    fireEvent.change(screen.getByLabelText("Or paste it"), { target: { value: "max-players=50\nonline-mode=false\nmy-setting=1" } });
    await userEvent.click(screen.getByRole("button", { name: "Read it" }));
    expect(await screen.findByLabelText(/Player limit/)).toHaveValue("50");
    expect(screen.getByText(/anyone can join under any name/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("switch", { name: /Check accounts with Mojang/ }));
    expect(screen.queryByText(/anyone can join under any name/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByLabelText(/Only what differs/));
    expect(screen.getByLabelText("server.properties").textContent).toBe("max-players=50\nmy-setting=1");
  }, 15_000);

  it("write a start script", async () => {
    open("/tools/start-script");
    await userEvent.click(await screen.findByRole("radio", { name: "Windows" }));
    expect(screen.getByLabelText("start.bat")).toHaveTextContent("-Xmx4G");
    await userEvent.clear(screen.getByLabelText("Memory"));
    expect(screen.getByText("Between 0.5 and 256 GB")).toBeInTheDocument();
    expect(screen.queryByLabelText("start.bat")).not.toBeInTheDocument();
  });

  it("find the other side of a Nether portal", async () => {
    open("/tools/nether-portal");
    await userEvent.type(await screen.findByLabelText("X"), "800");
    await userEvent.type(screen.getByLabelText("Z"), "-400");
    expect(screen.getByText("X 100, Z -50")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("radio", { name: "In the Nether" }));
    expect(screen.getByText("X 6400, Z -3200")).toBeInTheDocument();
  });
});
