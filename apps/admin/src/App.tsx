import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { Footer, GlassCard, Navbar, ScrollToTop } from "@hungernet/ui/components";
import {
  canAccessAdmin,
  FloatingAuthButton,
  HungerNetAuthButtons,
  HungerNetAuthCallback,
  useAuth,
} from "@hungernet/auth";

import { UserListPage } from "./pages/UserListPage";
import { UserDetailPage } from "./pages/UserDetailPage";
import { RolesPage } from "./pages/RolesPage";
import { AuditPage } from "./pages/AuditPage";
import { SSOSettingsPage } from "./pages/SSOSettingsPage";
import { ProjectsPage } from "./pages/ProjectsPage";

/** Navigation entries, each shown only to operators holding the matching node. */
const sections = [
  { to: "/users", label: "Users", permission: "admin.users.read" },
  { to: "/projects", label: "Projects", permission: "admin.projects.manage" },
  { to: "/roles", label: "Roles", permission: "admin.roles.manage" },
  { to: "/audit", label: "Audit", permission: "admin.audit.read" },
  { to: "/sso", label: "SSO", permission: "admin.sso.manage" },
];

function AdminShell() {
  const { user } = useAuth();
  const displayName = user?.displayName ?? "Operator";
  const permissions = new Set(user?.permissions ?? []);
  const navItems = sections.filter((section) => permissions.has(section.permission));
  const home = navItems[0]?.to ?? "/";

  return (
    <>
      <Navbar brand="HungerNet Admin" brandDotColor="#c6283d" navItems={navItems} />
      <ScrollToTop />
      <main className="container page">
        <header className="page-header">
          <div className="section-label">Admin</div>
          <h1>Platform management</h1>
          <p>Signed in as {displayName}. Manage users, projects, roles, and platform activity.</p>
        </header>
        <Routes>
          {permissions.has("admin.users.read") && <Route path="/users" element={<UserListPage />} />}
          {permissions.has("admin.users.read") && <Route path="/users/:id" element={<UserDetailPage />} />}
          {permissions.has("admin.projects.manage") && <Route path="/projects/*" element={<ProjectsPage />} />}
          {permissions.has("admin.roles.manage") && <Route path="/roles" element={<RolesPage />} />}
          {permissions.has("admin.audit.read") && <Route path="/audit" element={<AuditPage />} />}
          {permissions.has("admin.sso.manage") && <Route path="/sso" element={<SSOSettingsPage />} />}
          <Route
            path="*"
            element={
              navItems.length > 0 ? (
                <Navigate to={home} replace />
              ) : (
                <p className="muted">Your account can open the admin app but has no admin sections assigned.</p>
              )
            }
          />
        </Routes>
      </main>
      <Footer brand="HungerNet Admin" socials={[]} footerNote={`© ${new Date().getFullYear()} HungerNet`} />
      <FloatingAuthButton clientId="admin" appName="HungerNet Admin" />
    </>
  );
}

export function App() {
  const { status, user } = useAuth();
  const location = useLocation();

  if (location.pathname === "/auth/callback") {
    return <HungerNetAuthCallback clientId="admin" />;
  }

  if (status === "loading") {
    return (
      <main className="private-auth-page">
        <GlassCard style={{ maxWidth: "36rem", padding: "2rem", marginInline: "auto" }}>
          <p>Loading admin session…</p>
        </GlassCard>
      </main>
    );
  }

  if (!user) {
    return (
      <main className="private-auth-page admin-auth-stage">
        <GlassCard className="private-admin-card">
          <div className="private-auth-mark" aria-hidden="true">H</div>
          <div className="section-label">Restricted workspace</div>
          <h1>HungerNet Admin</h1>
          <p className="private-auth-description">Sign in with an authorized HungerNet account to manage the platform.</p>
          <HungerNetAuthButtons clientId="admin" appName="HungerNet Admin" />
          <p className="private-auth-note">Admin access is required to continue.</p>
        </GlassCard>
      </main>
    );
  }

  if (!canAccessAdmin(user)) {
    return (
      <main className="private-auth-page">
        <GlassCard style={{ maxWidth: "36rem", padding: "2rem", marginInline: "auto" }}>
          <div className="section-label">Restricted</div>
          <h2>Admin access required</h2>
          <p className="muted">Your account does not have permission to open this dashboard.</p>
        </GlassCard>
        <FloatingAuthButton clientId="admin" appName="HungerNet Admin" />
      </main>
    );
  }

  return <AdminShell />;
}
