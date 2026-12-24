import { usePageTitle } from "@hungernet/ui";
import { PAGES } from "../sitePages";

const TIMELINE = [
  { year: "Started", title: "Minecraft modding", text: "Began building client-side enhancements, performance patches, and QoL mods for Fabric-based environments." },
  { year: "Growth", title: "Plugin development", text: "Expanded into server-side tooling with lightweight multiloader bridges, command APIs, and backend utilities." },
  { year: "Scaling", title: "Server infrastructure", text: "Designed automation pipelines, remote execution endpoints, and monitoring tools for SMP and production servers." },
  { year: "Automation", title: "Cloudflare automation", text: "Built edge automation, DNS routing systems, and proxy workflows to keep infrastructure fast, secure, and resilient." },
  { year: "Today", title: "Open-source releases", text: "Maintaining HungerBridge, HungerLib, MapRes, and supporting community-driven SMP hosting and tooling." },
];

export function About() {
  usePageTitle(PAGES["/about"].title);
  return (
    <div className="hn-container if-page">
      <div className="if-about">
        <img className="if-avatar" src="/images/profile.png" alt="iFamished's Minecraft avatar" width={128} height={128} />
        <div>
          <span className="hn-eyebrow">About</span>
          <h1>iFamished</h1>
          <p className="if-about-role">Developer · Creator · Minecrafter</p>
          <div className="hn-prose if-bio">
            <p>
              I build tooling across the Minecraft ecosystem, from client-side enhancements and performance tweaks to server plugins and
              full backend infrastructure. Most of what I do is about making servers easier to run, automate, and observe, so people can
              focus on playing instead of fighting their stack.
            </p>
            <p>
              Recent work includes HungerBridge and HungerLib, which connect Minecraft servers to external tools, dashboards, and
              automation workflows. I care about clean APIs, predictable behavior, and making it simple to plug Minecraft into the rest
              of your infrastructure without a ton of boilerplate.
            </p>
            <p>
              On the infrastructure side, I lean on Cloudflare, Pterodactyl, and custom projects to keep things fast, secure, and
              resilient: edge routing, remote execution endpoints, log streaming, and status polling, wired together so SMPs and
              production servers can be monitored, controlled, and scaled with confidence.
            </p>
          </div>
        </div>
      </div>

      <section className="hn-band" aria-labelledby="timeline-title">
        <div className="hn-band-head">
          <h2 id="timeline-title">Skills &amp; milestones</h2>
          <p>How the toolkit came together over time.</p>
        </div>
        <ol className="if-timeline">
          {TIMELINE.map((item) => (
            <li key={item.title}>
              <span className="if-timeline-meta">{item.year}</span>
              <div>
                <h3>{item.title}</h3>
                <p>{item.text}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
