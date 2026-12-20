import { AccountMenu, HungerNetAuthCallback } from "@hungernet/auth";
import { EcosystemFooter, GithubIcon, ModrinthIcon, NotFoundState, ScrollToTop, SiteHeader, YoutubeIcon } from "@hungernet/ui";
import { Route, Routes, useLocation } from "react-router-dom";
import { SOCIALS } from "./data";
import { About } from "./pages/About";
import { Contact } from "./pages/Contact";
import { Home } from "./pages/Home";
import { Projects } from "./pages/Projects";

const NAV = [
  { to: "/", label: "Home", end: true },
  { to: "/projects", label: "Work" },
  { to: "/about", label: "About" },
  { to: "/contact", label: "Contact" },
];

export function App() {
  const location = useLocation();
  if (location.pathname === "/auth/callback") return <HungerNetAuthCallback clientId="ifamished" />;

  return (
    <div className="hn-site if-site">
      <SiteHeader
        brand={
          <span className="if-brand">
            iFamished<span aria-hidden="true">.</span>
          </span>
        }
        brandLabel="iFamished home"
        nav={NAV}
        actions={<AccountMenu clientId="ifamished" appName="iFamished" compact />}
      />
      <ScrollToTop />
      <main id="main" className="hn-site-main">
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/projects" element={<Projects />} />
          <Route path="/about" element={<About />} />
          <Route path="/contact" element={<Contact />} />
          <Route path="*" element={<NotFoundState homeLabel="Back to iFamished" />} />
        </Routes>
      </main>
      <EcosystemFooter
        current="ifamished"
        note={
          <span className="if-footer-links">
            <a href={SOCIALS.github} aria-label="GitHub">
              <GithubIcon size={14} />
            </a>
            <a href={SOCIALS.modrinth} aria-label="Modrinth">
              <ModrinthIcon size={14} />
            </a>
            <a href={SOCIALS.youtube} aria-label="YouTube">
              <YoutubeIcon size={14} />
            </a>
            © {new Date().getFullYear()} iFamished
          </span>
        }
      />
    </div>
  );
}
