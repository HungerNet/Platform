import { Button, usePageTitle } from "@hungernet/ui";
import { Info as InfoIcon, Map, ShieldCheck, Sparkles, Users } from "lucide-react";
import { Link } from "react-router-dom";
import { JoinActions } from "../components/JoinActions";
import { LiveStatus } from "../components/LiveStatus";

const HIGHLIGHTS = [
  { icon: <Users />, title: "Community driven", description: "A long-term anarchy SMP with a focus on community and player-driven content." },
  { icon: <ShieldCheck />, title: "Fair play", description: "No pay-to-win, no admin abuse, no griefing by staff. Just pure anarchy SMP." },
  { icon: <Map />, title: "Expansive world", description: "Overhauled terrain generation, custom structures, and no capped world border." },
  { icon: <Sparkles />, title: "Vanilla+ enhancements", description: "Light quality-of-life tweaks that keep the game fresh without changing core gameplay." },
];

const TAGS = ["Anarchy", "Vanilla+", "Community", "Survival", "SMP"];

const STATS = [
  { value: "24/7", label: "Uptime" },
  { value: "Low", label: "Latency" },
  { value: "Anarchy", label: "Freedom" },
  { value: "Active", label: "Community" },
];

export function Home() {
  usePageTitle("Hunger SMP");
  return (
    <>
      <section className="smp-hero">
        <div className="smp-stars" aria-hidden="true" />
        <div className="hn-container hn-hero hn-hero--center">
          <span className="hn-hero-eyebrow">Survival multiplayer · Java &amp; Bedrock</span>
          <h1 className="hn-hero-title smp-title">Hunger SMP</h1>
          <p className="hn-hero-lede">A long-term, community-driven anarchy SMP.</p>
          <ul className="smp-tags" aria-label="Server tags">
            {TAGS.map((tag) => (
              <li key={tag}>{tag}</li>
            ))}
          </ul>
          <div className="hn-hero-actions">
            <JoinActions />
          </div>
          <div className="smp-live-row">
            <LiveStatus />
          </div>
          <div className="hn-live-stats smp-stats">
            {STATS.map((stat) => (
              <div key={stat.label} className="hn-live-stat">
                <strong>{stat.value}</strong>
                <span>{stat.label}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="hn-band">
        <div className="hn-container">
          <div className="hn-band-head">
            <span className="hn-eyebrow">Why play?</span>
            <h2>A server built for anarchy freedom.</h2>
            <p>The Hunger SMP focuses on vanilla+ enhancements, anarchy, and community-driven content.</p>
          </div>
          <div className="hn-features" style={{ ["--feature-min" as string]: "15rem" } as React.CSSProperties}>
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

      <section className="hn-band">
        <div className="hn-container">
          <div className="hn-cta">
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
