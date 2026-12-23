import { getDomainConfig, type AppId } from "@hungernet/api-client";
import { ChevronRight, Menu as MenuIcon } from "lucide-react";
import { Dialog as RadixDialog } from "radix-ui";
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { Link, matchPath, NavLink, useLocation } from "react-router-dom";
import { HungerNetMark } from "./Brand";
import { IconButton } from "./Button";
import { cx } from "./cx";
import { Sheet } from "./Overlay";

export interface NavItem {
  label: ReactNode;
  /** Internal route (NavLink) … */
  to?: string;
  /** … or an absolute URL. */
  href?: string;
  end?: boolean;
  /** Pages that belong to this item but live elsewhere, e.g. `/player/:name` for Players. */
  also?: string;
  icon?: ReactNode;
}

function NavItemLink({ item, onNavigate }: { item: NavItem; onNavigate?: () => void }) {
  const { pathname } = useLocation();
  if (item.href) {
    return (
      <a className="hn-nav-link" href={item.href} onClick={onNavigate}>
        {item.icon}
        {item.label}
      </a>
    );
  }
  if (item.also && matchPath(item.also, pathname)) {
    return (
      <Link className="hn-nav-link" to={item.to ?? "/"} aria-current="page" onClick={onNavigate}>
        {item.icon}
        {item.label}
      </Link>
    );
  }
  return (
    <NavLink className="hn-nav-link" to={item.to ?? "/"} end={item.end} onClick={onNavigate}>
      {item.icon}
      {item.label}
    </NavLink>
  );
}

/* ── SiteHeader ───────────────────────────────────────────────────────────────────── */

export interface SiteHeaderProps {
  /** Brand lockup; links to "/". */
  brand: ReactNode;
  brandLabel?: string;
  nav?: ReadonlyArray<NavItem>;
  /** Right side (call-to-action, theme toggle, account menu). Shown on all sizes. */
  actions?: ReactNode;
  /** Bottom of the mobile menu: the site's main call to action, at full width. */
  mobileFooter?: ReactNode;
  container?: "default" | "wide";
  className?: string;
}

/** Two bars that fold into an X when `open`. */
function MenuGlyph({ open }: { open?: boolean }) {
  return (
    <span className="hn-menu-glyph" data-open={open || undefined} aria-hidden="true">
      <span />
      <span />
    </span>
  );
}

/**
 * The site header: a detached glass bar that floats over the page. Below 820px the nav moves
 * into a glass panel that grows out of the bar, links arriving one after another.
 */
export function SiteHeader({
  brand,
  brandLabel = "Home",
  nav = [],
  actions,
  mobileFooter,
  container = "wide",
  className,
}: SiteHeaderProps) {
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  useEffect(() => setOpen(false), [pathname]);
  const close = () => setOpen(false);
  return (
    <header className={cx("hn-header", className)}>
      <a href="#main" className="hn-skip-link">
        Skip to content
      </a>
      <div className={cx("hn-container", container === "wide" && "hn-container--wide", "hn-header-frame")}>
        <div className="hn-header-bar hn-header-inner">
          <Link to="/" className="hn-header-brand" aria-label={brandLabel}>
            {brand}
          </Link>
          {nav.length > 0 && (
            <nav className="hn-header-nav" aria-label="Main">
              {nav.map((item, index) => (
                <NavItemLink key={index} item={item} />
              ))}
            </nav>
          )}
          <div className="hn-header-actions">
            {actions}
            {nav.length > 0 && (
              <button
                type="button"
                className="hn-btn hn-btn--ghost hn-btn--icon hn-header-menu-button"
                aria-label="Open menu"
                aria-expanded={open}
                onClick={() => setOpen(true)}
              >
                <MenuGlyph />
              </button>
            )}
          </div>
        </div>
      </div>
      {nav.length > 0 && (
        <RadixDialog.Root open={open} onOpenChange={setOpen}>
          <RadixDialog.Portal>
            <RadixDialog.Overlay className="hn-menu-scrim" />
            <RadixDialog.Content className="hn-menu-panel" aria-describedby={undefined}>
              <RadixDialog.Title className="hn-visually-hidden">Menu</RadixDialog.Title>
              <div className="hn-menu-panel-head">
                <Link to="/" className="hn-header-brand" aria-label={brandLabel} onClick={close}>
                  {brand}
                </Link>
                <RadixDialog.Close asChild>
                  <button type="button" className="hn-btn hn-btn--ghost hn-btn--icon" aria-label="Close menu">
                    <MenuGlyph open />
                  </button>
                </RadixDialog.Close>
              </div>
              <nav className="hn-menu-panel-nav" aria-label="Main">
                {nav.map((item, index) => (
                  <span key={index} style={{ "--i": index } as CSSProperties}>
                    <NavItemLink item={{ ...item, icon: undefined, label: <>{item.icon}<span>{item.label}</span><ChevronRight className="hn-menu-chevron" /></> }} onNavigate={close} />
                  </span>
                ))}
              </nav>
              {mobileFooter && (
                <div className="hn-menu-panel-footer" style={{ "--i": nav.length } as CSSProperties}>
                  {mobileFooter}
                </div>
              )}
            </RadixDialog.Content>
          </RadixDialog.Portal>
        </RadixDialog.Root>
      )}
    </header>
  );
}

