import { Button, PageHeader, usePageTitle } from "@hungernet/ui";
import { Activity, ArrowRight, CirclePlay, CircleGauge, Crosshair, FileSearch, FlaskConical, Globe, History, ListChecks, MessageCircle, Palette, UserSearch, Video, Wrench } from "lucide-react";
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
    title: "Fifteen checks on one framework",
    text: "KillAura, Reach, AutoClicker, Velocity, AutoBlock, FakeLag, Speed, BHop, NoSlow, Scaffold (Keep-Y), Scaffold (Flat), LegitScaff, SafeWalk, Nuker and Throwpot (Minecraft 1.8.9 only), each with independent indicators, a confidence model with decay and an evidence gate. Movement limits follow each player's real movement modifiers; measurements account for latency, lag catch-ups and server stalls.",
  },
  {
    icon: <Crosshair />,
    title: "Twelve more for newer versions",
    text: "Fly, AutoTotem, AutoMace, LungeSwap, AutoPearlCatch, TriggerBot, HitBoxes, BreachSwap, ShieldBreaker, CrystalAura, AutoAnchor and Criticals, from Minecraft 1.21.11 on. Vigil finds out itself which checks fit a server's combat, 1.8's or modern, or you choose.",
  },
  {
    icon: <FlaskConical />,
    title: "Beta checks say so",
    text: "A check in beta collects evidence, but alerts only while “Beta checks” is on, in the side bar of Vigil's menu. In 1.8.9 these are LegitScaff, FakeLag, Nuker, SafeWalk and Throwpot; in 1.21.11 and later, all of them.",
  },
  {
    icon: <ListChecks />,
    title: "Focused on your game",
    text: "Vigil knows lobbies, queues, matches and post-game. The roster shows the current game first; NPCs, bots and duplicate entities never appear or get analyzed. A short match briefing names the players worth knowing about.",
  },
  {
    icon: <Globe />,
    title: "SMPs and PvP servers",
    text: "Add a server to the list in Settings, or make a profile for it, and Vigil observes there by itself. A profile also says how a player is reported there. PvP Club is known already. With “Run outside Hypixel” on, the checks run on every other server too; in 1.21.11 and later they begin there with the first hit between two players.",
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
    icon: <CirclePlay />,
    title: "Evidence to watch",
    text: "“Watch replay” shows the seconds around a piece of evidence, from above or from the side: where both players stood and looked, and each hit. One click makes an evidence card, a picture with the name, Vigil's confidence and the strongest evidence, to send to others.",
  },
  {
    icon: <History />,
    title: "Your past matches",
    text: "How long they were, whom Vigil flagged and whom you reported, with the evidence as it was, and how often that happens on each server. They stay on your computer, and Settings → Data switches the history off.",
  },
  {
    icon: <UserSearch />,
    title: "Records",
    text: "Confirm, watch or exempt anyone, in your game or by username. Search and review confirmations with reasons and notes. Vigil never does this on its own, and your records never change its confidence.",
  },
  {
    icon: <Wrench />,
    title: "Utilities",
    text: "Auto GLHF, Auto GG, a match summary, a reminder of players you confirmed but have not reported, Auto Who, Fast Buy (Minecraft 1.8.9), Party Detector, Party Queue Detector and two denickers (skin and number). All off until you turn them on.",
  },
  {
    icon: <Activity />,
    title: "Status",
    text: "A live view of every part of Vigil, plus a diagnostics report and trace recording for bug reports.",
  },
  {
    icon: <Video />,
    title: "Recordings, if you want",
    text: "Record a session or, in 1.21.11 and later, every match. The files stay on your computer, and the oldest go first when they take too much room. To help improve the checks, “Make a copy to send” writes one without chat, and without names unless you switch them on; Vigil sends nothing itself.",
  },
  {
    icon: <MessageCircle />,
    title: "On your Discord profile",
    text: "If you switch it on, Discord shows that you play with Vigil, and on which server and in which game. You choose how much it says. It never has a player's name or a server's address.",
  },
  {
    icon: <Palette />,
    title: "Yours",
    text: "Nine themes plus an editor for your own, with a code to share it. Rebindable shortcuts, full keyboard navigation, notifications and cards wherever you drag them, an interface from half to twice the size, higher-contrast text, motion settings, and optional sounds in five packs.",
  },
];

const SHORTCUTS = [
  ["Right Shift", "Open Vigil, in a world or over the title screen, the pause menu, the settings and the server list. While a detection notification is on screen, opens that player."],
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
      <p className="vg-editions-note">
        <Button asChild variant="ghost" trailingIcon={<ArrowRight />}>
          <Link to="/checks">What each check looks for</Link>
        </Button>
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
