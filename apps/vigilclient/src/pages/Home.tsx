import { Button, usePageTitle } from "@hungernet/ui";
import { ArrowRight, FileSearch, Gauge, Keyboard, ShieldCheck } from "lucide-react";
import { Link } from "react-router-dom";
import { EditionCard, LatestDownload, Screenshot } from "../components";
import evidence from "../images/evidence.webp";
import hudBriefing from "../images/hud-briefing.webp";
import records from "../images/records.webp";
import { EDITION_IDS, EDITIONS } from "../vigil";
import { PAGES } from "../sitePages";

const PILLARS = [
  {
    icon: <FileSearch />,
    title: "Evidence, not accusations",
    text: "Every detection is backed by recorded evidence: the measured values, the limits they were compared against and the reasoning that connects them.",
  },
  {
    icon: <Gauge />,
    title: "Fifteen checks, one framework",
    text: "From KillAura, Reach and Velocity to Scaffold and Nuker, each with a confidence model and an evidence gate. Newer versions of Minecraft have twelve more, such as Fly and CrystalAura.",
  },
  {
    icon: <ShieldCheck />,
    title: "Private by design",
    text: "No analytics, telemetry, usage tracking or automatic reports. The few requests that Vigil makes are all listed under Privacy & trust, and each can be switched off.",
  },
  {
    icon: <Keyboard />,
    title: "Yours to shape",
    text: "Nine themes and a theme editor, rebindable shortcuts, full keyboard navigation, higher-contrast text and motion settings.",
  },
];

export function Home() {
  usePageTitle(PAGES["/"].title);
  return (
    <>
      <section className="vg-hero">
        <div className="hn-container hn-container--wide hn-hero hn-hero--center hn-hero-enter">
          <span className="hn-hero-eyebrow">For Hypixel, as a program or a mod</span>
          <h1 className="hn-hero-title vg-title">Cheat detection that shows its work.</h1>
          <p className="hn-hero-lede">
            Vigil observes the players around you, measures their behavior against what vanilla Minecraft allows, and reports only what
            it can explain.
          </p>
          <div className="hn-hero-actions">
            <LatestDownload />
          </div>
          <div className="hn-hero-meta">
            <span>Free and open source</span>
            <span>No account in the app</span>
            <span>For Windows, Linux and macOS</span>
          </div>
          <div className="vg-hero-shot">
            <Screenshot eager src={evidence} alt="Vigil's evidence explorer showing a player's observations, expected values and confidence" />
          </div>
        </div>
      </section>

      <section className="hn-band">
        <div className="hn-container hn-container--wide">
          <div className="hn-features" style={{ ["--feature-min" as string]: "15rem" } as React.CSSProperties}>
            {PILLARS.map((pillar) => (
              <article key={pillar.title} className="hn-feature">
                <span className="hn-feature-icon" aria-hidden="true">
                  {pillar.icon}
                </span>
                <h3>{pillar.title}</h3>
                <p>{pillar.text}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="hn-band" aria-labelledby="editions-title">
        <div className="hn-container hn-container--wide">
          <div className="hn-band-head">
            <h2 id="editions-title">Inject it or add it as a mod.</h2>
            <p>Vigil comes in two versions that do the same in the game. Take the one that fits how you play.</p>
          </div>
          <div className="vg-editions">
            {EDITION_IDS.map((edition) => (
              <EditionCard key={edition} edition={edition}>
                <footer className="hn-cluster">
                  <LatestDownload size="sm" editions={[edition]} showMeta={false} />
                  <Button asChild size="sm" variant="ghost">
                    <Link to={`/install?edition=${edition}`} aria-label={`How to install ${EDITIONS[edition].name}`}>
                      How to install
                    </Link>
                  </Button>
                </footer>
              </EditionCard>
            ))}
          </div>
          <p className="vg-editions-note">
            <Button asChild variant="ghost" trailingIcon={<ArrowRight />}>
              <Link to="/compatibility">Look up your version, client and loader</Link>
            </Button>
          </p>
        </div>
      </section>

      <section className="hn-band">
        <div className="hn-container hn-container--wide vg-split">
          <div>
            <span className="hn-eyebrow">In your game</span>
            <h2 className="vg-h2">Focused on the match in front of you.</h2>
            <p className="hn-muted">
              Vigil knows lobbies, queues, matches and post-game. The roster shows the current game first; NPCs, bots and duplicate
              entities never appear or get analyzed. A short match briefing names the players worth knowing about.
            </p>
            <p className="hn-muted">
              Press <kbd className="hn-kbd">Right Shift</kbd> or type <code className="hn-kbd">/vigil</code> to open it.
            </p>
            <div className="hn-cluster">
              <Button asChild variant="ghost" trailingIcon={<ArrowRight />}>
                <Link to="/features">All features</Link>
              </Button>
              <Button asChild variant="ghost" trailingIcon={<ArrowRight />}>
                <Link to="/checks">All checks</Link>
              </Button>
            </div>
          </div>
          <Screenshot src={hudBriefing} alt="An in-game match briefing and detection notifications" />
        </div>
      </section>

      <section className="hn-band">
        <div className="hn-container hn-container--wide vg-split vg-split--reverse">
          <div>
            <span className="hn-eyebrow">Your conclusions</span>
            <h2 className="vg-h2">Records stay yours.</h2>
            <p className="hn-muted">
              Confirm, watch or exempt anyone. Exempt friends so Vigil never judges them. Vigil never does any of this on its own, and your
              records never change its confidence.
            </p>
            <p className="hn-muted">
              Watch the seconds around a piece of evidence again, look through your past matches, or make a card with the strongest evidence to send to others.
            </p>
          </div>
          <Screenshot src={records} alt="Vigil's Records page with confirmed players, reasons and notes" />
        </div>
        <p className="hn-container hn-container--wide vg-shot-note">Screens from Vigil's preview harness with simulated players.</p>
      </section>

      <section className="hn-band">
        <div className="hn-container hn-container--wide">
          <div className="hn-cta">
            <div>
              <h2>Get Vigil</h2>
              <p>One download, as a program or a mod. The install guide covers the rest.</p>
            </div>
            <div className="hn-cluster">
              <LatestDownload showMeta={false} />
              <Button asChild size="lg" variant="ghost">
                <Link to="/install">Install guide</Link>
              </Button>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
