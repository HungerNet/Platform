import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { expect, it } from "vitest";
import { EcosystemFooter, type EcosystemFooterProps } from "../src";

const links = (current: EcosystemFooterProps["current"]) => {
  const { unmount } = render(<EcosystemFooter current={current} />, { wrapper: MemoryRouter });
  const found = within(screen.getByRole("navigation", { name: "HungerNet ecosystem" })).getAllByRole("link");
  const result = found.map((link) => [link.textContent, link.getAttribute("href")]);
  unmount();
  return result;
};

it("links every site to the others and to the status page, but not to itself", () => {
  const names = (current: EcosystemFooterProps["current"]) => links(current).map(([name]) => name);
  expect(names("vigilclient")).toEqual(["Projects", "Hunger SMP", "OptiFine for Fabric", "iFamished", "Account", "Status"]);
  expect(names("status")).toEqual(["Projects", "Hunger SMP", "OptiFine for Fabric", "Vigil", "iFamished", "Account"]);
  expect(links("account").at(-1)).toEqual(["Status", "https://status.hungernet.dev/"]);
});
