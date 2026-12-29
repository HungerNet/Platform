import { Aurora, Button, CountUp, DiscordIcon, Particles, usePageTitle } from "@hungernet/ui";
import { ArrowRight, Check, Info as InfoIcon, Map, ShieldCheck, Sparkles, Users, X } from "lucide-react";
import { Link } from "react-router-dom";
import { CopyIpButton } from "../components/CopyIp";
import { FeastAndFamineTeaser } from "../components/FeastAndFamineTeaser";
import { JoinActions } from "../components/JoinActions";
import { LiveStatusView } from "../components/LiveStatus";
import { ServerCard } from "../components/ServerCard";
import { TopPlayers } from "../components/TopPlayers";
import { COMPARISON } from "../content";
import { DISCORD_URL, SERVER_ADDRESS, useServerStatus } from "../server";
import { useServer } from "../stats";
import { PAGES } from "../sitePages";

const HIGHLIGHTS = [
  {
    icon: <Users />,
    title: "Community driven",
    description: "What happens on the server is up to the players.",
  },
  {
    icon: <ShieldCheck />,
    title: "Fair play",
    description: "You can't buy an advantage, and staff don't grief or abuse their powers.",
  },
  {
    icon: <Map />,
    title: "Expansive world",
    description: "Overhauled terrain generation, custom structures, and no capped world border.",
  },
  {
    icon: <Sparkles />,
    title: "A world that changes",
    description: "Feast & Famine, our own mod, moves the whole server between plenty, famine and Blight.",
  },
];

const TAGS = ["Anarchy", "Vanilla+", "Community", "Survival", "SMP"];

/** The owner's headline stats. */
const STATS = [
  { value: "24/7", label: "Uptime" },
  { value: "Low", label: "Latency" },
  { value: "Anarchy", label: "Freedom" },
  { value: "Active", label: "Community" },
];

/** Rows where Hunger SMP differs from other servers lead the preview. */
const COMPARE_PREVIEW = [
  ...COMPARISON.filter((row) => !row.other).slice(0, 4),
  ...COMPARISON.filter((row) => row.other).slice(0, 1),
];

