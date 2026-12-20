import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { adminUrl, profileUrl, settingsUrl } from "@hungernet/api-client";
import { PresenceIndicator } from "@hungernet/ui/components";
import { canAccessAdmin, useAuth } from "./AuthProvider";
import { beginAuthorization, resolveAccountBaseUrl } from "./authorization";

const ICONS: Record<"profile" | "settings" | "admin" | "signout" | "signin", ReactNode> = {
  profile: (
    <path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 8a7 7 0 0 1 14 0" />
  ),
  settings: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1 1.55V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1.1-1.56 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-1.55-1H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.6 9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.6a1.7 1.7 0 0 0 1-1.55V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1 1.55 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.7 1.7 0 0 0 19.4 9a1.7 1.7 0 0 0 1.55 1H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51 1Z" />
    </>
  ),
  admin: <path d="M12 3 4.5 6v5.5c0 4.6 3.2 8.4 7.5 9.5 4.3-1.1 7.5-4.9 7.5-9.5V6L12 3Zm-3 9 2 2 4-4" />,
  signout: <path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 16l-4-4 4-4M6 12h10" />,
  signin: <path d="M9 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h3M14 16l4-4-4-4M18 12H8" />,
};

function MenuIcon({ name }: { name: keyof typeof ICONS }) {
  return (
    <svg
      className="profile-control-item-icon"
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {ICONS[name]}
    </svg>
  );
}

interface MenuEntry {
  key: string;
  label: string;
  icon: keyof typeof ICONS;
  href?: string;
  onSelect?: () => void;
  tone?: "danger";
}

/**
 * `[P]` profile circle that expands to `[P][TEXT]` and opens the `[U]` action menu.
 *
 * Signed out: label "Profile", menu "Sign in".
 * Signed in: label = display name, menu Profile / Settings / Admin (only with
 * `admin.access`) / Sign out. Links resolve per deployment mode via `@hungernet/api-client`.
 */
export function ProfileButton({
  clientId,
  appName,
  returnTo,
  placement = "floating",
}: {
  clientId: string;
  appName: string;
  returnTo?: string;
  placement?: "floating" | "inline";
}) {
  const { status, user, signOut } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const [error, setError] = useState("");
  const controlRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const resolvedReturnTo =
    returnTo ?? `${window.location.pathname}${window.location.search}${window.location.hash}`;
  const authenticated = status === "authenticated" && Boolean(user);

  useEffect(() => {
    if (!menuOpen) return;
    const closeOnEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenuOpen(false);
        triggerRef.current?.focus();
      }
    };
    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (!controlRef.current?.contains(event.target as Node)) setMenuOpen(false);
    };
    window.addEventListener("keydown", closeOnEscape);
    document.addEventListener("pointerdown", closeOnOutsidePointer);
    return () => {
      window.removeEventListener("keydown", closeOnEscape);
      document.removeEventListener("pointerdown", closeOnOutsidePointer);
    };
  }, [menuOpen]);

  const startSignIn = () => {
    setError("");
    setMenuOpen(false);
    void beginAuthorization(clientId, appName, resolveAccountBaseUrl(), resolvedReturnTo).catch(() => {
      setError("Secure sign-in could not be started in this browser.");
    });
  };

  const entries: MenuEntry[] = authenticated && user
    ? [
        { key: "profile", label: "Profile", icon: "profile", href: profileUrl(user.username) },
        { key: "settings", label: "Settings", icon: "settings", href: settingsUrl() },
        ...(canAccessAdmin(user)
          ? [{ key: "admin", label: "Admin", icon: "admin" as const, href: adminUrl() }]
          : []),
        {
          key: "signout",
          label: "Sign out",
          icon: "signout",
          tone: "danger",
          onSelect: () => {
            setMenuOpen(false);
            void signOut();
          },
        },
      ]
    : [{ key: "signin", label: "Sign in", icon: "signin", onSelect: startSignIn }];

  const focusItem = (offset: number) => {
    const items = Array.from(menuRef.current?.querySelectorAll<HTMLElement>("[role='menuitem']") ?? []);
    if (items.length === 0) return;
    const index = items.indexOf(document.activeElement as HTMLElement);
    items[(index + offset + items.length) % items.length]?.focus();
  };

  const onMenuKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      focusItem(1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      focusItem(-1);
    } else if (event.key === "Tab") {
      setMenuOpen(false);
    }
  };

  const toggle = () => {
    if (status === "loading") return;
    setMenuOpen((open) => {
      if (!open) window.requestAnimationFrame(() => focusItem(1));
      return !open;
    });
  };

  const presence = authenticated ? (user?.presence ?? "online") : null;
  const label = authenticated ? user?.displayName || "Profile" : "Profile";

  return (
    <div
      className={`profile-control profile-control--${placement}${menuOpen ? " is-open" : ""}${authenticated ? " is-authenticated" : ""}`}
      ref={controlRef}
    >
      <button
        ref={triggerRef}
        className="profile-control-trigger"
        type="button"
        aria-label={
          authenticated ? `Open profile menu for ${label}` : status === "loading" ? "Checking account" : "Open profile menu"
        }
        aria-haspopup={status !== "loading" ? "menu" : undefined}
        aria-expanded={status !== "loading" ? menuOpen : undefined}
        aria-controls={`profile-menu-${clientId}`}
        disabled={status === "loading"}
        onClick={toggle}
        title={label}
      >
        <span className="profile-control-avatar">
          {user?.avatarUrl ? (
            <img src={user.avatarUrl} alt="" />
          ) : (
            <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="8" r="3.5" />
              <path d="M5.5 20a6.5 6.5 0 0 1 13 0" />
            </svg>
          )}
          {presence && <PresenceIndicator status={presence} size={11} ring className="profile-control-presence" />}
        </span>
        <span className="profile-control-trigger-label">{label}</span>
      </button>
      {status !== "loading" && (
        <div
          id={`profile-menu-${clientId}`}
          ref={menuRef}
          className="profile-control-menu"
          role="menu"
          aria-label={authenticated ? "Profile options" : "Sign-in options"}
          aria-hidden={!menuOpen}
          inert={!menuOpen}
          onKeyDown={onMenuKeyDown}
        >
          {authenticated && user?.customStatus && (
            <p className="profile-control-status" title={user.customStatus}>
              {user.customStatus}
            </p>
          )}
          {entries.map((entry, index) => {
            const style = { "--item-index": index } as CSSProperties;
            const className = `profile-control-item${entry.tone === "danger" ? " profile-control-item--danger" : ""}`;
            return entry.href ? (
              <a key={entry.key} role="menuitem" className={className} style={style} href={entry.href} tabIndex={-1}>
                <MenuIcon name={entry.icon} />
                <span>{entry.label}</span>
              </a>
            ) : (
              <button key={entry.key} role="menuitem" type="button" className={className} style={style} onClick={entry.onSelect} tabIndex={-1}>
                <MenuIcon name={entry.icon} />
                <span>{entry.label}</span>
              </button>
            );
          })}
        </div>
      )}
      {error && (
        <p className="floating-auth-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

export function FloatingAuthButton(props: { clientId: string; appName: string; returnTo?: string }) {
  return <ProfileButton {...props} />;
}
