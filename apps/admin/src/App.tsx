import { hubUrl, settingsUrl } from "@hungernet/api-client";
import { AccountMenu, beginAuthorization, canAccessAdmin, HungerNetAuthCallback, NotificationBell, PageBoundary, resolveAccountBaseUrl, Unreachable, useAuth } from "@hungernet/auth";
import {
  AppShell,
  Button,
  HungerNetLogo,
  HungerNetMark,
  LoadingState,
  NotFoundState,
  ScrollToTop,
  ThemeToggle,
  type SidebarSection,
} from "@hungernet/ui";
import {
  ArrowUpRight,
  Award,
  Bug,
  DatabaseBackup,
  Flag,
  FolderKanban,
  Gamepad2,
  KeyRound,
  LayoutDashboard,
  LogIn,
  Mail,
  ScrollText,
  ShieldCheck,
  Users,
} from "lucide-react";
import type { ReactNode } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { useHasPermission } from "./lib";
import { AuditPage } from "./pages/AuditPage";
import { BackupsPage } from "./pages/BackupsPage";
import { BadgesPage } from "./pages/BadgesPage";
import { EmailPage } from "./pages/email/EmailPage";
import { ErrorDetailPage, ErrorsPage } from "./pages/ErrorsPage";
import { HungerSmpPage, HUNGERSMP_PERMISSIONS } from "./pages/hungersmp/HungerSmpPage";
import { OverviewPage } from "./pages/OverviewPage";
import { ProjectsPage } from "./pages/ProjectsPage";
import { RolesPage } from "./pages/RolesPage";
import { SignInProvidersPage } from "./pages/SignInProvidersPage";
import { UserDetailPage } from "./pages/UserDetailPage";
import { UserReportsPage } from "./pages/UserReportsPage";
import { UsersPage } from "./pages/UsersPage";

