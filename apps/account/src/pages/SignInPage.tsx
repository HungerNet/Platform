import { OAuthSignIn } from "@hungernet/auth";
import { EcosystemFooter, HungerNetLogo, ThemeToggle, usePageTitle } from "@hungernet/ui";
import type { ReactNode } from "react";

export interface SignInPageProps {
  returnPath: string;
  initialMode?: "signin" | "register";
  /** Requesting-app chip shown above the form during app authorization. */
  context?: ReactNode;
}

/** Neutral HungerNet identity screen; products appear only as a contextual chip. */
export function SignInPage({ returnPath, initialMode = "signin", context }: SignInPageProps) {
  usePageTitle(initialMode === "register" ? "Create account" : "Sign in", "HungerNet Account");
  return (
    <div className="account-auth">
      <header className="account-auth-header">
        <a href="/" aria-label="HungerNet Account">
          <HungerNetLogo size={15} />
        </a>
        <ThemeToggle />
      </header>
      <main id="main" className="account-auth-main">
        <OAuthSignIn returnPath={returnPath} initialMode={initialMode} context={context} />
      </main>
      <EcosystemFooter current="account" container="default" />
    </div>
  );
}

export function AppChip({ name, origin }: { name: string; origin?: string }) {
  let host = "";
  try {
    host = origin ? new URL(origin).host : "";
  } catch {
    host = "";
  }
  return (
    <span className="hn-app-chip" title={host || undefined}>
      <span className="hn-app-chip-icon" aria-hidden="true">
        {name.slice(0, 1).toUpperCase()}
      </span>
      <span>
        Continue to <strong>{name}</strong>
      </span>
    </span>
  );
}
