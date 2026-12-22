import { EcosystemFooter, HungerNetLogo, ThemeToggle } from "@hungernet/ui";
import type { ReactNode } from "react";

/** The plain screen around sign-in and the pages that emailed links open. */
export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="account-auth">
      <header className="account-auth-header">
        <a href="/" aria-label="HungerNet Account">
          <HungerNetLogo size={15} />
        </a>
        <ThemeToggle />
      </header>
      <main id="main" className="account-auth-main">
        {children}
      </main>
      <EcosystemFooter current="account" container="default" />
    </div>
  );
}

/** One step on that screen: a heading, a sentence and whatever comes next. */
export function AuthCard({
  title,
  description,
  children,
}: {
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <AuthLayout>
      <div className="hn-auth-card">
        <div className="hn-stack" style={{ gap: "var(--space-2)" }}>
          <h1 className="hn-auth-title">{title}</h1>
          {description && (
            <p className="hn-muted" style={{ fontSize: "var(--text-sm)" }}>
              {description}
            </p>
          )}
        </div>
        {children}
      </div>
    </AuthLayout>
  );
}
