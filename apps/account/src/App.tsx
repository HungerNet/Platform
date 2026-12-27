import { hubUrl, profileUrl } from "@hungernet/api-client";
import { AccountMenu, NotificationBell, PageBoundary, Unreachable, useAuth } from "@hungernet/auth";
import {
  AppShell,
  HungerNetLogo,
  LoadingState,
  NotFoundState,
  ScrollToTop,
  ThemeToggle,
  type SidebarSection,
} from "@hungernet/ui";
import { AppWindow, ArrowUpRight, Bell, Braces, Fingerprint, Gamepad2, MonitorSmartphone, Palette, UserRound } from "lucide-react";
import { useState, type ComponentType } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { VerifyEmailBanner } from "./components/VerifyEmailBanner";
import { keepLinkCode } from "./linkCode";
import { AppearancePage } from "./pages/AppearancePage";
import { AuthorizePage } from "./pages/AuthorizePage";
import { ConnectedAppsPage } from "./pages/ConnectedAppsPage";
import { HungerApiPage } from "./pages/HungerApiPage";
import { HungerApiRequestPage } from "./pages/HungerApiRequestPage";
import { MinecraftPage } from "./pages/MinecraftPage";
import { NotificationsPage } from "./pages/NotificationsPage";
import { ForgotPasswordPage, ResetPasswordPage } from "./pages/PasswordResetPages";
import { ProfilePage } from "./pages/ProfilePage";
import { SecurityPage } from "./pages/SecurityPage";
import { SessionsPage } from "./pages/SessionsPage";
import { SignInPage } from "./pages/SignInPage";
import { UnsubscribePage } from "./pages/UnsubscribePage";
import { VerifyEmailPage } from "./pages/VerifyEmailPage";

/** Work signed in or out: what emailed links open. */
const PUBLIC_PAGES: Record<string, ComponentType> = {
  "/forgot-password": ForgotPasswordPage,
  "/reset-password": ResetPasswordPage,
  "/verify-email": VerifyEmailPage,
  "/unsubscribe": UnsubscribePage,
};

const SECTIONS: SidebarSection[] = [
  {
    label: "Account",
    items: [
      { to: "/profile", label: "Profile", icon: <UserRound /> },
      { to: "/appearance", label: "Appearance", icon: <Palette /> },
      { to: "/notifications", label: "Notifications", icon: <Bell /> },
      { to: "/minecraft", label: "Minecraft", icon: <Gamepad2 /> },
      { to: "/hungerapi", label: "HungerAPI", icon: <Braces /> },
    ],
  },
  {
    label: "Security",
    items: [
      { to: "/security", label: "Sign-in & security", icon: <Fingerprint /> },
      { to: "/sessions", label: "Sessions & devices", icon: <MonitorSmartphone /> },
      { to: "/apps", label: "Connected apps", icon: <AppWindow /> },
    ],
  },
];

function AccountShell() {
  const { user } = useAuth();
  return (
    <AppShell
      brand={<HungerNetLogo size={15} suffix="Account" />}
      sections={SECTIONS}
      contentWidth="64rem"
      topbarActions={
        <>
          <ThemeToggle />
          <NotificationBell />
          <AccountMenu compact showPresence onSignIn={() => window.location.assign("/signin")} />
        </>
      }
      sidebarFooter={
        <div className="hn-sidebar-section">
          {user && (
            <a className="hn-sidebar-link" href={profileUrl(user.username)}>
              <ArrowUpRight />
              <span>View public profile</span>
            </a>
          )}
          <a className="hn-sidebar-link" href={hubUrl("/")}>
            <ArrowUpRight />
            <span>HungerNet projects</span>
          </a>
          <div className="hn-sidebar-legal">
            <a href={hubUrl("/privacy")}>Privacy</a>
            <a href={hubUrl("/terms")}>Terms</a>
          </div>
        </div>
      }
    >
      <ScrollToTop />
      <VerifyEmailBanner />
      <PageBoundary>
        <Routes>
          <Route path="/" element={<Navigate to="/profile" replace />} />
          <Route path="/profile" element={<ProfilePage />} />
          <Route path="/appearance" element={<AppearancePage />} />
          <Route path="/notifications" element={<NotificationsPage />} />
          <Route path="/minecraft" element={<MinecraftPage />} />
          <Route path="/hungerapi" element={<HungerApiPage />} />
          <Route path="/hungerapi/request" element={<HungerApiRequestPage />} />
          <Route path="/security" element={<SecurityPage />} />
          <Route path="/sessions" element={<SessionsPage />} />
          <Route path="/devices" element={<Navigate to="/sessions" replace />} />
          <Route path="/apps" element={<ConnectedAppsPage />} />
          <Route path="/signin" element={<Navigate to="/profile" replace />} />
          <Route path="/register" element={<Navigate to="/profile" replace />} />
          <Route path="*" element={<NotFoundState homeTo="/profile" homeLabel="Back to settings" />} />
        </Routes>
      </PageBoundary>
    </AppShell>
  );
}

export function App() {
  const { status, unreachable } = useAuth();
  const location = useLocation();
  useState(keepLinkCode); // before a sign-in form can take over the page

  const PublicPage = PUBLIC_PAGES[location.pathname];
  if (PublicPage) return <PublicPage />;
  if (location.pathname === "/authorize") return <AuthorizePage />;
  if (unreachable) return <Unreachable page />;
  if (status === "loading") return <LoadingState page label="Loading your account…" />;
  if (status !== "authenticated") {
    const signInPaths = ["/signin", "/register", "/"];
    const returnPath = signInPaths.includes(location.pathname)
      ? "/profile"
      : `${location.pathname}${location.search}`;
    return <SignInPage returnPath={returnPath} initialMode={location.pathname === "/register" ? "register" : "signin"} />;
  }
  return <AccountShell />;
}
