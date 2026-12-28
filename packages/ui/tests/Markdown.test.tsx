import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { Markdown, safeUrl } from "../src";
import { highlight } from "../src/highlight";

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

it("shows images inside links, such as badges", () => {
  const { container } = render(<Markdown text={"[![Build](https://x.test/b.svg)](https://x.test/ci) [![A](/a.png) and more](/a) ![B](/b.png)"} />);
  const badge = screen.getByRole("link", { name: "Build" });
  expect(badge).toHaveAttribute("href", "https://x.test/ci");
  expect(badge.querySelector("img")).toHaveAttribute("src", "https://x.test/b.svg");
  expect(screen.getByRole("link", { name: "A and more" })).toHaveAttribute("href", "/a");
  expect(container.querySelector("p > img")).toHaveAttribute("src", "/b.png");
  expect(container.textContent?.trim()).toBe("and more");
});

it("survives quotes inside quotes without end", () => {
  const { container } = render(<Markdown text={`${">".repeat(20_000)} deep\n\n> > two`} />);
  expect(container.querySelectorAll("blockquote").length).toBe(10);
  expect(container.textContent).toBe("deeptwo");
});

describe("code blocks", () => {
  const code = 'import os\n\n# who\'s on\n@cached\ndef names(limit=10):\n    return f"{os.name} <b>" or None';

  it("name their language, have colours and can be copied", async () => {
    const user = userEvent.setup();
    const { container } = render(<Markdown text={`\`\`\`py\n${code}\n\`\`\`\n\nAfter`} />);
    expect(screen.getByRole("region", { name: "Python" })).toHaveTextContent("def names(limit=10)");
    expect(container.querySelector("pre code")?.textContent).toBe(code);
    const kinds = [...container.querySelectorAll("code span")].map((span) => [span.textContent, span.className.replace("hn-tok-", "")]);
    expect(kinds).toEqual([
      ["import", "keyword"], ["# who's on", "comment"], ["@cached", "decorator"], ["def", "keyword"], ["names", "function"], ["10", "number"],
      ["return", "keyword"], ['f"{os.name} <b>"', "string"], ["or", "keyword"], ["None", "constant"],
    ]);
    expect(container.querySelector("b")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Copy code" }));
    expect(await navigator.clipboard.readText()).toBe(code);
    expect(screen.getByText("Copied")).toBeInTheDocument();
    expect(screen.getByText("After").tagName).toBe("P");
  });

  it("take a file name, and stay plain without a language", () => {
    const { container } = render(<Markdown text={'```yaml title="policies.yaml"\na: 1\n```\n\n```\nplain\n```\n\n````md\n```js\nx\n```\n````'} />);
    expect(screen.getByRole("region", { name: "policies.yaml" })).toHaveTextContent("a: 1");
    expect(screen.getByText("plain").closest(".hn-codeblock")).toBeNull();
    expect(container.querySelector('[data-lang="md"]')?.textContent).toBe("```js\nx\n```");
  });

  it("are never changed by their colours, whatever is in them", () => {
    const strange = ['"""open', "'x\ny'", "/* open", "`${a}`\\", "$", "{\"a\": [1, -2.5e3, null]}", "+a\n-b\n@@ c", "<a href='x'>é</a>", "a:\n  - b: \"c\" # d", "\\".repeat(50), "x".repeat(70_000)].join("\n");
    for (const language of ["py", "js", "tsx", "bash", "json", "yaml", "toml", "java", "kt", "gradle", "cs", "cpp", "go", "rust", "sql", "html", "css", "diff", "text", "brainfuck", "constructor"]) {
      for (const text of [strange, ...strange.split("\n")]) {
        expect(highlight(text, language).map(([part]) => part).join(""), language).toBe(text);
      }
    }
  });

  it("stay quick with code made to be slow", () => {
    const started = performance.now();
    for (const text of ['"'.repeat(50_000), "\\\"".repeat(25_000), "a".repeat(50_000), " ".repeat(50_000), "/*".repeat(25_000), "'''".repeat(16_000), "- ".repeat(25_000), "[".repeat(50_000)]) {
      for (const language of ["py", "js", "bash", "json", "yaml", "toml", "java", "sql", "html", "css", "diff"]) {
        const one = performance.now();
        highlight(text, language);
        expect(performance.now() - one, `${language}: ${text.slice(0, 6)}`).toBeLessThan(400);
      }
    }
    expect(performance.now() - started).toBeLessThan(5000);
  });
});

it("goes on with a list's item on the indented line below", () => {
  const { container } = render(<Markdown text={"* one\n  and more\n  * inner\n    too\n* two\n\nAfter"} />);
  expect([...container.querySelectorAll("li")].map((item) => item.textContent)).toEqual(["one and moreinner too", "inner too", "two"]);
  expect(container.querySelectorAll("p")).toHaveLength(1);
});

it("gives headings an address only when asked", () => {
  const text = "## Step 1: the `file`\n\n### Vigil's files";
  expect([...render(<Markdown text={text} anchors />).container.querySelectorAll("[id]")].map(({ id }) => id)).toEqual(["step-1-the-file", "vigils-files"]);
  expect(render(<Markdown text={text} />).container.querySelector("[id]")).toBeNull();
});