export function Home() {
  usePageTitle(PAGES["/"].title);
  const status = useServerStatus();
  // Only once the server reports its players.
  const ranked = (useServer().data?.known_players ?? 0) > 0;

  return (
    <>
      <section className="smp-hero">
        <Aurora grid />
        <div className="smp-stars hn-twinkle" aria-hidden="true" />
        <Particles count={22} rise={520} minSize={3} maxSize={6} className="smp-pixels" />
        <div className="hn-container hn-container--wide smp-hero-inner">
          <div className="smp-hero-panel">
            <div className="smp-hero-copy hn-hero-enter">
              <span className="hn-hero-eyebrow">Survival multiplayer · Java &amp; Bedrock</span>
              <h1 className="smp-title">
                <span className="hn-text-shimmer smp-title-text">Hunger SMP</span>
              </h1>
              <p className="smp-lede">A semi-anarchy SMP with few rules, no pay-to-win, and one living world that swings between feast and famine.</p>
              <ul className="smp-tags" aria-label="Server tags">
                {TAGS.map((tag) => (
                  <li key={tag}>{tag}</li>
                ))}
              </ul>
              <div className="smp-hero-actions">
                <JoinActions />
              </div>
              <LiveStatusView status={status} />
            </div>
            <div className="smp-hero-card" data-reveal="scale">
              <ServerCard status={status} />
            </div>
          </div>

          <ul className="smp-stats" data-reveal-group aria-label="At a glance">
            {STATS.map((stat) => (
              <li key={stat.label} className="smp-stat">
                <strong>
                  <CountUp value={stat.value} />
                </strong>
                <span>{stat.label}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="hn-band smp-band">
        <div className="hn-container">
          <div className="hn-band-head hn-band-head--center">
            <span className="smp-label">Why play?</span>
            <h2>A server built for anarchy freedom.</h2>
            <p>The Hunger SMP focuses on vanilla+ enhancements, anarchy, and community-driven content.</p>
          </div>
          <div className="hn-features smp-features" style={{ ["--feature-min" as string]: "15rem" } as React.CSSProperties}>
            {HIGHLIGHTS.map((item) => (
              <article key={item.title} className="hn-feature">
                <span className="hn-feature-icon" aria-hidden="true">
                  {item.icon}
                </span>
                <h3>{item.title}</h3>
                <p>{item.description}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="hn-band smp-band">
        <FeastAndFamineTeaser />
      </section>

      <section className="hn-band smp-band">
        <div className="hn-container">
          <div className="hn-band-head hn-band-head--center">
            <span className="smp-label">Join</span>
            <h2>How to join</h2>
          </div>
          <ol className="hn-steps smp-steps">
            <li>
              <h3>Copy the address</h3>
              <p>
                The server lives at <code className="smp-inline-ip">{SERVER_ADDRESS}</code>.
              </p>
              <div className="smp-step-action">
                <CopyIpButton size="sm" variant="secondary" />
              </div>
            </li>
            <li>
              <h3>Add the server</h3>
              <p>Open Multiplayer on Java, or Servers on Bedrock, and add a server with that address.</p>
            </li>
            <li>
              <h3>Join the community</h3>
              <p>Hop in, then say hi on the Discord to meet the regulars.</p>
              <div className="smp-step-action">
                <Button asChild size="sm" variant="secondary" leadingIcon={<DiscordIcon />}>
                  <a href={DISCORD_URL}>Discord</a>
                </Button>
              </div>
            </li>
          </ol>
        </div>
      </section>

      <section className="hn-band smp-band">
        <div className="hn-container smp-compare-teaser">
          <div className="hn-band-head">
            <span className="smp-label">Side by side</span>
            <h2>Other servers vs Hunger SMP</h2>
            <p>What's the same here, and what isn't.</p>
            <Button asChild variant="ghost" trailingIcon={<ArrowRight />} className="smp-compare-link">
              <Link to="/info">See the full comparison</Link>
            </Button>
          </div>
          <div className="smp-compare" role="table" aria-label="Other servers compared with Hunger SMP" data-reveal>
            <div className="smp-compare-row smp-compare-head" role="row">
              <span role="columnheader">Feature</span>
              <span role="columnheader">Others</span>
              <span role="columnheader" className="smp-compare-us">
                Hunger SMP
              </span>
            </div>
            {COMPARE_PREVIEW.map((row) => (
              <div key={row.label} className="smp-compare-row" role="row">
                <span role="rowheader">{row.label}</span>
                <span role="cell" data-yes={row.other || undefined}>
                  {row.other ? <Check aria-label="Yes" /> : <X aria-label="No" />}
                </span>
                <span role="cell" data-yes className="smp-compare-us">
                  <Check aria-label="Yes" />
                </span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {ranked && (
        <section className="hn-band smp-band">
          <div className="hn-container smp-compare-teaser">
            <div className="hn-band-head">
              <span className="smp-label">Leaderboards</span>
              <h2>Top players</h2>
              <p>Every player has a page with their play time, kills and more.</p>
              <Button asChild variant="ghost" trailingIcon={<ArrowRight />} className="smp-compare-link">
                <Link to="/leaderboards">See the leaderboards</Link>
              </Button>
            </div>
            <TopPlayers board="playtime" />
          </div>
        </section>
      )}

      <section className="hn-band smp-band">
        <div className="hn-container">
          <div className="hn-cta smp-cta">
            <Particles count={12} rise={260} minSize={3} maxSize={5} className="smp-pixels" />
            <div>
              <h2>Ready to join?</h2>
              <p>Connect now or read more about the server.</p>
            </div>
            <div className="hn-cluster">
              <JoinActions
                extra={
                  <Button asChild size="lg" variant="ghost" leadingIcon={<InfoIcon />}>
                    <Link to="/info">Server info</Link>
                  </Button>
                }
              />
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
