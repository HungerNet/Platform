import { useId, useRef, type InputHTMLAttributes } from "react";

const HTTPS = "https://";

/** The part of a link that's typed: without `https://`, and without `site` when it's there. */
export function linkText(url: string, site = ""): { onSite: boolean; text: string } {
  const start = HTTPS + site;
  if (!url || url.startsWith(start)) return { onSite: true, text: url.slice(start.length) };
  return { onSite: false, text: url.startsWith(HTTPS) && url !== HTTPS ? url.slice(HTTPS.length) : url };
}

/** The whole link for what was typed or pasted, which may repeat the scheme or the site. */
export function linkUrl(typed: string, site = "", onSite = true): string {
  const text = typed.replace(/\s/g, "");
  if (!text) return "";
  const address = text.replace(/^https?:\/\//i, "");
  if (site) {
    const path = address.replace(/^www\./i, "");
    if (path.toLowerCase().startsWith(site)) return path.length > site.length ? HTTPS + site + path.slice(site.length) : "";
  }
  if (address !== text) return text;
  return HTTPS + (onSite ? site : "") + text;
}

interface LinkInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "type"> {
  /** Where these links go, shown in front of what's typed: `github.com/`. */
  site?: string;
  /** The whole link, with its scheme. */
  value: string;
  onChange: (url: string) => void;
}

/** A link without the parts everybody knows. One that leads elsewhere than `site` is shown whole. */
export function LinkInput({ site, value, onChange, placeholder, "aria-describedby": describedBy, ...props }: LinkInputProps) {
  const input = useRef<HTMLInputElement>(null);
  const siteId = useId();
  const { onSite, text } = linkText(value, site);
  const prefix = onSite ? site : undefined;
  return (
    <div className="hn-input hub-link-input">
      {prefix && (
        <span
          id={siteId}
          onMouseDown={(event) => {
            event.preventDefault();
            input.current?.focus();
          }}
        >
          {prefix}
        </span>
      )}
      <input
        {...props}
        ref={input}
        type="text"
        inputMode="url"
        autoCapitalize="none"
        autoComplete="off"
        spellCheck={false}
        placeholder={placeholder}
        aria-describedby={[describedBy, prefix && siteId].filter(Boolean).join(" ") || undefined}
        value={text}
        onChange={(event) => onChange(linkUrl(event.target.value, site, onSite))}
      />
    </div>
  );
}
