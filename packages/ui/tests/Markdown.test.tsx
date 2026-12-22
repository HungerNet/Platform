import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { Markdown } from "../src";

it("renders formatting but never HTML or script links people type", () => {
  const { container } = render(
    <Markdown text={'## Title\n\n**bold** <img src=x onerror="alert(1)"> [bad](javascript:alert(1)) [good](https://example.com)'} />,
  );
  expect(screen.getByRole("heading", { name: "Title" })).toBeInTheDocument();
  expect(container.querySelector("strong")).toHaveTextContent("bold");
  expect(container.querySelector("img[src='x']")).toBeNull();
  expect(container.innerHTML).not.toMatch(/href="javascript:/i);
  expect(screen.getByRole("link", { name: "good" })).toHaveAttribute("href", "https://example.com");
});
