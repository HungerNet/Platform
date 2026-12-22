import { AccountMenu, HungerNetAuthCallback, PageBoundary } from "@hungernet/auth";
import { Button, EcosystemFooter, GithubIcon, ModrinthIcon, NotFoundState, ScrollToTop, SiteHeader, YoutubeIcon } from "@hungernet/ui";
import { Mail } from "lucide-react";
import { Link, Route, Routes, useLocation } from "react-router-dom";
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

function Brand() {
  return (
    <span className="if-brand">
      <img src="/images/profile.png" alt="" width={28} height={28} className="if-brand-logo" />
      <span className="if-brand-name">
        iFamished<span aria-hidden="true">.</span>
      </span>
    </span>
  );
}

function ContactButton({ size = "sm" }: { size?: "sm" | "lg" }) {
  return (
    <Button asChild size={size} variant="primary" leadingIcon={<Mail />}>
      <Link to="/contact">Get in touch</Link>
    </Button>
  );
}

export function App() {
  const location = useLocation();
  if (location.pathname === "/auth/callback") return <HungerNetAuthCallback clientId="ifamished" />;

  return (
    <div className="hn-site if-site">
      <SiteHeader
        brand={<Brand />}
        brandLabel="iFamished home"
        nav={NAV}
        actions={
          <>
            <span className="if-header-cta">
              <ContactButton />
            </span>
            <AccountMenu clientId="ifamished" appName="iFamished" compact />
          </>
        }
        mobileFooter={<ContactButton size="lg" />}
      />
      <ScrollToTop />
      <main id="main" className="hn-site-main">
        <PageBoundary>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/projects" element={<Projects />} />
            <Route path="/about" element={<About />} />
            <Route path="/contact" element={<Contact />} />
            <Route path="*" element={<NotFoundState homeLabel="Back to iFamished" />} />
          </Routes>
        </PageBoundary>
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
