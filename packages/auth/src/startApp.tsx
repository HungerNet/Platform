import { applySiteTheme, applyThemeMode, reportError, startErrorReporting, type AppId } from "@hungernet/api-client";
import { ErrorBoundary, UIProvider, type MotionOptions } from "@hungernet/ui";
import { StrictMode, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, useLocation } from "react-router-dom";
import { AuthProvider } from "./AuthProvider";
import { createQueryClient, QueryClientProvider } from "./query";
import { SudoProvider } from "./Sudo";

export interface StartAppOptions {
  /** hungernet.dev, Account and Admin: light and dark mode, online status, Sudo Mode. */
  platform?: boolean;
  motion?: MotionOptions;
}

const report = (error: Error, componentStack: string | null) => reportError(error, { componentStack });

/** Everything the apps share, around their pages: routing, data cache, dialogs, the account. */
export function AppProviders({
  app,
  children,
  platform = false,
  motion,
}: StartAppOptions & { app: AppId; children: ReactNode }) {
  const [cache] = useState(createQueryClient);
  return (
    <BrowserRouter>
      <QueryClientProvider client={cache}>
        <UIProvider motion={motion}>
          <AuthProvider clientId={app} presence={platform}>
            {platform ? <SudoProvider>{children}</SudoProvider> : children}
          </AuthProvider>
        </UIProvider>
      </QueryClientProvider>
    </BrowserRouter>
  );
}

/** Mount an app: its theme, error reporting, and the shared providers around its pages. */
export function startApp(app: AppId, children: ReactNode, options: StartAppOptions = {}) {
  applySiteTheme(app);
  if (options.platform) applyThemeMode();
  startErrorReporting(app, {
    release: document.querySelector<HTMLMetaElement>('meta[name="release"]')?.content,
  });

  const root = document.getElementById("root");
  if (!root) throw new Error("Missing root element");
  createRoot(root).render(
    <StrictMode>
      <ErrorBoundary onError={report}>
        <AppProviders app={app} {...options}>
          {children}
        </AppProviders>
      </ErrorBoundary>
    </StrictMode>,
  );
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
