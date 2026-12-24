import { Aurora, Button, CountUp, Marquee, Particles, usePageTitle } from "@hungernet/ui";
import { BookOpen, Download, Palette, Puzzle, Sparkles, Zap } from "lucide-react";
import { Link } from "react-router-dom";
import { LatestRelease, LogoStage } from "../components/Showcase";
import { formatCount, useProject, useVersions } from "../project";
import { PAGES } from "../sitePages";

const HIGHLIGHTS = [
  {
    icon: <Zap />,
    title: "Performance",
    description: "Powered by Sodium, Lithium, and Starlight: massive FPS gains over vanilla with no gameplay changes.",
  },
  {
    icon: <Palette />,
    title: "Visual enhancements",
    description: "Connected textures, custom skies, zoom, and emissive rendering right out of the box.",
  },
  {
    icon: <Sparkles />,
    title: "Shader support",
    description: "Full Iris integration. Drop in any OptiFine-compatible shader pack and switch in-game instantly.",
  },
  {
    icon: <Puzzle />,
    title: "Modpack friendly",
    description: "Lightweight and modular: every mod is independently removable with near-zero conflicts.",
  },
];

const TAGS = ["Fabric", "Sodium", "Iris", "Lithium", "Starlight", "DynamicLights"];

/** What's in the pack, from the Features page; scrolls past under the hero. */
const STRIP = [
  "Sodium",
  "Multi-threaded chunk rendering",
  "Iris",
  "Shader pack support",
  "Lithium",
  "Advanced culling",
  "Starlight",
  "Rebuilt lighting engine",
  "Connected textures",
  "Configurable zoom",
  "DynamicLights",
  "Borderless fullscreen",
  "Faster world loading",
];

const STEPS = [
  {
    title: "Install the Modrinth App",
    body: "Download it for Windows, macOS, or Linux. It manages your instances and modpacks.",
  },
  {
    title: "Pick a version",
    body: "Choose the release that matches your Minecraft version on the download page.",
  },
  {
    title: "Open and play",
    body: "Open it in the Modrinth App, then press Play. No manual file management.",
  },
];

export function Home() {
  usePageTitle(PAGES["/"].title);
  const project = useProject();
  const versions = useVersions();
  const latestGame = project.data?.game_versions?.at(-1) ?? versions.data?.[0]?.game_versions?.[0];

  // Live numbers from Modrinth sit next to the project's own claims; live ones hide if Modrinth is unreachable.
  const stats = [
    { value: "8×", label: "FPS boost", count: true },
    {
      value: project.data ? formatCount(project.data.downloads) : "…",
      label: "Downloads",
      live: true,
      count: true,
    },
    { value: latestGame ?? "…", label: "Latest Minecraft", live: true },
    { value: "<1 MB", label: "Lightweight install" },
    { value: "100%", label: "Free & open-source", count: true },
  ].filter((stat) => !(stat.live && project.error));

  return (
    <>
      <section className="off-hero">
        <Aurora grid />
        <Particles count={20} rise={480} minSize={3} maxSize={6} className="off-embers" />
        <div className="hn-container hn-container--wide off-hero-inner">
          <div className="off-hero-panel">
            <div className="off-hero-copy hn-hero-enter">
              <span className="hn-hero-eyebrow">Fabric mod collection</span>
              <h1 className="off-title">
                <span className="hn-text-shimmer">OptiFine</span> <span className="off-title-for">for</span>{" "}
                <span className="hn-text-shimmer">Fabric</span>
              </h1>
              <p className="off-lede">
                The modern, Fabric-native replacement for OptiFine: faster rendering, beautiful shaders, and zero compromises on
                compatibility.
              </p>
              <ul className="off-tags" aria-label="Built on">
                {TAGS.map((tag) => (
                  <li key={tag}>{tag}</li>
                ))}
              </ul>
              <div className="off-hero-actions">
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
            </div>
            <div className="off-hero-side" data-reveal="scale">
              <LogoStage />
              <LatestRelease versions={versions} />
            </div>
          </div>

          <ul className="off-stats" data-reveal-group aria-label="At a glance">
            {stats.map((stat) => (
              <li key={stat.label} className="off-stat">
                <strong>{stat.count ? <CountUp value={stat.value} /> : stat.value}</strong>
                <span>{stat.label}</span>
              </li>
            ))}
          </ul>
          {project.data && <p className="off-live-note">Downloads and versions update live from Modrinth.</p>}
        </div>
      </section>

      <Marquee label="Included in the pack" className="off-strip">
        {STRIP.map((item) => (
          <span key={item} className="off-strip-item">
            <span className="off-strip-pixel" aria-hidden="true" />
            {item}
          </span>
        ))}
      </Marquee>

      <section className="hn-band off-band">
        <div className="hn-container">
          <div className="hn-band-head hn-band-head--center">
            <span className="off-label">What's included</span>
            <h2>Everything OptiFine offered, and more.</h2>
            <p>A curated collection of the best Fabric performance and visual mods, pre-configured to work together.</p>
          </div>
          <div className="hn-features off-features" style={{ ["--feature-min" as string]: "15rem" } as React.CSSProperties}>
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

      <section className="hn-band off-band">
        <div className="hn-container">
          <div className="hn-band-head hn-band-head--center">
            <span className="off-label">Install</span>
            <h2>Up and running in minutes.</h2>
          </div>
          <ol className="hn-steps off-steps">
            {STEPS.map((step) => (
              <li key={step.title}>
                <h3>{step.title}</h3>
                <p>{step.body}</p>
              </li>
            ))}
          </ol>
          <div className="off-steps-more" data-reveal>
            <Button asChild variant="ghost" leadingIcon={<BookOpen />}>
              <Link to="/install">Read the full guide</Link>
            </Button>
          </div>
        </div>
      </section>

      <section className="hn-band off-band">
        <div className="hn-container">
          <div className="hn-cta off-cta">
            <Particles count={12} rise={260} minSize={3} maxSize={5} className="off-embers" />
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
