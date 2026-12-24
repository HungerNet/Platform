import { AccountMenu, HungerNetAuthCallback, PageBoundary } from "@hungernet/auth";
import { Button, EcosystemFooter, GithubIcon, NotFoundState, ScrollToTop, SiteHeader } from "@hungernet/ui";
import { Download as DownloadIcon } from "lucide-react";
import { Link, Route, Routes, useLocation } from "react-router-dom";
import { VigilLockup } from "./Brand";
import { Changelog } from "./pages/Changelog";
import { Compatibility } from "./pages/Compatibility";
import { Download } from "./pages/Download";
import { Features } from "./pages/Features";
import { Home } from "./pages/Home";
import { Install } from "./pages/Install";
import { Privacy } from "./pages/Privacy";
import { REPO_URL } from "./releases";

const NAV = [
  { to: "/features", label: "Features" },
  { to: "/compatibility", label: "Compatibility" },
  { to: "/install", label: "Install" },
  { to: "/privacy", label: "Privacy" },
  { to: "/changelog", label: "Changelog" },
];

export function App() {
  const location = useLocation();
  if (location.pathname === "/auth/callback") return <HungerNetAuthCallback clientId="vigilclient" />;

  return (
    <div className="hn-site vg-site">
      <SiteHeader
        brand={<VigilLockup />}
        brandLabel="Vigil home"
        nav={NAV}
        actions={
          <>
            <Button asChild size="sm" variant="ghost" className="vg-header-github">
              <a href={REPO_URL} aria-label="Vigil on GitHub">
                <GithubIcon size={16} />
              </a>
            </Button>
            <span className="vg-header-download">
              <Button asChild size="sm" variant="primary" leadingIcon={<DownloadIcon />}>
                <Link to="/download">Download</Link>
              </Button>
            </span>
            <AccountMenu clientId="vigilclient" appName="Vigil" compact />
          </>
        }
        mobileFooter={
          <>
            <Button asChild size="lg" variant="primary" leadingIcon={<DownloadIcon />}>
              <Link to="/download">Download</Link>
            </Button>
            <Button asChild size="lg" variant="secondary" leadingIcon={<GithubIcon size={16} />}>
              <a href={REPO_URL}>Source on GitHub</a>
            </Button>
          </>
        }
      />
      <ScrollToTop />
      <main id="main" className="hn-site-main">
        <PageBoundary>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/features" element={<Features />} />
            <Route path="/compatibility" element={<Compatibility />} />
            <Route path="/privacy" element={<Privacy />} />
            <Route path="/download" element={<Download />} />
            <Route path="/install" element={<Install />} />
            <Route path="/changelog" element={<Changelog />} />
            <Route path="*" element={<NotFoundState homeLabel="Back to Vigil" />} />
          </Routes>
        </PageBoundary>
      </main>
      <EcosystemFooter
        current="vigilclient"
        note={
          <>
            Vigil is free and open source · <a href={REPO_URL}>Source on GitHub</a> · Not affiliated with Hypixel, Mojang,
            Lunar Client or any mod loader.
          </>
        }
      />
    </div>
  );
}
