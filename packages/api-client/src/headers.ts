/**
 * Security headers of every page and file of the sites.
 *
 * Most files never reach a Worker, so the build writes these to `_headers`
 * (scripts/vite-security-headers.ts), which Cloudflare applies. Pages a Worker writes take them
 * from the file they are based on. See docs/security.md.
 */

const BASE: Record<string, string> = {
  "Strict-Transport-Security": "max-age=31536000",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
};

const CSP = "Content-Security-Policy";

export interface PolicyOptions {
  /** Other sites the app asks for data, e.g. "https://api.modrinth.com". */
  connect?: readonly string[];
  /** Hashes of the scripts written into the pages: `'sha256-…'`. */
  scripts?: readonly string[];
}

/**
 * Only the site's own scripts run. Pictures may come from anywhere (avatars, icons), and styles
 * may be inline: components set sizes and colours that way. Cloudflare's visitor counter is the
 * one script from elsewhere, which its dashboard can turn on for a site.
 */
export function contentSecurityPolicy({ connect = [], scripts = [] }: PolicyOptions = {}): string {
  return [
    "default-src 'self'",
    ["script-src 'self'", ...scripts, "https://static.cloudflareinsights.com"].join(" "),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' https: data: blob:",
    "font-src 'self' data:",
    ["connect-src 'self' https://api.hungernet.dev https://cloudflareinsights.com", ...connect].join(" "),
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-src 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

export function securityHeaders(options?: PolicyOptions): Record<string, string> {
  return { ...BASE, [CSP]: contentSecurityPolicy(options) };
}

/** For a page made from `file`: its security headers. The policy knows the file's scripts. */
export function securityHeadersOf(file: Response): Record<string, string> {
  const policy = file.headers.get(CSP);
  return policy ? { ...BASE, [CSP]: policy } : BASE;
}

/** Scripts written into the page that the browser would run, not data for search engines. */
export function inlineScripts(html: string): string[] {
  return [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)]
    .filter(([, attributes]) => !/\bsrc=/.test(attributes!) && !/\btype="application\//.test(attributes!))
    // Browsers read a page with "\r\n" as if it had "\n", and compare the hash of that.
    .map(([, , code]) => code!.replace(/\r\n?/g, "\n"));
}
