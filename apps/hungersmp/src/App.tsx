import { AccountMenu, HungerNetAuthCallback, PageBoundary } from "@hungernet/auth";
import { Button, DiscordIcon, EcosystemFooter, Moved, NotFoundState, ScrollToTop, SiteHeader } from "@hungernet/ui";
import { Route, Routes, useLocation } from "react-router-dom";
import { CopyIpButton } from "./components/CopyIp";
import { PlayerMenuItem } from "./components/PlayerMenuItem";
import { DISCORD_URL } from "./server";
import { Faq } from "./pages/Faq";
import { Home } from "./pages/Home";
import { Info } from "./pages/Info";
import { Leaderboards } from "./pages/Leaderboards";
import { Player } from "./pages/Player";
import { Players } from "./pages/Players";
import { Rules } from "./pages/Rules";
import { UserPlayer } from "./pages/UserPlayer";

const NAV = [
  { to: "/", label: "Home", end: true },
  { to: "/info", label: "Info" },
  { to: "/players", label: "Players", also: "/player/:name" },
  { to: "/leaderboards", label: "Leaderboards" },
  { to: "/rules", label: "Rules" },
  { to: "/faq", label: "FAQ" },
];

function Brand() {
  return (
    <span className="smp-brand">
      <img src="/brand/hunger-smp.png" alt="" width={30} height={30} className="smp-brand-logo" />
      Hunger SMP
    </span>
  );
}

export function App() {
  const location = useLocation();
  if (location.pathname === "/auth/callback") return <HungerNetAuthCallback clientId="hungersmp" />;

  return (
    <div className="hn-site smp-site">
      <SiteHeader
        brand={<Brand />}
        brandLabel="Hunger SMP home"
        nav={NAV}
        actions={
          <>
            <span className="smp-header-copy">
              <CopyIpButton size="sm" />
            </span>
            <AccountMenu clientId="hungersmp" appName="Hunger SMP" compact>
              <PlayerMenuItem />
            </AccountMenu>
          </>
        }
        mobileFooter={
          <>
            <CopyIpButton size="lg" />
            <Button asChild size="lg" variant="secondary" leadingIcon={<DiscordIcon size={16} />}>
              <a href={DISCORD_URL}>Join the Discord</a>
            </Button>
          </>
        }
      />
      <ScrollToTop />
      <main id="main" className="hn-site-main">
        <PageBoundary>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/info" element={<Info />} />
            <Route path="/players" element={<Players />} />
            <Route path="/player/:name" element={<Player />} />
            <Route path="/players/:name" element={<Moved from="/players" to="/player" />} />
            <Route path="/user/:username" element={<UserPlayer />} />
            <Route path="/leaderboards" element={<Leaderboards />} />
            <Route path="/rules" element={<Rules />} />
            <Route path="/faq" element={<Faq />} />
            <Route path="*" element={<NotFoundState homeLabel="Back to Hunger SMP" />} />
          </Routes>
        </PageBoundary>
      </main>
      <EcosystemFooter
        current="hungersmp"
        note={
          <>
            <a href={DISCORD_URL} className="smp-footer-discord">
              <DiscordIcon size={14} /> Discord
            </a>
            {" · "}Not affiliated with Mojang or Microsoft.
          </>
        }
      />
    </div>
  );
}
