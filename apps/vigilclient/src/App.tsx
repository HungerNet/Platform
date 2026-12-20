import { Button, EcosystemFooter, GithubIcon, NotFoundState, ScrollToTop, SiteHeader } from "@hungernet/ui";
import { Download as DownloadIcon } from "lucide-react";
import { Link, Route, Routes } from "react-router-dom";
import { VigilLockup } from "./Brand";
import { Changelog } from "./pages/Changelog";
import { Download } from "./pages/Download";
import { Features } from "./pages/Features";
import { Home } from "./pages/Home";
import { Install } from "./pages/Install";
import { Privacy } from "./pages/Privacy";
import { REPO_URL } from "./releases";

const NAV = [
  { to: "/features", label: "Features" },
  { to: "/privacy", label: "Privacy & trust" },
  { to: "/install", label: "Install" },
  { to: "/changelog", label: "Changelog" },
];

export function App() {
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
            <Button asChild size="sm" variant="primary" leadingIcon={<DownloadIcon />}>
              <Link to="/download">Download</Link>
            </Button>
          </>
        }
      />
      <ScrollToTop />
      <main id="main" className="hn-site-main">
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/features" element={<Features />} />
          <Route path="/privacy" element={<Privacy />} />
          <Route path="/download" element={<Download />} />
          <Route path="/install" element={<Install />} />
          <Route path="/changelog" element={<Changelog />} />
          <Route path="*" element={<NotFoundState homeLabel="Back to Vigil" />} />
        </Routes>
      </main>
      <EcosystemFooter
        current="vigilclient"
        note={
          <>
            Vigil is free and open source · <a href={REPO_URL}>Source on GitHub</a> · Not affiliated with Hypixel, Lunar Client or
            Mojang.
          </>
        }
      />
    </div>
  );
}
