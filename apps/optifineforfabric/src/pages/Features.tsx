import { Button, usePageTitle } from "@hungernet/ui";
import { PageHero } from "../components/Showcase";
import { BatteryCharging, Check, Download, Lightbulb, Palette, Puzzle, Search, Sparkles, Star, X, Zap } from "lucide-react";
import { Link } from "react-router-dom";
import { PAGES } from "../sitePages";

const FEATURES = [
  { icon: <Zap />, title: "Sodium rendering engine", description: "Replaces the vanilla chunk rendering pipeline with a highly optimized modern implementation. Expect 5-8× FPS improvements on most hardware." },
  { icon: <BatteryCharging />, title: "Lithium game logic", description: "Rewrites physics, mob AI, chunk scheduling, and more, speeding up tick rates without changing gameplay." },
  { icon: <Star />, title: "Starlight lighting", description: "A complete rewrite of Minecraft's lighting engine. Eliminates light-update lag and drastically speeds up chunk loading." },
  { icon: <Sparkles />, title: "Iris shader support", description: "Full support for OptiFine shader packs via Iris. Switch shaders in-game without restarting, even with Sodium running." },
  { icon: <Palette />, title: "Connected textures", description: "Continuity brings connected textures and emissive rendering. Glass panes connect, leaves blend, and custom resource packs shine." },
  { icon: <Search />, title: "Smooth zoom", description: "Configurable zoom bound to a key, with adjustable scroll sensitivity and no clunky FOV snapping." },
  { icon: <Lightbulb />, title: "Dynamic lighting", description: "Held torches and glowing items light up the world around you in real time. No shader pack required." },
  { icon: <Puzzle />, title: "Modpack compatible", description: "Every mod is independently removable. Use what you need, skip what you don't, with almost zero hard conflicts." },
];

const COMPARISON = [
  { label: "Hardware-accelerated rendering", vanilla: true },
  { label: "Works with resource packs", vanilla: true },
  { label: "Multi-threaded chunk rendering", vanilla: false },
  { label: "Advanced block/entity culling", vanilla: false },
  { label: "Faster world loading", vanilla: false },
  { label: "Borderless fullscreen", vanilla: false },
  { label: "Rebuilt lighting engine", vanilla: false },
  { label: "Shader pack support", vanilla: false },
  { label: "Connected textures", vanilla: false },
  { label: "Configurable zoom", vanilla: false },
  { label: "Dynamic lighting for held items", vanilla: false },
];

export function Features() {
  usePageTitle(PAGES["/features"].title);
  return (
    <>
      <PageHero eyebrow="What's inside" title="Features" description="Everything included in OptiFine for Fabric, and why each piece matters." />
    <div className="hn-container off-page">
      <div className="hn-features">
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

      <section className="hn-band" aria-labelledby="compare-title">
        <div className="hn-band-head">
          <span className="hn-eyebrow">Side by side</span>
          <h2 id="compare-title">Vanilla vs OptiFine for Fabric</h2>
          <p>What changes when you make the switch.</p>
        </div>
        <div className="off-compare" role="table" aria-label="Vanilla Minecraft compared with OptiFine for Fabric">
          <div className="off-compare-row off-compare-head" role="row">
            <span role="columnheader">Feature</span>
            <span role="columnheader">Vanilla</span>
            <span role="columnheader" className="off-compare-us">
              OptiFine for Fabric
            </span>
          </div>
          {COMPARISON.map((row) => (
            <div key={row.label} className="off-compare-row" role="row">
              <span role="rowheader">{row.label}</span>
              <span role="cell" data-yes={row.vanilla || undefined}>
                {row.vanilla ? <Check aria-label="Yes" /> : <X aria-label="No" />}
              </span>
              <span role="cell" data-yes>
                <Check aria-label="Yes" />
              </span>
            </div>
          ))}
        </div>
      </section>

      <div className="hn-cta">
        <div>
          <h2>Convinced?</h2>
          <p>Download the latest release and see the difference yourself.</p>
        </div>
        <div className="hn-cluster">
          <Button asChild size="lg" variant="primary" leadingIcon={<Download />}>
            <Link to="/download">Download</Link>
          </Button>
          <Button asChild size="lg" variant="ghost">
            <Link to="/help">Help</Link>
          </Button>
        </div>
      </div>
    </div>
    </>
  );
}
