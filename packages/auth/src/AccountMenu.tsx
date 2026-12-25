import { adminUrl, hubUrl, profileUrl, settingsUrl } from "@hungernet/api-client";
import {
  Avatar,
  Button,
  Menu,
  MenuGroup,
  MenuItem,
  MenuSeparator,
  PresenceIndicator,
  Skeleton,
  useToast,
} from "@hungernet/ui";
import { ChevronDown, FolderKanban, LogIn, LogOut, RefreshCw, Settings, Shield, User as UserIcon } from "lucide-react";
import type { ReactNode } from "react";
import { canAccessAdmin, useAuth } from "./AuthProvider";
import { beginAuthorization, resolveAccountBaseUrl } from "./authorization";

export interface AccountMenuProps {
  /** OAuth client id of the current app. Omit in the Account app (session sign-in). */
  clientId?: string;
  /** App name shown on the Account sign-in screen. */
  appName?: string;
  /** Override sign-in (e.g. Account navigates to its own /signin). */
  onSignIn?: () => void;
  /** Avatar-only trigger. */
  compact?: boolean;
  /** Show the presence dot on the avatar (platform apps). */
  showPresence?: boolean;
  /** Extra items inserted before "Sign out". */
  children?: ReactNode;
  signInLabel?: string;
}

/**
 * The account control that lives in every app header (replaces the floating profile bubble).
 *
 * Signed out: a "Sign in" button that starts the PKCE flow through Account.
 * Signed in: avatar + name; menu with Profile, Your projects, Account settings, Admin (only
 * with `admin.access`) and Sign out. Links resolve per deployment mode.
 */
export function AccountMenu({
  clientId,
  appName = "HungerNet",
  onSignIn,
  compact,
  showPresence,
  children,
  signInLabel = "Sign in",
}: AccountMenuProps) {
  const { status, unreachable, user, refresh, signOut } = useAuth();
  const toast = useToast();

  if (unreachable) {
    return (
      <Button
        variant="secondary"
        leadingIcon={<RefreshCw />}
        title="Your account can't be reached right now"
        onClick={() => void refresh()}
      >
        Reconnect
      </Button>
    );
  }

  if (status === "loading") {
    return <Skeleton width={compact ? 36 : 120} height={36} radius={999} aria-label="Checking account" />;
  }

  if (status !== "authenticated" || !user) {
    const signIn = () => {
      if (onSignIn) return onSignIn();
      if (!clientId) return window.location.assign(settingsUrl("signin"));
      void beginAuthorization(clientId, appName, resolveAccountBaseUrl()).catch(() =>
        toast.error("Sign-in couldn't start", "This browser blocked the secure sign-in request."),
      );
    };
    return (
      <Button variant="secondary" leadingIcon={<LogIn />} onClick={signIn}>
        {signInLabel}
      </Button>
    );
  }

  const presence = user.presence ?? "online";
  return (
    <Menu
      minWidth="16rem"
      trigger={
        <button
          type="button"
          className={`hn-account-trigger${compact ? " hn-account-trigger--compact" : ""}`}
          aria-label={`Account menu for ${user.displayName}`}
        >
          <span style={{ position: "relative", display: "inline-flex" }}>
            <Avatar src={user.avatarUrl} name={user.displayName} size={28} />
            {showPresence && (
              <PresenceIndicator
                status={presence}
                size={10}
                ring
                style={{ position: "absolute", right: -2, bottom: -2 }}
              />
            )}
          </span>
          {!compact && (
            <>
              <span className="hn-account-trigger-name">{user.displayName}</span>
              <ChevronDown />
            </>
          )}
        </button>
      }
    >
      <MenuGroup>
        <div className="hn-account-identity">
          <Avatar src={user.avatarUrl} name={user.displayName} size={36} />
          <div className="hn-account-identity-text">
            <span>{user.displayName}</span>
            <span>@{user.username}</span>
          </div>
        </div>
      </MenuGroup>
      <MenuSeparator />
      <MenuItem asChild>
        <a href={profileUrl(user.username)}>
          <UserIcon />
          <span>Your profile</span>
        </a>
      </MenuItem>
      <MenuItem asChild>
        <a href={hubUrl("/me/projects")}>
          <FolderKanban />
          <span>Your projects</span>
        </a>
      </MenuItem>
      <MenuItem asChild>
        <a href={settingsUrl("profile")}>
          <Settings />
          <span>Account settings</span>
        </a>
      </MenuItem>
      {canAccessAdmin(user) && (
        <MenuItem asChild>
          <a href={adminUrl()}>
            <Shield />
            <span>Admin</span>
          </a>
        </MenuItem>
      )}
      {children}
      <MenuSeparator />
      <MenuItem icon={<LogOut />} onSelect={() => void signOut()}>
        Sign out
      </MenuItem>
    </Menu>
  );
}
