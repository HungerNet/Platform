import { Button, usePageTitle } from "@hungernet/ui";
import { BookOpen, Download, Palette, Puzzle, Sparkles, Zap } from "lucide-react";
import { Link } from "react-router-dom";
import { formatCount, useProject, useVersions } from "../project";

const HIGHLIGHTS = [
  { icon: <Zap />, title: "Performance", description: "Powered by Sodium, Lithium, and Starlight: massive FPS gains over vanilla with no gameplay changes." },
  { icon: <Palette />, title: "Visual enhancements", description: "Connected textures, custom skies, zoom, and emissive rendering right out of the box." },
  { icon: <Sparkles />, title: "Shader support", description: "Full Iris integration. Drop in any OptiFine-compatible shader pack and switch in-game instantly." },
  { icon: <Puzzle />, title: "Modpack friendly", description: "Lightweight and modular: every mod is independently removable with near-zero conflicts." },
];

const TAGS = ["Fabric", "Sodium", "Iris", "Lithium", "Starlight", "DynamicLights"];

export function Home() {
  usePageTitle("OptiFine for Fabric");
  const project = useProject();
  const versions = useVersions();
  const latestGame = project.data?.game_versions?.at(-1) ?? versions.data?.[0]?.game_versions?.[0];

  // Live numbers from Modrinth replace the old hardcoded download/version figures; the rest are the project's own claims.
  const stats = [
    { value: "8×", label: "FPS boost" },
    { value: project.data ? formatCount(project.data.downloads) : "…", label: "Downloads", live: true },
    { value: latestGame ?? "…", label: "Latest Minecraft", live: true },
    { value: "<1 MB", label: "Lightweight install" },
    { value: "100%", label: "Free & open-source" },
  ].filter((stat) => !(stat.live && project.error));

  return (
    <>
      <section className="off-hero">
        <div className="hn-container hn-hero hn-hero--center">
          <span className="hn-hero-eyebrow">Fabric mod collection</span>
          <h1 className="hn-hero-title off-title">OptiFine for Fabric</h1>
          <p className="hn-hero-lede">
            The modern, Fabric-native replacement for OptiFine: faster rendering, beautiful shaders, and zero compromises on
            compatibility.
          </p>
          <ul className="off-tags" aria-label="Built on">
            {TAGS.map((tag) => (
              <li key={tag}>{tag}</li>
            ))}
          </ul>
          <div className="hn-hero-actions">
            <Button asChild size="lg" variant="primary" leadingIcon={<Download />}>
              <Link to="/download">Download</Link>
            </Button>
            <Button asChild size="lg" leadingIcon={<Sparkles />}>
              <Link to="/features">Features</Link>
            </Button>
            <Button asChild size="lg" variant="ghost" leadingIcon={<BookOpen />}>
              <Link to="/install">Install guide</Link>
            </Button>
          </div>
          <div className="hn-live-stats">
            {stats.map((stat) => (
              <div key={stat.label} className="hn-live-stat">
                <strong>{stat.value}</strong>
                <span>{stat.label}</span>
              </div>
            ))}
          </div>
          {project.data && <p className="off-live-note">Downloads and versions update live from Modrinth.</p>}
        </div>
      </section>

      <section className="hn-band">
        <div className="hn-container">
          <div className="hn-band-head">
            <span className="hn-eyebrow">What's included</span>
            <h2>Everything OptiFine offered, and more.</h2>
            <p>A curated collection of the best Fabric performance and visual mods, pre-configured to work together.</p>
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
              <h2>Ready to get started?</h2>
              <p>Download the latest release and follow the guide. You'll be up and running in minutes.</p>
            </div>
            <div className="hn-cluster">
              <Button asChild size="lg" variant="primary" leadingIcon={<Download />}>
                <Link to="/download">Get the latest release</Link>
              </Button>
              <Button asChild size="lg" variant="ghost" leadingIcon={<BookOpen />}>
                <Link to="/install">Installation guide</Link>
              </Button>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
