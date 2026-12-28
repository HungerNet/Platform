import { usePageTitle } from "@hungernet/ui";
import { PAGES } from "../sitePages";

const TIMELINE = [
  { year: "First", title: "Minecraft modding", text: "Client-side Fabric mods: performance patches and small quality-of-life changes." },
  { year: "Then", title: "Plugin development", text: "The server side of it: plugins that run on several loaders, and a way for other programs to send commands." },
  { year: "Later", title: "Server infrastructure", text: "Running servers from a distance, and noticing when one breaks before the players do." },
  { year: "After that", title: "Cloudflare", text: "DNS, proxies and routing for all of it, set up by scripts instead of by hand." },
  { year: "Now", title: "Open-source releases", text: "Looking after HungerBridge, HungerLib and MapRes, and helping people who host an SMP." },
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
              I make Minecraft mods, server plugins, and the backend behind them. Most of it is there to make servers less work to run,
              so that you can play instead of fixing things.
            </p>
            <p>
              HungerBridge and HungerLib let other programs talk to a Minecraft server: send a command, read the log, check whether it's
              up. I try to keep them simple enough that you don't need much code to use them.
            </p>
            <p>
              My own servers run on Pterodactyl, behind Cloudflare. What those two don't do, I write myself.
            </p>
          </div>
        </div>
      </div>

      <section className="hn-band" aria-labelledby="timeline-title">
        <div className="hn-band-head">
          <h2 id="timeline-title">How I got here</h2>
          <p>In order, from the first mods to now.</p>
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
