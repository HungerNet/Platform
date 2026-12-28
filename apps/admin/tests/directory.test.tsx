import { AppProviders } from "@hungernet/auth";
import { fakeApi, refuse, signedInSession } from "@hungernet/testing";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";
import { App } from "../src/App";

const PATH = "/admin/directory-order";
const project = (id: string, title: string) => ({ id, slug: title.toLowerCase(), title, description: "", tags: [], bullets: [], links: {}, icon_url: null });
const [vigil, oxide, lectern] = [project("1", "Vigil"), project("2", "Oxide"), project("3", "Lectern")];

function open(routes: Record<string, unknown> = {}) {
  const api = fakeApi({
    "GET /auth/session": signedInSession({ permissions: ["admin.access", "admin.projects.manage"] }),
    "GET /users/me/legal": { terms_version: "1", privacy_version: "1", accepted_terms_version: "1", needs_terms: false, needs_privacy: false },
    "GET /notifications/unread": { unread: 0 },
    [`GET ${PATH}`]: [vigil, oxide, lectern],
    ...routes,
  });
  window.history.replaceState(null, "", "/projects?tab=directory");
  render(
    <AppProviders app="admin" platform>
      <App />
    </AppProviders>,
  );
  return api;
}
const order = () => screen.getAllByRole("button", { name: /^Reorder / }).map((handle) => handle.getAttribute("aria-label")!.slice(8));

it("arranges the directory", async () => {
  const api = open({ [`PUT ${PATH}`]: refuse(503, "unavailable", "Down") });
  await userEvent.click(await screen.findByRole("button", { name: "Move Lectern to the top" }));
  await userEvent.click(screen.getByRole("button", { name: "Move Vigil down" }));
  expect(order()).toEqual(["Lectern", "Oxide", "Vigil"]);
  // Nothing is lost when it can't be saved.
  await userEvent.click(screen.getByRole("button", { name: "Save order" }));
  expect(await screen.findByText("Couldn't save the order")).toBeInTheDocument();
  expect(order()).toEqual(["Lectern", "Oxide", "Vigil"]);
  api.on({ [`PUT ${PATH}`]: [lectern, oxide, vigil] });
  await userEvent.click(screen.getByRole("button", { name: "Save order" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Save order" })).toBeDisabled());
  expect(api.sent(`PUT ${PATH}`).at(-1)).toEqual({ project_ids: ["3", "2", "1"] });
  expect(order()).toEqual(["Lectern", "Oxide", "Vigil"]);
});

it("goes back to the last updated first", async () => {
  const api = open({ [`PUT ${PATH}`]: [oxide, vigil, lectern] });
  await userEvent.click(await screen.findByRole("button", { name: "Sort by last update" }));
  await userEvent.click((await screen.findAllByRole("button", { name: "Sort by last update" })).at(-1)!);
  await waitFor(() => expect(order()).toEqual(["Oxide", "Vigil", "Lectern"]));
  expect(api.sent(`PUT ${PATH}`)).toEqual([{ project_ids: [] }]);
});
