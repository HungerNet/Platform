import { AppProviders } from "@hungernet/auth";
import { fakeApi, refuse, reply, signedInSession } from "@hungernet/testing";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";
import { App } from "../src/App";

const PATH = "/admin/project-categories";
const mod = { key: "mod", name: "Mod", icon: "blocks", heading: "Minecraft mods", description: "Mods.", project_count: 2 };
const tool = { key: "tool", name: "Tool", icon: "wrench", heading: null, description: null, project_count: 0 };
const bot = { key: "discord-bot", name: "Discord bot", icon: "bot", heading: null, description: null, project_count: 0 };

function open(routes: Record<string, unknown> = {}) {
  const api = fakeApi({
    "GET /auth/session": signedInSession({ permissions: ["admin.access", "admin.projects.manage"] }),
    "GET /users/me/legal": { terms_version: "1", privacy_version: "1", accepted_terms_version: "1", needs_terms: false, needs_privacy: false },
    "GET /notifications/unread": { unread: 0 },
    [`GET ${PATH}`]: [mod, tool],
    "GET /admin/project-taxonomy/tags": [],
    "GET /admin/project-taxonomy/creators": [],
    "GET /admin/project-taxonomy/statuses": [],
    "GET /admin/projects": [],
    "GET /admin/project-reports": [],
    ...routes,
  });
  window.history.replaceState(null, "", "/projects?tab=taxonomy");
  render(
    <AppProviders app="admin" platform>
      <App />
    </AppProviders>,
  );
  return api;
}

it("adds a category, whose address follows its name", async () => {
  const api = open({ [`POST ${PATH}`]: refuse(409, "conflict", "That name already exists") });
  await userEvent.click(await screen.findByRole("button", { name: "New category" }));
  const editor = within(await screen.findByRole("dialog", { name: "New category" }));
  const create = editor.getByRole("button", { name: "Create category" });
  expect(create).toBeDisabled();
  await userEvent.type(editor.getByLabelText("Name"), "Discord bot");
  expect(editor.getByLabelText("Address")).toHaveValue("discord-bot");
  await userEvent.click(editor.getByRole("button", { name: "bot" }));
  await userEvent.click(create);
  expect(await editor.findByText("That name already exists")).toBeInTheDocument();
  api.on({ [`POST ${PATH}`]: reply(201, bot), [`GET ${PATH}`]: [mod, tool, bot] });
  await userEvent.click(create);
  expect(await screen.findByRole("button", { name: "Edit Discord bot" })).toBeInTheDocument();
  expect(api.sent(`POST ${PATH}`).at(-1)).toEqual({ key: "discord-bot", name: "Discord bot", icon: "bot", heading: null, description: null });
});

it("changes, moves and deletes categories", async () => {
  const api = open({ [`PATCH ${PATH}/mod`]: { ...mod, name: "Mods" }, [`PUT ${PATH}`]: [tool, mod], [`DELETE ${PATH}/mod`]: reply(204) });
  await userEvent.click(await screen.findByRole("button", { name: "Edit Mod" }));
  const editor = within(await screen.findByRole("dialog", { name: "Edit Mod" }));
  expect(editor.getByLabelText("Address")).toBeDisabled();
  await userEvent.type(editor.getByLabelText("Name"), "s");
  await userEvent.click(editor.getByRole("button", { name: "Save category" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(api.sent(`PATCH ${PATH}/mod`)).toEqual([{ name: "Mods", icon: "blocks", heading: "Minecraft mods", description: "Mods." }]);

  await userEvent.click(screen.getByRole("button", { name: "Move Mod down" }));
  await waitFor(() => expect(api.sent(`PUT ${PATH}`)).toEqual([{ keys: ["tool", "mod"] }]));

  await waitFor(() => expect(screen.getByRole("button", { name: "Delete Mod" })).toBeEnabled());
  await userEvent.click(screen.getByRole("button", { name: "Delete Mod" }));
  const question = within(await screen.findByRole("dialog"));
  expect(question.getByText(/2 projects will have no category/)).toBeInTheDocument();
  await userEvent.click(question.getByRole("button", { name: "Delete" }));
  await waitFor(() => expect(api.sent(`DELETE ${PATH}/mod`)).toHaveLength(1));
});
