import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { UIProvider } from "../src";

afterEach(() => vi.restoreAllMocks());

// A crawler's browser without it broke every page (reported on 2026-12-24).
it("works in a browser without toggleAttribute", () => {
  vi.spyOn(Element.prototype, "toggleAttribute").mockImplementation(() => {
    throw new TypeError("toggleAttribute is not a function");
  });
  render(
    <MemoryRouter>
      <UIProvider>
        <p>The page</p>
      </UIProvider>
    </MemoryRouter>,
  );
  expect(screen.getByText("The page")).toBeInTheDocument();
});
