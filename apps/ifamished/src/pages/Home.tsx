import { projectUrl } from "@hungernet/api-client";
import { Button, Carousel, CountUp, ErrorState, ProjectCard, usePageTitle } from "@hungernet/ui";
import { ArrowRight, Boxes, Mail, Puzzle, Users, Wrench } from "lucide-react";
import { Link } from "react-router-dom";
import { formatCount, useModrinthDownloads, usePortfolioProjects, useProjectCount } from "../data";
import { CardSkeleton } from "./Projects";
import { PAGES } from "../sitePages";

const WORK = [
  { icon: <Wrench />, title: "Development", text: "Multiloader tooling spanning Fabric, Paper, Purpur, Quilt, and NeoForge, built for reliability." },
  { icon: <Puzzle />, title: "Minecraft projects", text: "Mods, datapacks, client enhancements, and OptiFine alternatives." },
  { icon: <Boxes />, title: "Server infrastructure", text: "Automation, performance tuning, and open-source tooling powering SMP backends." },
  { icon: <Users />, title: "Community", text: "Anarchy and PvP servers, open-source releases, and projects for the wider scene." },
];

const TECH = ["Python", "Docker", "Cloudflare", "Linux", "Minecraft"];

export function Home() {
  usePageTitle(PAGES["/"].title);
  const projects = usePortfolioProjects();
  const downloads = useModrinthDownloads();
  const projectCount = useProjectCount();
  const stats = [
    { value: "5+ yrs", label: "Experience" },
    { value: downloads ? formatCount(downloads) : downloads === null ? "750K+" : "…", label: downloads ? "Modrinth downloads" : "Downloads" },
    { value: projectCount === undefined ? "…" : projectCount === null ? "—" : String(projectCount), label: "Projects" },
    { value: "∞", label: "Ideas" },
  ];

  return (
    <>
      <section className="hn-container hn-container--wide if-hero">
        <div className="if-hero-text hn-hero-enter">
          <span className="if-role">Developer · Creator · Infrastructure engineer</span>
          <h1 className="if-hero-title">
            Building modern Minecraft tools, performance mods, and server infrastructure.
          </h1>
          <p className="hn-hero-lede">Blending engineering discipline with community-driven creativity.</p>
          <ul className="if-tech" aria-label="Tools I use">
            {TECH.map((tag) => (
              <li key={tag}>{tag}</li>
            ))}
          </ul>
          <div className="hn-hero-actions">
            <Button asChild size="lg" variant="primary" trailingIcon={<ArrowRight />}>
              <Link to="/projects">See my work</Link>
            </Button>
            <Button asChild size="lg" variant="ghost" leadingIcon={<Mail />}>
              <Link to="/contact">Get in touch</Link>
            </Button>
          </div>
        </div>
        <div className="if-hero-side" data-reveal="scale">
          <img className="if-avatar hn-float" src="/images/profile.png" alt="iFamished's Minecraft avatar" width={160} height={160} />
          <div className="if-stats">
            {stats.map((stat) => (
              <div key={stat.label} className="hn-live-stat">
                <strong>
                  <CountUp value={stat.value} />
                </strong>
                <span>{stat.label}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="hn-band">
        <div className="hn-container hn-container--wide">
          <div className="if-section-head">
            <div>
              <span className="hn-eyebrow">Selected work</span>
              <h2>Featured projects</h2>
            </div>
            <Button asChild variant="ghost" trailingIcon={<ArrowRight />}>
              <Link to="/projects">All projects</Link>
            </Button>
          </div>
          {projects.error && !projects.data ? (
            <ErrorState bordered error={projects.error} onRetry={projects.retry} title="Couldn't load projects" />
          ) : !projects.data ? (
            // The Worker puts the projects here (worker.ts).
            <div aria-busy="true" data-slot="projects">
              <Carousel label="Featured projects" still>
                {[0, 1, 2].map((index) => (
                  <CardSkeleton key={index} />
                ))}
              </Carousel>
            </div>
          ) : (
            <Carousel label="Featured projects">
              {projects.data.slice(0, 6).map((project) => (
                <ProjectCard key={project.id} project={project} href={projectUrl(project)} hideCreator />
              ))}
            </Carousel>
          )}
        </div>
      </section>

      <section className="hn-band">
        <div className="hn-container hn-container--wide">
          <div className="if-section-head">
            <div>
              <span className="hn-eyebrow">What I do</span>
              <h2>Engineering meets creativity.</h2>
            </div>
          </div>
          <div className="if-work">
            {WORK.map((item) => (
              <article key={item.title}>
                <span className="if-work-icon" aria-hidden="true">
                  {item.icon}
                </span>
                <h3>{item.title}</h3>
                <p>{item.text}</p>
              </article>
            ))}
          </div>
        </div>
      </section>
    </>
  );
}
