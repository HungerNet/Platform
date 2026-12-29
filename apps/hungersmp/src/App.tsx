import { AccountMenu, HungerNetAuthCallback, PageBoundary } from "@hungernet/auth";
import { Button, DiscordIcon, EcosystemFooter, Moved, NotFoundState, ScrollToTop, SiteHeader } from "@hungernet/ui";
import { Route, Routes, useLocation } from "react-router-dom";
import { CopyIpButton } from "./components/CopyIp";
import { PlayerMenuItem } from "./components/PlayerMenuItem";
import { DISCORD_URL } from "./server";
import { Api } from "./pages/api/Api";
import { Guide } from "./pages/api/Guide";
import { Faq } from "./pages/Faq";
import { FeastAndFamine, FeastAndFamineDev } from "./pages/FeastAndFamine";
import { Home } from "./pages/Home";
import { Info } from "./pages/Info";
import { Leaderboards } from "./pages/Leaderboards";
import { Player } from "./pages/Player";
import { Players } from "./pages/Players";
import { Rules } from "./pages/Rules";
import { UserPlayer } from "./pages/UserPlayer";

/** What the server is, who plays there, then help and tools. The logo leads home. */
const NAV = [
  { to: "/info", label: "Info" },
  { to: "/feast-and-famine", label: "Feast & Famine", end: true },
  { to: "/feast-and-famine/dev", label: "F&F (Dev)" },
  { to: "/players", label: "Players", also: "/player/:name" },
  { to: "/leaderboards", label: "Leaderboards" },
  { to: "/rules", label: "Rules" },
  { to: "/faq", label: "FAQ" },
  { to: "/api", label: "API" },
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
            <Route path="/feast-and-famine" element={<FeastAndFamine />} />
            <Route path="/feast-and-famine/dev" element={<FeastAndFamineDev />} />
            <Route path="/players" element={<Players />} />
            <Route path="/player/:name" element={<Player />} />
            <Route path="/players/:name" element={<Moved from="/players" to="/player" />} />
            <Route path="/user/:username" element={<UserPlayer />} />
            <Route path="/leaderboards" element={<Leaderboards />} />
            <Route path="/rules" element={<Rules />} />
            <Route path="/faq" element={<Faq />} />
            <Route path="/api" element={<Api />} />
            <Route path="/api/first-script" element={<Guide path="/api/first-script" />} />
            <Route path="/api/status-page" element={<Guide path="/api/status-page" />} />
            <Route path="/api/live-events" element={<Guide path="/api/live-events" />} />
            <Route path="/api/discord-bot" element={<Guide path="/api/discord-bot" />} />
            <Route path="/api/handling-errors" element={<Guide path="/api/handling-errors" />} />
            <Route path="/api/without-python" element={<Guide path="/api/without-python" />} />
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
