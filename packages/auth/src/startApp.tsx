import { applySiteTheme, applyThemeMode, reportError, startErrorReporting, type AppId } from "@hungernet/api-client";
import { ErrorBoundary, UIProvider, type MotionOptions } from "@hungernet/ui";
import type { QueryKey } from "@tanstack/react-query";
import { StrictMode, useEffect, useRef, useState, type ReactNode } from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
import { BrowserRouter, StaticRouter, useLocation } from "react-router-dom";
import { AuthProvider } from "./AuthProvider";
import { tolerateMovedNodes } from "./movedNodes";
import { createQueryClient, QueryClientProvider } from "./query";
import { SudoProvider } from "./Sudo";

export interface StartAppOptions {
  /** hungernet.dev, Account and Admin: light and dark mode, online status, Sudo Mode. */
  platform?: boolean;
  motion?: MotionOptions;
}

const report = (error: Error, componentStack: string | null) => reportError(error, { componentStack });

/** Answers that came with the page, so nothing has to be asked for before the first paint. */
export type PageData = ReadonlyArray<readonly [key: QueryKey, value: unknown]>;

/** Everything the apps share, around their pages: routing, data cache, dialogs, the account. */
export function AppProviders({
  app,
  children,
  platform = false,
  motion,
  path,
  data = [],
}: StartAppOptions & {
  app: AppId;
  children: ReactNode;
  /** Render this address instead of the browser's (prerender.tsx). */
  path?: string;
  data?: PageData;
}) {
  const [cache] = useState(() => {
    const client = createQueryClient();
    for (const [key, value] of data) client.setQueryData(key, value);
    return client;
  });
  const content = (
    <QueryClientProvider client={cache}>
      <UIProvider motion={motion}>
        <AuthProvider clientId={app} presence={platform}>
          {platform ? <SudoProvider>{children}</SudoProvider> : children}
        </AuthProvider>
      </UIProvider>
    </QueryClientProvider>
  );
  return path === undefined ? <BrowserRouter>{content}</BrowserRouter> : <StaticRouter location={path}>{content}</StaticRouter>;
}

/** The whole app, the same in the browser and at build time: hydration needs both to match. */
export function AppTree({
  app,
  options,
  path,
  data,
  children,
}: {
  app: AppId;
  options: StartAppOptions;
  path?: string;
  data?: PageData;
  children: ReactNode;
}) {
  return (
    <StrictMode>
      <ErrorBoundary onError={report}>
        <AppProviders app={app} path={path} data={data} {...options}>
          <PageAddress />
          {children}
        </AppProviders>
      </ErrorBoundary>
    </StrictMode>
  );
}

/**
 * The page's canonical address is in its HTML. Going to another page inside the app has to move it
 * along, because browsers share the canonical address.
 */
function PageAddress() {
  const { pathname } = useLocation();
  const first = useRef(pathname);
  useEffect(() => {
    if (first.current === pathname) return;
    first.current = "";
    delete document.documentElement.dataset.served;
    const address = `${window.location.origin}${pathname}`;
    document.querySelector('link[rel="canonical"]')?.setAttribute("href", address);
    document.querySelector('meta[property="og:url"]')?.setAttribute("content", address);
  }, [pathname]);
  return null;
}

/** What the Worker put into the page for us (`Served` in @hungernet/api-client/pages). */
function takePageData(): PageData {
  const script = document.getElementById("hn-data");
  if (!script) return [];
  script.remove();
  try {
    const data: unknown = JSON.parse(script.textContent ?? "");
    return Array.isArray(data) ? (data as PageData) : [];
  } catch {
    return [];
  }
}

/** Mount an app: its theme, error reporting, and the shared providers around its pages. */
export function startApp(app: AppId, children: ReactNode, options: StartAppOptions = {}) {
  tolerateMovedNodes();
  applySiteTheme(app);
  if (options.platform) applyThemeMode();
  startErrorReporting(app, {
    release: document.querySelector<HTMLMetaElement>('meta[name="release"]')?.content,
  });

  const root = document.getElementById("root");
  if (!root) throw new Error("Missing root element");
  const { pathname, search, hash } = window.location;
  const data = takePageData();
  const tree = (
    <AppTree app={app} options={options} data={data}>
      {children}
    </AppTree>
  );
  // A page made at build time is what the app would draw for its plain address: keep it.
  if (root.dataset.prerendered === (pathname.replace(/\/+$/, "") || "/") && !search && !hash && data.length === 0) {
    document.documentElement.dataset.served = "kept";
    // A difference (an older copy of the page) is drawn again, which is all there is to do about it.
    hydrateRoot(root, tree, { onRecoverableError: () => undefined });
    return;
  }
  // Text the Worker wrote is only there until the app has drawn the same page.
  if (root.firstElementChild) document.documentElement.dataset.served = "replaced";
  createRoot(root).render(tree);
}

/** Around an app's routes: a page that breaks leaves the header and navigation working. */
export function PageBoundary({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  return (
    <ErrorBoundary onError={report} resetKey={pathname}>
      {children}
    </ErrorBoundary>
  );
}
