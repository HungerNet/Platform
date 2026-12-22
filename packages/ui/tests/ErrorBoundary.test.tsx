import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ErrorBoundary } from "../src";

let broken: Error | null;
function Page() {
  if (broken) throw broken;
  return <p>The page</p>;
}

describe("ErrorBoundary", () => {
  beforeEach(() => {
    broken = new Error("boom");
    vi.spyOn(console, "error").mockImplementation(() => undefined); // React logs what it catches
  });
  afterEach(() => vi.restoreAllMocks());

  it("shows a message, reports the error once, and tries again when asked", async () => {
    const onError = vi.fn();
    render(
      <ErrorBoundary onError={onError}>
        <Page />
      </ErrorBoundary>,
    );
    expect(screen.getByText("Something broke on this page")).toBeInTheDocument();
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError.mock.calls[0][0]).toBe(broken);
    expect(onError.mock.calls[0][1]).toContain("Page");

    broken = null;
    await userEvent.click(screen.getByRole("button", { name: /try again/i }));
    expect(screen.getByText("The page")).toBeInTheDocument();
  });

  it("recovers when the visitor goes to another page", () => {
    const view = (path: string) => (
      <ErrorBoundary resetKey={path}>
        <Page />
      </ErrorBoundary>
    );
    const { rerender } = render(view("/a"));
    broken = null;
    rerender(view("/a"));
    expect(screen.queryByText("The page")).not.toBeInTheDocument();
    rerender(view("/b"));
    expect(screen.getByText("The page")).toBeInTheDocument();
  });

  it("asks for a reload when a deploy replaced the page's code", () => {
    broken = new TypeError("Failed to fetch dynamically imported module: https://x/assets/Page-1.js");
    render(
      <ErrorBoundary>
        <Page />
      </ErrorBoundary>,
    );
    expect(screen.getByText("This page has been updated")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /try again/i })).not.toBeInTheDocument();
  });
});
