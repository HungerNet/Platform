import { fakeApi, reply, signedInSession } from "@hungernet/testing";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { AppProviders, NotificationBell } from "../src";

const item = (id: string, more: Record<string, unknown> = {}) => ({
  id,
  kind: "release",
  title: `Project ${id}`,
  body: null,
  url: `https://hungernet.dev/project/${id}`,
  image_url: null,
  created_at: new Date().toISOString(),
  read_at: null,
  ...more,
});

const show = () =>
  render(
    <AppProviders app="account">
      <NotificationBell />
    </AppProviders>,
  );

describe("the bell", () => {
  it("counts what's new, shows it, and marks what was shown as read", async () => {
    const api = fakeApi({
      "GET /auth/session": signedInSession(),
      "GET /notifications/unread": { unread: 12 },
      "GET /notifications": { items: [item("one"), item("two", { read_at: "2026-01-01T00:00:00Z" })], unread: 12, more: true },
      "POST /notifications/read": { unread: 11 },
    });
    show();
    const bell = await screen.findByRole("button", { name: "Notifications, 12 new" });
    expect(bell).toHaveTextContent("9+");
    await userEvent.click(bell);
    const panel = await screen.findByRole("dialog", { name: "Notifications" });
    const link = await within(panel).findByRole("link", { name: /New: Project one/ });
    expect(link).toHaveAttribute("href", "https://hungernet.dev/project/one");
    expect(within(panel).getByRole("link", { name: "See all notifications" })).toBeInTheDocument();
    await waitFor(() => expect(api.sent("POST /notifications/read")).toEqual([{ ids: ["one"] }]));
    // Still marked as new in the open list, though the count went down.
    expect(within(panel).getByRole("link", { name: /New: Project one/ })).toBeInTheDocument();
    await waitFor(() => expect(bell).toHaveAccessibleName("Notifications, 11 new"));
  });

  it("doesn't nudge someone who set Do Not Disturb", async () => {
    fakeApi({
      "GET /auth/session": { ...signedInSession(), user: { ...signedInSession().user, presence: "dnd" } },
      "GET /notifications/unread": { unread: 3 },
    });
    show();
    const bell = await screen.findByRole("button", { name: "Notifications, 3 new" });
    expect(bell).toHaveTextContent("");
  });

  it("is quiet for visitors and when the API is down", async () => {
    const api = fakeApi();
    const { unmount } = show();
    await waitFor(() => expect(api.calls.some((call) => call.path === "/auth/session")).toBe(true));
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    unmount();
    fakeApi({ "GET /auth/session": signedInSession(), "GET /notifications/unread": reply(404), "GET /notifications": reply(404) });
    show();
    await userEvent.click(await screen.findByRole("button", { name: "Notifications" }));
    expect(await screen.findByText("Couldn't load these")).toBeInTheDocument();
  });
});
