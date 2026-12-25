import { PageHeader, usePageTitle } from "@hungernet/ui";
import { Activity, CircleGauge, Crosshair, FileSearch, ListChecks, Palette, Server, Swords, UserSearch, Video, Wrench } from "lucide-react";
import { Link } from "react-router-dom";
import { Screenshot } from "../components";
import checksVesper from "../images/checks-vesper.webp";
import confirm from "../images/confirm.webp";
import envelope from "../images/envelope.webp";
import overview from "../images/overview.webp";
import playersGlacier from "../images/players-glacier.webp";
import { PAGES } from "../sitePages";

const FEATURES = [
  {
    icon: <Crosshair />,
    title: "Fourteen checks on one framework",
    text: "KillAura, Reach, AutoClicker, Velocity, AutoBlock, FakeLag, Speed, BHop, NoSlow, Scaffold (Keep-Y), Scaffold (Flat), LegitScaff, SafeWalk and Nuker, each with independent indicators, a confidence model with decay and an evidence gate. Movement limits follow each player's real movement modifiers; measurements account for latency, lag catch-ups and server stalls. In Minecraft 1.21.11 and later they are on trial: they collect evidence, but alert only if you switch that on.",
  },
  {
    icon: <Swords />,
    title: "Six more for newer versions",
    text: "Fly, AutoTotem, AutoMace, ShieldBreaker, CrystalAura and Criticals, from Minecraft 1.21.11 on and on trial as well. Which checks fit a server's combat, 1.8's or modern, Vigil finds out itself, or you choose.",
  },
  {
    icon: <ListChecks />,
    title: "Focused on your game",
    text: "Vigil knows lobbies, queues, matches and post-game. The roster shows the current game first; NPCs, bots and duplicate entities never appear or get analyzed. A short match briefing names the players worth knowing about.",
  },
  {
    icon: <Server />,
    title: "Other servers, if you want",
    text: "With “Run outside Hypixel” on, the checks run elsewhere too. In Minecraft 1.21.11 and later they begin there with the first hit between two players, because nobody can fight in a lobby.",
  },
  {
    icon: <Video />,
    title: "Your matches, recorded if you want",
    text: "In Minecraft 1.21.11 and later, “Record my matches” writes down what Vigil saw of each match. The files stay on your computer, and the oldest go first when they take too much room. Recordings of honest play are what takes a check off trial.",
  },
  {
    icon: <CircleGauge />,
    title: "Confidence at a glance",
    text: "Every player wears a halo, a ring that fills and grows heavier with Vigil's confidence, in the roster, profiles, notifications and the world.",
  },
  {
    icon: <FileSearch />,
    title: "Player profiles",
    text: "Confidence over the session, what drives it and how it evolved; an evidence timeline with an inspector that shows what vanilla play would have produced, what was observed and why the difference is suspicious. Save, export and import profiles.",
  },
  {
    icon: <UserSearch />,
    title: "Records",
    text: "Confirm, watch or exempt anyone, in your game or by username. Search and review confirmations with reasons and notes. Vigil never does this on its own, and your records never change its confidence.",
  },
  {
    icon: <Wrench />,
    title: "Utilities",
    text: "Auto Who, Fast Buy, Party Detector, Party Queue Detector and the identity tools (skin and number denickers). All off until you turn them on.",
  },
  {
    icon: <Activity />,
    title: "Status",
    text: "A live view of every part of Vigil, plus a diagnostics report and trace recording for bug reports.",
  },
  {
    icon: <Palette />,
    title: "Yours",
    text: "Nine themes plus a theme editor, rebindable shortcuts, full keyboard navigation, higher-contrast text, motion settings and optional quiet interface sounds.",
  },
];

const SHORTCUTS = [
  ["Right Shift", "Open Vigil. While a detection notification is on screen, opens that player."],
  ["/vigil <player>", "Investigate a player (searches if they weren't observed this session)."],
  ["/vigil search <text>", "Search players, checks, settings and evidence."],
  ["/vigil status · records · reset", "Open Status, open Records, or start a new session."],
  ["Ctrl K or /", "Search everything (inside Vigil)."],
  ["Tab · Enter · arrows", "Move between controls, activate, adjust sliders, choices and lists."],
];

export function Features() {
  usePageTitle(PAGES["/features"].title);
  return (
    <div className="hn-container hn-container--wide vg-page">
      <PageHeader title="Features" description="What's inside Vigil, as documented in the project's README. Vigil Inject and Vigil Mod do the same in the game." />
      <div className="hn-features" style={{ ["--feature-min" as string]: "19rem" } as React.CSSProperties}>
        {FEATURES.map((feature) => (
          <article key={feature.title} className="hn-feature">
            <span className="hn-feature-icon" aria-hidden="true">
              {feature.icon}
            </span>
            <h3>{feature.title}</h3>
            <p>{feature.text}</p>
          </article>
        ))}
      </div>
      <p className="vg-editions-note hn-muted">
        What the checks find and what they miss: see what they were <Link to="/tried-against">tried against</Link>.
      </p>

      <section className="hn-band" aria-labelledby="gallery-title">
        <div className="hn-band-head">
          <h2 id="gallery-title">A look inside</h2>
          <p>Screens from Vigil's preview harness with simulated players.</p>
        </div>
        <div className="vg-gallery">
          <Screenshot src={overview} alt="Overview page" caption="Overview: what is happening right now" />
          <Screenshot src={playersGlacier} alt="Players page in the Glacier theme" caption="Players, in the Glacier theme" />
          <Screenshot src={checksVesper} alt="Checks page in the Vesper theme" caption="Checks, in the Vesper theme" />
          <Screenshot src={envelope} alt="A player profile timeline with observations and expected-versus-observed reasoning" caption="Evidence: expected vs observed" />
          <Screenshot src={confirm} alt="Confirming a player with reasons" caption="Confirming a player" />
        </div>
      </section>

      <section aria-labelledby="shortcuts-title">
        <div className="hn-band-head">
          <h2 id="shortcuts-title">In game</h2>
        </div>
        <div className="hn-table-wrap">
          <table className="hn-table">
            <tbody>
              {SHORTCUTS.map(([keys, action]) => (
                <tr key={keys}>
                  <td style={{ width: "16rem" }}>
                    <code className="hn-kbd">{keys}</code>
                  </td>
                  <td>{action}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
