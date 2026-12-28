import type { ReactNode } from "react";
import { CodeBlock } from "./CodeBlock";
import { cx } from "./cx";

/**
 * A small, safe Markdown renderer for user-authored text (project bodies, changelogs).
 *
 * It builds React elements directly and never uses `innerHTML`, so any HTML in the source
 * is shown as text. Link and image URLs must be http(s), mailto, or relative; anything else
 * (e.g. `javascript:`) is dropped.
 *
 * Supported: headings (#–####), paragraphs, **bold**, *italic* / _italic_, `code`, fenced
 * code blocks, links, images (also inside links), unordered and ordered lists (one level of nesting), block
 * quotes, horizontal rules, and pipe tables.
 *
 * A code block that names its language (```python) gets a label, colours and a copy button
 * (highlight.ts has the languages); ```python title="bot.py" shows the file's name instead. A
 * block fenced with more backticks can have ``` in it.
 *
 * With `anchors`, each heading gets the id that GitHub would give it, so that links such as
 * [Step 2](#step-2-check-the-file) work. Only for our own texts: people's headings could take ids of the page.
 */

/** Stands for the page's own address, to see where a link would lead. */
const HERE = "https://here.invalid";

/** The browser's own reading decides: it skips tabs inside "java\tscript:" and takes "/\\" for "//". */
export function safeUrl(raw: string): string | null {
  const url = raw.trim();
  let target: URL;
  try {
    target = new URL(url, HERE);
  } catch {
    return null;
  }
  if (target.origin === HERE || target.protocol === "mailto:") return url;
  // To another site only when it says so.
  return /^https?:/.test(target.protocol) && /^https?:/i.test(url) ? url : null;
}

/** Quotes inside quotes past this many are shown at the last level: each takes a call of its own. */
const MAX_QUOTES = 8;

const INLINE = /(`[^`]+`)|(!\[[^\]]*\]\([^)\s]+\))|(\[(?:!\[[^\]]*\]\([^)\s]+\)|[^\]])+\]\([^)\s]+\))|(\*\*[^*]+\*\*)|(\*[^*\s][^*]*\*)|(\b_[^_]+_\b)/;

export function renderInline(text: string, keyPrefix = "i"): ReactNode[] {
  const out: ReactNode[] = [];
  let rest = text;
  let index = 0;
  while (rest) {
    const match = INLINE.exec(rest);
    if (!match) {
      out.push(rest);
      break;
    }
    if (match.index > 0) out.push(rest.slice(0, match.index));
    const token = match[0];
    const key = `${keyPrefix}-${index++}`;
    if (match[1]) {
      out.push(<code key={key}>{token.slice(1, -1)}</code>);
    } else if (match[2] || match[3]) {
      const image = Boolean(match[2]);
      // A link's text can hold an image (a badge), so its address is the last one.
      const parts = /^!?\[([^]*)\]\(([^)\s]+)\)$/.exec(token);
      const label = parts?.[1] ?? "";
      const href = parts ? safeUrl(parts[2]) : null;
      if (!href) {
        out.push(label);
      } else if (image) {
        out.push(<img key={key} src={href} alt={label} loading="lazy" />);
      } else {
        const external = /^https?:/i.test(href);
        out.push(
          <a key={key} href={href} {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}>
            {renderInline(label, key)}
          </a>,
        );
      }
    } else if (match[4]) {
      out.push(<strong key={key}>{renderInline(token.slice(2, -2), key)}</strong>);
    } else {
      out.push(<em key={key}>{renderInline(token.slice(1, -1), key)}</em>);
    }
    rest = rest.slice(match.index + token.length);
  }
  return out;
}

const LIST_ITEM = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;

function isBlockStart(line: string) {
  return /^(#{1,4}\s|```|>|\s*([-*+]|\d+[.)])\s+|(-{3,}|\*{3,})\s*$)/.test(line);
}

/** What GitHub makes of a heading in a link to it. */
function headingId(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s/g, "-");
}

function splitRow(line: string) {
  return line
    .trim()
    .replace(/^\||\|$/g, "")
    .split("|")
    .map((cell) => cell.trim());
}

