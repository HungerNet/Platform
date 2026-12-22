import { AccountMenu, HungerNetAuthCallback, PageBoundary } from "@hungernet/auth";
import { Button, DiscordIcon, EcosystemFooter, GithubIcon, ModrinthIcon, NotFoundState, ScrollToTop, SiteHeader } from "@hungernet/ui";
import { Download as DownloadIcon } from "lucide-react";
import { Link, Route, Routes, useLocation } from "react-router-dom";
import { Download } from "./pages/Download";
import { DownloadVersion } from "./pages/DownloadVersion";
import { Features } from "./pages/Features";
import { Help } from "./pages/Help";
import { Home } from "./pages/Home";
import { Install } from "./pages/Install";
import { DISCORD_URL, GITHUB_URL, MODRINTH_URL } from "./project";

const NAV = [
  { to: "/", label: "Home", end: true },
  { to: "/features", label: "Features" },
  { to: "/download", label: "Download" },
  { to: "/install", label: "Install" },
  { to: "/help", label: "Help" },
];

function Brand() {
  return (
    <span className="off-brand">
      <img src="/brand/optifineforfabric.png" alt="" width={28} height={28} className="off-brand-logo" />
      OptiFine for Fabric
    </span>
  );
}

export function App() {
  const location = useLocation();
  if (location.pathname === "/auth/callback") return <HungerNetAuthCallback clientId="optifineforfabric" />;

  return (
    <div className="hn-site off-site">
      <SiteHeader
        brand={<Brand />}
        brandLabel="OptiFine for Fabric home"
        nav={NAV}
        actions={
          <>
            <Button asChild size="sm" variant="primary" leadingIcon={<DownloadIcon />} className="off-header-download">
              <Link to="/download">Download</Link>
            </Button>
            <AccountMenu clientId="optifineforfabric" appName="OptiFine for Fabric" compact />
          </>
        }
        mobileFooter={
          <Button asChild size="lg" variant="primary" leadingIcon={<DownloadIcon />}>
            <Link to="/download">Download</Link>
          </Button>
        }
      />
      <ScrollToTop />
      <main id="main" className="hn-site-main">
        <PageBoundary>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/features" element={<Features />} />
            <Route path="/download" element={<Download />} />
            <Route path="/download/:version" element={<DownloadVersion />} />
            <Route path="/install" element={<Install />} />
            <Route path="/help" element={<Help />} />
            <Route path="*" element={<NotFoundState homeLabel="Back to OptiFine for Fabric" />} />
          </Routes>
        </PageBoundary>
      </main>
      <EcosystemFooter
        current="optifineforfabric"
        note={
          <span className="off-footer-links">
            <a href={MODRINTH_URL} aria-label="Modrinth">
              <ModrinthIcon size={14} />
            </a>
            <a href={GITHUB_URL} aria-label="GitHub">
              <GithubIcon size={14} />
            </a>
            <a href={DISCORD_URL} aria-label="Discord">
              <DiscordIcon size={14} />
            </a>
            Not affiliated with Mojang or OptiFine.
          </span>
        }
      />
    </div>
  );
}