/* ── Ecosystem footer ─────────────────────────────────────────────────────────────── */

const ECOSYSTEM: ReadonlyArray<{ id: AppId; label: string }> = [
  { id: "hungernet", label: "Projects" },
  { id: "hungersmp", label: "Hunger SMP" },
  { id: "optifineforfabric", label: "OptiFine for Fabric" },
  { id: "vigilclient", label: "Vigil" },
  { id: "ifamished", label: "iFamished" },
  { id: "account", label: "Account" },
];

/**
 * Not in the app registry: it has no sign-in and doesn't use the API, so that it works while the
 * API is down. There is only the real one, also in local development.
 */
const STATUS_URL = "https://status.hungernet.dev/";

export interface EcosystemFooterProps {
  /** The app rendering the footer (its own link is omitted). */
  current: AppId | "status";
  /** Optional product-specific content above the ecosystem row. */
  children?: ReactNode;
  /** Small print on the right (e.g. affiliate disclosure, license). */
  note?: ReactNode;
  container?: "default" | "wide";
}

/** The shared "Part of HungerNet" footer row used by every app. */
export function EcosystemFooter({ current, children, note, container = "wide" }: EcosystemFooterProps) {
  const domains = getDomainConfig();
  const links = ECOSYSTEM.filter((entry) => entry.id !== current);
  return (
    <footer className="hn-footer" style={{ marginTop: "auto" }}>
      <div className={cx("hn-container", container === "wide" && "hn-container--wide")}>
        {children}
        <div className="hn-ecosystem">
          <a className="hn-ecosystem-brand" href={domains.hungernet}>
            <HungerNetMark size={18} />
            <span>
              Part of <strong style={{ color: "var(--text)", fontWeight: 600 }}>HungerNet</strong>
            </span>
          </a>
          <nav className="hn-ecosystem-links" aria-label="HungerNet ecosystem">
            {links.map((entry) => (
              <a key={entry.id} href={domains[entry.id]}>
                {entry.label}
              </a>
            ))}
            {current !== "status" && <a href={STATUS_URL}>Status</a>}
          </nav>
          {note && <div>{note}</div>}
        </div>
        <nav className="hn-ecosystem-legal" aria-label="Legal">
          <a href={`${domains.hungernet}/privacy`}>Privacy policy</a>
          <a href={`${domains.hungernet}/terms`}>Terms of service</a>
        </nav>
      </div>
    </footer>
  );
}

/* ── App shell (Admin, Account) ───────────────────────────────────────────────────── */

export interface SidebarSection {
  label?: string;
  items: ReadonlyArray<NavItem & { count?: number }>;
}