function AdminShell() {
  const can = useHasPermission();
  const sections: SidebarSection[] = [
    { items: [{ to: "/", end: true, label: "Overview", icon: <LayoutDashboard /> }] },
    {
      label: "People",
      items: [
        ...(can("admin.users.read") ? [{ to: "/users", label: "Users", icon: <Users /> }] : []),
        ...(can("admin.users.read") ? [{ to: "/roles", label: "Roles & permissions", icon: <ShieldCheck /> }] : []),
        ...(can("admin.badges.manage") ? [{ to: "/badges", label: "Badges", icon: <Award /> }] : []),
        ...(can("admin.users.update") ? [{ to: "/users/reports", label: "Profile reports", icon: <Flag /> }] : []),
      ],
    },
    {
      label: "Content",
      items: [
        ...(can("admin.projects.manage") ? [{ to: "/projects", label: "Projects", icon: <FolderKanban /> }] : []),
        ...(HUNGERSMP_PERMISSIONS.some(can) ? [{ to: "/hungersmp", label: "Hunger SMP", icon: <Gamepad2 /> }] : []),
      ],
    },
    {
      label: "Platform",
      items: [
        ...(can("admin.email.read") ? [{ to: "/email", label: "Email", icon: <Mail /> }] : []),
        ...(can("admin.errors.manage") ? [{ to: "/errors", label: "Errors", icon: <Bug /> }] : []),
        ...(can("admin.backups.manage") ? [{ to: "/backups", label: "Backups", icon: <DatabaseBackup /> }] : []),
      ],
    },
    {
      label: "Security",
      items: [
        ...(can("admin.audit.read") ? [{ to: "/audit", label: "Audit log", icon: <ScrollText /> }] : []),
        ...(can("admin.sso.manage") ? [{ to: "/sign-in", label: "Sign-in providers", icon: <KeyRound /> }] : []),
      ],
    },
  ].filter((section) => section.items.length > 0);

  return (
    <AppShell
      brand={<HungerNetLogo size={15} suffix="Admin" />}
      sections={sections}
      topbarActions={
        <>
          <ThemeToggle />
          <NotificationBell />
          <AccountMenu clientId="admin" appName="HungerNet Admin" compact />
        </>
      }
      sidebarFooter={
        <div className="hn-sidebar-section">
          <a className="hn-sidebar-link" href={hubUrl("/")}>
            <ArrowUpRight />
            <span>hungernet.dev</span>
          </a>
          <a className="hn-sidebar-link" href={settingsUrl("profile")}>
            <ArrowUpRight />
            <span>Your account</span>
          </a>
          <div className="hn-sidebar-legal">
            <a href={hubUrl("/privacy")}>Privacy</a>
            <a href={hubUrl("/terms")}>Terms</a>
          </div>
        </div>
      }
    >
      <ScrollToTop />
      <PageBoundary>
        <Routes>
          <Route path="/" element={<OverviewPage />} />
          {can("admin.users.read") && <Route path="/users" element={<UsersPage />} />}
          {can("admin.users.update") && <Route path="/users/reports" element={<UserReportsPage />} />}
          {can("admin.users.read") && <Route path="/users/:id/*" element={<UserDetailPage />} />}
          {can("admin.users.read") && <Route path="/roles" element={<RolesPage />} />}
          {can("admin.badges.manage") && <Route path="/badges" element={<BadgesPage />} />}
          {can("admin.projects.manage") && <Route path="/projects/*" element={<ProjectsPage />} />}
          {HUNGERSMP_PERMISSIONS.some(can) && <Route path="/hungersmp/*" element={<HungerSmpPage />} />}
          <Route path="/minecraft" element={<Navigate to="/hungersmp" replace />} />
          {can("admin.email.read") && <Route path="/email/*" element={<EmailPage />} />}
          {can("admin.errors.manage") && <Route path="/errors" element={<ErrorsPage />} />}
          {can("admin.errors.manage") && <Route path="/errors/:id" element={<ErrorDetailPage />} />}
          {can("admin.backups.manage") && <Route path="/backups" element={<BackupsPage />} />}
          {can("admin.audit.read") && <Route path="/audit" element={<AuditPage />} />}
          {can("admin.sso.manage") && <Route path="/sign-in" element={<SignInProvidersPage />} />}
          {can("admin.sso.manage") && <Route path="/sso" element={<SignInProvidersPage />} />}
          <Route path="*" element={<NotFoundState title="Not found or not permitted" homeLabel="Back to overview" />} />
        </Routes>
      </PageBoundary>
    </AppShell>
  );
}

function Gate({ title, description, action }: { title: string; description: string; action?: ReactNode }) {
  return (
    <main id="main" className="admin-gate">
      <div className="admin-gate-card">
        <HungerNetMark size={40} variant="ember" />
        <div className="hn-stack" style={{ gap: "var(--space-2)", alignItems: "center" }}>
          <h1>{title}</h1>
          <p className="hn-muted">{description}</p>
        </div>
        {action}
      </div>
    </main>
  );
}

export function App() {
  const { status, unreachable, user } = useAuth();
  const location = useLocation();

  if (location.pathname === "/auth/callback") return <HungerNetAuthCallback clientId="admin" />;
  if (unreachable) return <Unreachable page />;
  if (status === "loading") return <LoadingState page label="Loading admin session…" />;

  if (!user) {
    return (
      <Gate
        title="HungerNet Admin"
        description="Sign in with an authorized HungerNet account to continue."
        action={
          <Button
            variant="primary"
            size="lg"
            leadingIcon={<LogIn />}
            onClick={() => void beginAuthorization("admin", "HungerNet Admin", resolveAccountBaseUrl())}
          >
            Sign in with HungerNet
          </Button>
        }
      />
    );
  }

  if (!canAccessAdmin(user)) {
    return (
      <Gate
        title="Admin access required"
        description={`@${user.username} doesn't have permission to open the admin app.`}
        action={
          <div className="hn-cluster" style={{ justifyContent: "center" }}>
            <Button asChild>
              <a href={hubUrl("/")}>Go to hungernet.dev</a>
            </Button>
            <AccountMenu clientId="admin" appName="HungerNet Admin" />
          </div>
        }
      />
    );
  }

  return <AdminShell />;
}
