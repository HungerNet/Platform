import { fakeApi, refuse, signedInSession } from "@hungernet/testing";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { AppProviders, useApiQuery, useAuth, useRefresh } from "../src";

function Teams() {
  const { user, signOut } = useAuth();
  const refresh = useRefresh();
  const teams = useApiQuery<string[]>(user ? "/teams/mine" : null);
  return (
    <>
      <p>{teams.error ? `error: ${(teams.error as Error).message}` : (teams.data?.join(", ") ?? "loading")}</p>
      <button onClick={() => void teams.reload()}>Reload</button>
      <button onClick={() => void refresh("/teams")}>Refresh teams</button>
      <button onClick={() => teams.setData(["Changed here"])}>Change</button>
      <button onClick={() => void signOut()}>Sign out</button>
    </>
  );
}
const show = () =>
  render(
    <AppProviders app="account">
      <Teams />
    </AppProviders>,
  );

describe("useApiQuery", () => {
  it("shares one request, and refreshes by path", async () => {
    let round = 0;
    const api = fakeApi({ "GET /auth/session": signedInSession(), "GET /teams/mine": () => [`Round ${++round}`] });
    render(
      <AppProviders app="account">
        <Teams />
        <Teams />
      </AppProviders>,
    );
    expect(await screen.findAllByText("Round 1")).toHaveLength(2);
    expect(api.sent("GET /teams/mine")).toHaveLength(1);
    await userEvent.click(screen.getAllByRole("button", { name: "Refresh teams" })[0]);
    expect(await screen.findAllByText("Round 2")).toHaveLength(2);
  });

  it("puts a change in place without asking again, and forgets it on sign-out", async () => {
    const api = fakeApi({ "GET /auth/session": signedInSession(), "GET /teams/mine": ["Mine"], "POST /auth/logout": {} });
    show();
    await screen.findByText("Mine");
    await userEvent.click(screen.getByRole("button", { name: "Change" }));
    expect(screen.getByText("Changed here")).toBeInTheDocument();
    expect(api.sent("GET /teams/mine")).toHaveLength(1);
    await userEvent.click(screen.getByRole("button", { name: "Sign out" }));
    await waitFor(() => expect(screen.queryByText("Changed here")).not.toBeInTheDocument());
  });

  it("doesn't repeat a refused request, and recovers when tried again", async () => {
    const api = fakeApi({ "GET /auth/session": signedInSession(), "GET /teams/mine": refuse(403, "forbidden", "No access") });
    show();
    expect(await screen.findByText("error: No access")).toBeInTheDocument();
    expect(api.sent("GET /teams/mine")).toHaveLength(1);
    api.on({ "GET /teams/mine": ["Back again"] });
    await userEvent.click(screen.getByRole("button", { name: "Reload" }));
    expect(await screen.findByText("Back again")).toBeInTheDocument();
  });

  it("tries once more when the server fails", async () => {
    let attempts = 0;
    fakeApi({
      "GET /auth/session": signedInSession(),
      "GET /teams/mine": () => (++attempts === 1 ? refuse(503, "unavailable", "Restarting") : ["Up"]),
    });
    show();
    expect(await screen.findByText("Up", {}, { timeout: 3000 })).toBeInTheDocument();
    expect(attempts).toBe(2);
  });
});