/** What's behind the opening ```: `python`, `python title="bot.py"`. */
function codeInfo(info: string): { language?: string; title?: string } {
  const language = /^\s*\{?\.?([\w+#.-]{1,24})(?=[\s,}]|$)/.exec(info)?.[1];
  const title = /\b(?:title|filename)="([^"]{1,80})"/.exec(info)?.[1];
  return { language, title };
}

export function parseMarkdown(text: string, quotes = 0, anchors = false): ReactNode[] {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;
  const key = () => `b${blocks.length}`;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    const fence = /^(`{3,})(.*)$/.exec(trimmed);
    if (fence) {
      const { language, title } = codeInfo(fence[2]);
      const code: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith(fence[1])) code.push(lines[i++]);
      i++;
      const source = code.join("\n");
      blocks.push(
        language || title ? (
          <CodeBlock key={key()} code={source} language={language} title={title} />
        ) : (
          <pre key={key()}>
            <code>{source}</code>
          </pre>
        ),
      );
      continue;
    }

    const heading = /^(#{1,4})\s+(.*)$/.exec(trimmed);
    if (heading) {
      const level = heading[1].length;
      const Tag = (["h2", "h2", "h3", "h4"] as const)[level - 1];
      blocks.push(
        <Tag key={key()} id={anchors ? headingId(heading[2]) : undefined}>
          {renderInline(heading[2], key())}
        </Tag>,
      );
      i++;
      continue;
    }

    if (/^(-{3,}|\*{3,})$/.test(trimmed)) {
      blocks.push(<hr key={key()} />);
      i++;
      continue;
    }

    if (trimmed.startsWith(">")) {
      const quote: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) {
        quote.push(lines[i].trim().replace(quotes + 1 < MAX_QUOTES ? /^>\s?/ : /^[>\s]+/, ""));
        i++;
      }
      blocks.push(<blockquote key={key()}>{parseMarkdown(quote.join("\n"), quotes + 1, anchors)}</blockquote>);
      continue;
    }

    if (LIST_ITEM.test(line)) {
      const ordered = /^\s*\d/.test(line);
      const items: Array<{ text: string; children: string[] }> = [];
      while (i < lines.length && LIST_ITEM.test(lines[i])) {
        const [, indent, , first] = LIST_ITEM.exec(lines[i])!;
        i++;
        let content = first;
        // An indented line below goes on with the item.
        while (i < lines.length && /^\s+\S/.test(lines[i]) && !isBlockStart(lines[i].trim())) content += ` ${lines[i++].trim()}`;
        if (indent.length > 0 && items.length > 0) items[items.length - 1].children.push(content);
        else items.push({ text: content, children: [] });
      }
      const ListTag = ordered ? "ol" : "ul";
      const blockKey = key();
      blocks.push(
        <ListTag key={blockKey}>
          {items.map((item, index) => (
            <li key={index}>
              {renderInline(item.text, `${blockKey}-${index}`)}
              {item.children.length > 0 && (
                <ul>
                  {item.children.map((child, childIndex) => (
                    <li key={childIndex}>{renderInline(child, `${blockKey}-${index}-${childIndex}`)}</li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ListTag>,
      );
      continue;
    }

    if (trimmed.includes("|") && /^\s*\|?\s*:?-{3,}/.test(lines[i + 1] ?? "")) {
      const header = splitRow(trimmed);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].includes("|") && lines[i].trim()) rows.push(splitRow(lines[i++]));
      const blockKey = key();
      blocks.push(
        <div key={blockKey} style={{ overflowX: "auto" }}>
          <table>
            <thead>
              <tr>
                {header.map((cell, index) => (
                  <th key={index}>{renderInline(cell, `${blockKey}-h${index}`)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, r) => (
                <tr key={r}>
                  {row.map((cell, c) => (
                    <td key={c}>{renderInline(cell, `${blockKey}-${r}-${c}`)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }

    const paragraph: string[] = [trimmed];
    i++;
    while (i < lines.length && lines[i].trim() && !isBlockStart(lines[i])) {
      paragraph.push(lines[i].trim());
      i++;
    }
    blocks.push(<p key={key()}>{renderInline(paragraph.join(" "), key())}</p>);
  }
  return blocks;
}

export interface MarkdownProps {
  text: string;
  className?: string;
  /** Lets links go to the headings. Only for texts of our own. */
  anchors?: boolean;
}

export function Markdown({ text, className, anchors }: MarkdownProps) {
  return <div className={cx("hn-prose", className)}>{parseMarkdown(text, 0, anchors)}</div>;
}

/** @deprecated Use `Markdown`. Kept for existing imports. */
export const MarkdownRenderer = Markdown;
