/** What the tools share: the page around them, the finished file, and Minecraft text. */
import { Breadcrumbs, Button, Card, FaqAccordion, PageHeader, cx, useCopy, usePageTitle } from "@hungernet/ui";
import { Check, Copy, Download } from "lucide-react";
import { useEffect, useId, useState, type CSSProperties, type ReactNode } from "react";
import { PAGES } from "../../sitePages";
import { cssColor, parseText, type Run } from "./lib/text";

export function ToolPage({ path, title, crumb, description, wide, children }: { path: keyof typeof PAGES; title: string; crumb?: string; description: ReactNode; wide?: boolean; children: ReactNode }) {
  usePageTitle(PAGES[path].title);
  return (
    <div className={`hn-container ${wide ? "" : "hn-container--narrow "}hub-page hub-tool`}>
      <Breadcrumbs items={[{ label: "Tools", to: "/tools" }, { label: crumb ?? title }]} />
      <PageHeader title={title} description={description} />
      {children}
    </div>
  );
}

/** Below a tool: how to do it, and what people ask about it. For search engines it's what the page is about. */
export function Guide({ title, children, questions }: { title: string; children: ReactNode; questions: ReadonlyArray<{ question: string; answer: ReactNode }> }) {
  const id = useId();
  return (
    <>
      <section className="hub-section hn-prose" aria-labelledby={`${id}-how`}>
        <h2 id={`${id}-how`}>{title}</h2>
        {children}
      </section>
      <section className="hub-section" aria-labelledby={`${id}-questions`}>
        <div className="hub-section-head">
          <h2 id={`${id}-questions`}>Questions</h2>
        </div>
        <FaqAccordion items={questions} />
      </section>
    </>
  );
}

export function download(name: string, content: BlobPart, type = "text/plain;charset=utf-8") {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  // The browser has started reading it by then.
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** The result: something to copy, or to save under `fileName`. `lines`: long lines scroll instead of wrapping. */
export function Output({ title, description, text, fileName, action, lines }: { title: ReactNode; description?: ReactNode; text: string; fileName?: string; action?: ReactNode; lines?: boolean }) {
  const [copied, copy] = useCopy();
  return (
    <Card title={title} description={description} action={action}>
      <pre className={cx("hub-output", lines && "hub-output--lines")} tabIndex={0} aria-label={typeof title === "string" ? title : "Result"}>
        {text}
      </pre>
      <div className="hn-cluster" style={{ marginTop: "var(--space-3)" }}>
        <Button variant="primary" leadingIcon={copied ? <Check /> : <Copy />} onClick={() => void copy(text)}>
          {copied ? "Copied" : "Copy"}
        </Button>
        {fileName && (
          <Button leadingIcon={<Download />} onClick={() => download(fileName, text)}>
            Download {fileName}
          </Button>
        )}
      </div>
    </Card>
  );
}

/* ── Minecraft text ─────────────────────────────────────────────────────────────────── */

const SCRAMBLE = "ABCDEFGHJKLMNOPQRSTUVWXYZabcdeghjmnopqrsuvwxyz0123456789#$%&?";

/** §k: other letters all the time (still ones for people who prefer less motion). */
function Scrambled({ text }: { text: string }) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const timer = window.setInterval(() => tick((value) => value + 1), 80);
    return () => window.clearInterval(timer);
  }, []);
  return <span aria-hidden="true">{text.replace(/\S/g, () => SCRAMBLE[Math.floor(Math.random() * SCRAMBLE.length)])}</span>;
}

function styleOf(run: Run): CSSProperties {
  const lines = [run.formats.includes("underlined") && "underline", run.formats.includes("strikethrough") && "line-through"].filter(Boolean);
  return {
    color: cssColor(run.color),
    fontWeight: run.formats.includes("bold") ? 700 : undefined,
    fontStyle: run.formats.includes("italic") ? "italic" : undefined,
    textDecoration: lines.length ? lines.join(" ") : undefined,
  };
}

/** One line with its colours. */
export function MinecraftText({ source }: { source: string }) {
  return parseText(source).map((run, index) => (
    <span key={index} style={styleOf(run)}>
      {run.formats.includes("obfuscated") ? <Scrambled text={run.text} /> : run.text}
    </span>
  ));
}

/** An entry in the game's server list. */
export function ServerListEntry({ name, lines, players, icon }: { name: string; lines: string[]; players?: { online: number; max: number } | null; icon?: string | null }) {
  return (
    <div className="hub-mc-entry" role="group" aria-label="How it looks in the server list">
      {icon ? <img src={icon} alt="" width={64} height={64} /> : <span className="hub-mc-icon" aria-hidden="true" />}
      <div className="hub-mc-lines">
        <div className="hub-mc-name">
          <span>{name}</span>
          {players && (
            <span className="hub-mc-players">
              {players.online}/{players.max}
            </span>
          )}
        </div>
        {[lines[0] ?? "", lines[1] ?? ""].map((line, index) => (
          <div key={index} className="hub-mc-motd">
            <MinecraftText source={line} />
          </div>
        ))}
      </div>
    </div>
  );
}