export function SidebarNav({ sections, onNavigate }: { sections: ReadonlyArray<SidebarSection>; onNavigate?: () => void }) {
  return (
    <>
      {sections.map((section, index) => (
        <div key={index} className="hn-sidebar-section">
          {section.label && <div className="hn-sidebar-label">{section.label}</div>}
          {section.items.map((item, itemIndex) =>
            item.href ? (
              <a key={itemIndex} className="hn-sidebar-link" href={item.href} onClick={onNavigate}>
                {item.icon}
                <span>{item.label}</span>
                {item.count !== undefined && <span className="hn-sidebar-link-count">{item.count}</span>}
              </a>
            ) : (
              <NavLink key={itemIndex} className="hn-sidebar-link" to={item.to ?? "/"} end={item.end} onClick={onNavigate}>
                {item.icon}
                <span>{item.label}</span>
                {item.count !== undefined && <span className="hn-sidebar-link-count">{item.count}</span>}
              </NavLink>
            ),
          )}
        </div>
      ))}
    </>
  );
}

export interface AppShellProps {
  brand: ReactNode;
  sections: ReadonlyArray<SidebarSection>;
  /** Bottom of the sidebar (e.g. back-to-site links). */
  sidebarFooter?: ReactNode;
  /** Left side of the top bar (breadcrumbs). */
  topbar?: ReactNode;
  /** Right side of the top bar (theme toggle, account menu). */
  topbarActions?: ReactNode;
  children: ReactNode;
  contentWidth?: string;
}

export function AppShell({
  brand,
  sections,
  sidebarFooter,
  topbar,
  topbarActions,
  children,
  contentWidth,
}: AppShellProps) {
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  useEffect(() => setOpen(false), [pathname]);
  return (
    <div className="hn-shell">
      <a href="#main" className="hn-skip-link">
        Skip to content
      </a>
      <aside className="hn-sidebar" aria-label="Sidebar">
        <Link to="/" className="hn-sidebar-brand">
          {brand}
        </Link>
        <nav className="hn-stack" style={{ gap: "var(--space-5)" }} aria-label="Sections">
          <SidebarNav sections={sections} />
        </nav>
        {sidebarFooter && <div className="hn-sidebar-footer">{sidebarFooter}</div>}
      </aside>
      <div className="hn-shell-main">
        <div className="hn-topbar">
          <IconButton
            className="hn-topbar-menu"
            label="Open navigation"
            icon={<MenuIcon />}
            tooltip={false}
            onClick={() => setOpen(true)}
          />
          <div style={{ minWidth: 0, flex: 1 }}>{topbar}</div>
          <div className="hn-cluster" style={{ gap: "var(--space-2)" }}>
            {topbarActions}
          </div>
        </div>
        <main
          id="main"
          className="hn-shell-content"
          style={contentWidth ? ({ "--shell-content-width": contentWidth } as CSSProperties) : undefined}
        >
          {children}
        </main>
      </div>
      <Sheet open={open} onOpenChange={setOpen} title="Navigation">
        <div className="hn-stack" style={{ gap: "var(--space-5)" }}>
          <SidebarNav sections={sections} onNavigate={() => setOpen(false)} />
        </div>
        {sidebarFooter && <div className="hn-sidebar-footer">{sidebarFooter}</div>}
      </Sheet>
    </div>
  );
}

/* ── Page header ──────────────────────────────────────────────────────────────────── */

export interface PageHeaderProps {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  eyebrow?: ReactNode;
}

export function PageHeader({ title, description, actions, eyebrow }: PageHeaderProps) {
  return (
    <div className="hn-page-header">
      <div style={{ minWidth: 0 }}>
        {eyebrow && <div className="hn-eyebrow" style={{ marginBottom: "var(--space-2)" }}>{eyebrow}</div>}
        <h1 className="hn-page-title">{title}</h1>
        {description && <p className="hn-page-description">{description}</p>}
      </div>
      {actions && <div className="hn-page-actions">{actions}</div>}
    </div>
  );
}

/** A bordered section for settings pages: heading + description on the left, controls on the right. */
export function SettingsSection({
  title,
  description,
  children,
  id,
}: {
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  id?: string;
}) {
  return (
    <section className="hn-section" id={id} aria-labelledby={id ? `${id}-title` : undefined}>
      <div className="hn-section-intro">
        <h2 id={id ? `${id}-title` : undefined}>{title}</h2>
        {description && <p>{description}</p>}
      </div>
      <div className="hn-stack">{children}</div>
    </section>
  );
}

