import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { Markdown, safeUrl } from "../src";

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

it("links to other sites only when the address says so", () => {
  for (const url of ["https://example.com", "mailto:a@b.c", "/projects", "#top", "../x", "page?a=b:c", "HTTP://EXAMPLE.COM/A"]) expect(safeUrl(url), url).toBe(url);
  const refused = ["javascript:alert(1)", "java\tscript:alert(1)", "\u0001javascript:alert(1)", "data:text/html,x", "//evil.example", "/\\evil.example", "\\\\evil.example", "/\t/evil.example", "https:\\\\", "ftp://x.y"];
  for (const url of refused) expect(safeUrl(url), JSON.stringify(url)).toBeNull();
});

it("survives quotes inside quotes without end", () => {
  const { container } = render(<Markdown text={`${">".repeat(20_000)} deep\n\n> > two`} />);
  expect(container.querySelectorAll("blockquote").length).toBe(10);
  expect(container.textContent).toBe("deeptwo");
});
