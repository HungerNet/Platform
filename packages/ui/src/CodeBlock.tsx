import { Check, Copy } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cx } from "./cx";
import { highlight, languageLabel } from "./highlight";

export interface CodeBlockProps {
  code: string;
  /** "python", "js", "bash", …; without one, or with one we don't know, there are no colours. */
  language?: string;
  /** Shown instead of the language's name, e.g. a file's name. */
  title?: string;
  className?: string;
}

/** Code with its language, colours, and a button that copies it. Also drawn in Workers. */
export function CodeBlock({ code, language, title, className }: CodeBlockProps) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const label = title ?? (language ? languageLabel(language) : "Code");

  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className={cx("hn-codeblock", className)}>
      <div className="hn-codeblock-bar">
        <span>{label}</span>
        <button type="button" className="hn-codeblock-copy" aria-label={`Copy ${title ?? "code"}`} onClick={() => void copy()}>
          {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
          <span aria-live="polite">{copied ? "Copied" : "Copy"}</span>
        </button>
      </div>
      {/* Wide code scrolls, which the keyboard has to be able to do too. */}
      <pre tabIndex={0} role="region" aria-label={label}>
        <code data-lang={language}>
          {highlight(code, language).map(([text, kind], index) =>
            kind ? (
              <span key={index} className={`hn-tok-${kind}`}>
                {text}
              </span>
            ) : (
              text
            ),
          )}
        </code>
      </pre>
    </div>
  );
}
