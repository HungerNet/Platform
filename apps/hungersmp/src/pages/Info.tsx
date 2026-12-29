import { Button, usePageTitle } from "@hungernet/ui";
import { PageHero } from "../components/PageHero";
import { ArrowRight, Check, CircleHelp, Cpu, Gamepad2, Globe, Info as InfoIcon, ShieldCheck, ShoppingBag, Sparkles, Users, X } from "lucide-react";
import { Link } from "react-router-dom";
import { JoinActions } from "../components/JoinActions";
import { LiveStatus } from "../components/LiveStatus";
import { COMPARISON } from "../content";
import { PAGES } from "../sitePages";

const FEATURES = [
  { icon: <Gamepad2 />, title: "Version", description: "We run Minecraft 1.21.11, but support clients 1.21+. Bedrock clients are also supported." },
  { icon: <Cpu />, title: "High performance", description: "The Hunger SMP runs on a high-end, optimized server. Expect smooth gameplay even with many players online." },
  { icon: <Globe />, title: "Region", description: "Hosted in Dallas, with low latency for players in most regions." },
  { icon: <ShieldCheck />, title: "Playstyle", description: "A unique anarchy experience with very few rules. Players are free to build, destroy, fight, and explore as they wish." },
  { icon: <Users />, title: "No whitelist", description: "Anyone can join and play. No application or verification required." },
  { icon: <InfoIcon />, title: "Rules", description: "Due to the anarchy nature of the server, the main rules are no hacking or exploiting. See the full list on the Rules page." },
  { icon: <Sparkles />, title: "Gameplay", description: "Our own mod, Feast & Famine, gives the server one living world of plenty, famine and Blight. A few small mods improve performance and add quality-of-life features." },
  { icon: <ShoppingBag />, title: "Store", description: "There's no store or paid features. The server is free to play and doesn't sell in-game items or advantages." },
];

export function Info() {
  usePageTitle(PAGES["/info"].title);
  return (
    <>
      <PageHero eyebrow="Server info" title="About the server" description="Version, region, rules, and what playing here is like." actions={<LiveStatus />} />
    <div className="hn-container smp-page">
      <div className="hn-features" style={{ ["--feature-min" as string]: "15rem" } as React.CSSProperties}>
        {FEATURES.map((item) => (
          <article key={item.title} className="hn-feature">
            <span className="hn-feature-icon" aria-hidden="true">
              {item.icon}
            </span>
            <h3>{item.title}</h3>
            <p>{item.description}</p>
          </article>
        ))}
      </div>

      <section className="hn-band" aria-labelledby="faf-title">
        <div className="hn-band-head">
          <span className="smp-label">Our own mod</span>
          <h2 id="faf-title">Feast &amp; Famine</h2>
          <p>
            The world moves between six states that change how hunger works, how dangerous monsters are and what they drop. It's the same for everyone on the
            server, and you don't have to install anything.
          </p>
          <Button asChild variant="ghost" trailingIcon={<ArrowRight />} className="smp-compare-link">
            <Link to="/feast-and-famine">See timings and drops</Link>
          </Button>
        </div>
      </section>

      <section className="hn-band" aria-labelledby="compare-title">
        <div className="hn-band-head">
          <span className="smp-label">Side by side</span>
          <h2 id="compare-title">Other servers vs Hunger SMP</h2>
          <p>What's the same here, and what isn't.</p>
        </div>
        <div className="smp-compare" role="table" aria-label="Other servers compared with Hunger SMP">
          <div className="smp-compare-row smp-compare-head" role="row">
            <span role="columnheader">Feature</span>
            <span role="columnheader">Other servers</span>
            <span role="columnheader" className="smp-compare-us">
              Hunger SMP
            </span>
          </div>
          {COMPARISON.map((row) => (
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
      </section>

      <div className="hn-cta">
        <div>
          <h2>Ready to join?</h2>
          <p>Join our community and experience the best of Minecraft.</p>
        </div>
        <div className="hn-cluster">
          <JoinActions
            extra={
              <Button asChild size="lg" variant="ghost" leadingIcon={<CircleHelp />}>
                <Link to="/faq">FAQ</Link>
              </Button>
            }
          />
        </div>
      </div>
    </div>
    </>
  );
}
