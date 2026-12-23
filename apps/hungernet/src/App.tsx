import { AccountMenu, HungerNetAuthCallback, NotificationBell, PageBoundary, useAuth } from "@hungernet/auth";
import { Button, EcosystemFooter, HungerNetLogo, Moved, NotFoundState, ScrollToTop, SiteHeader, ThemeToggle } from "@hungernet/ui";
import { Plus } from "lucide-react";
import { Link, Route, Routes, useLocation } from "react-router-dom";
import { canCreateProjects } from "./lib";
import { FollowingFeed } from "./pages/Activity";
import { Directory } from "./pages/Directory";
import { Home } from "./pages/Home";
import { Hosting } from "./pages/Hosting";
import { PrivacyPolicy, TermsOfService } from "./pages/Legal";
import { MyProjects } from "./pages/MyProjects";
import { Notifications } from "./pages/Notifications";
import { ProjectEditorPage } from "./pages/ProjectEditor";
import { ProjectPage } from "./pages/ProjectPage";
import { Tools } from "./pages/Tools";
import { EmailGuide } from "./pages/tools/EmailGuide";
import { MotdEditor } from "./pages/tools/MotdEditor";
import { NetherPortal } from "./pages/tools/NetherPortal";
import { ServerIcon } from "./pages/tools/ServerIcon";
import { ServerProperties } from "./pages/tools/ServerProperties";
import { ServerStatus } from "./pages/tools/ServerStatus";
import { SrvGenerator } from "./pages/tools/SrvGenerator";
import { StartScript } from "./pages/tools/StartScript";
import { MyTeams, TeamPage, TeamSettings } from "./pages/Teams";
import { UserProfile } from "./pages/UserProfile";

const NAV = [
  { to: "/projects", label: "Projects", also: "/project/*" },
  { to: "/tools", label: "Tools" },
];

/** Official projects, and personal ones below their team or owner (`projectPath`). */
const PROJECT_PATHS = ["/project/:slug", "/team/:team/:slug", "/user/:username/:slug"];

export function App() {
  const location = useLocation();
  const { user } = useAuth();
  if (location.pathname === "/auth/callback") return <HungerNetAuthCallback clientId="hungernet" />;

  return (
    <>
      <SiteHeader
        brand={<HungerNetLogo size={16} />}
        brandLabel="HungerNet home"
        nav={user ? [...NAV, { to: "/feed", label: "Following" }] : NAV}
        actions={
          <>
            {canCreateProjects(user) && (
              <Button asChild variant="ghost" leadingIcon={<Plus />} className="hub-new-button">
                <Link to="/new">New project</Link>
              </Button>
            )}
            <ThemeToggle />
            <NotificationBell />
            <AccountMenu clientId="hungernet" appName="HungerNet" showPresence />
          </>
        }
        mobileFooter={
          canCreateProjects(user) ? (
            <Button asChild size="lg" variant="primary" leadingIcon={<Plus />}>
              <Link to="/new">New project</Link>
            </Button>
          ) : undefined
        }
      />
      <ScrollToTop />
      <main id="main" className="hub-main">
        <PageBoundary>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/projects" element={<Directory />} />
            {PROJECT_PATHS.flatMap((path) => [
              <Route key={path} path={path} element={<ProjectPage section="overview" />} />,
              <Route key={`${path}/gallery`} path={`${path}/gallery`} element={<ProjectPage section="gallery" />} />,
              <Route key={`${path}/releases`} path={`${path}/releases`} element={<ProjectPage section="releases" />} />,
              <Route key={`${path}/release`} path={`${path}/releases/:version`} element={<ProjectPage section="release" />} />,
            ])}
            <Route path="/project/:slug/edit" element={<ProjectEditorPage />} />
            <Route path="/p/*" element={<Moved from="/p" to="/project" />} />
            <Route path="/new" element={<ProjectEditorPage />} />
            <Route path="/feed" element={<FollowingFeed />} />
            <Route path="/notifications" element={<Notifications />} />
            <Route path="/me/projects" element={<MyProjects />} />
            <Route path="/me/teams" element={<MyTeams />} />
            <Route path="/team/:slug" element={<TeamPage />} />
            <Route path="/team/:slug/settings" element={<TeamSettings />} />
            <Route path="/user/:username" element={<UserProfile />} />
            <Route path="/tools" element={<Tools />} />
            <Route path="/tools/server-status" element={<ServerStatus />} />
            <Route path="/tools/motd" element={<MotdEditor />} />
            <Route path="/tools/server-properties" element={<ServerProperties />} />
            <Route path="/tools/start-script" element={<StartScript />} />
            <Route path="/tools/server-icon" element={<ServerIcon />} />
            <Route path="/tools/nether-portal" element={<NetherPortal />} />
            <Route path="/tools/srv-generator" element={<SrvGenerator />} />
            <Route path="/tools/email" element={<EmailGuide />} />
            <Route path="/hosting" element={<Hosting />} />
            <Route path="/privacy" element={<PrivacyPolicy />} />
            <Route path="/terms" element={<TermsOfService />} />
            <Route path="*" element={<NotFoundState homeLabel="Back to HungerNet" />} />
          </Routes>
        </PageBoundary>
      </main>
      <EcosystemFooter
        current="hungernet"
        note={
          <span className="hn-cluster" style={{ gap: "var(--space-4)" }}>
            <Link to="/hosting">Server hosting</Link>
            <a href="https://discord.gg/KQHZcWMFtf">Discord</a>
          </span>
        }
      />
    </>
  );
}
