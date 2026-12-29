import { Callout, PageHeader, usePageTitle } from "@hungernet/ui";
import { hubUrl } from "@hungernet/api-client";
import { Check } from "lucide-react";
import { Link } from "react-router-dom";
import { DataFolder, useLinkedPart } from "../components";
import { EDITIONS, REPO_URL } from "../vigil";
import { PAGES } from "../sitePages";

const POLICY_URL = `${REPO_URL}/blob/master/docs/PRIVACY.md`;

const REQUESTS = [
  ["Skin denicker", "A nicked player is in your game. Off until you turn it on", "The account number that the player's skin names", "Mojang"],
  ["Number denicker", "A nicked player's number is announced. Off until you turn it on and enter your own key", "That number, and your key", "Bordic"],
  [
    "What Vigil works with",
    "Once a day while the game runs, after the introduction. On until you turn it off, there or under Settings → Data",
    "Nothing about you: it fetches one public file",
    "GitHub",
  ],
  [
    `Look for a new version, ${EDITIONS.inject.name}`,
    "Every few hours or when you ask for it. Only a Vigil that you installed, and only if you agreed when installing. The menu of its icon turns it off",
    "Nothing about you: it fetches a small file, and on Windows the new version once you choose Update",
    "GitHub",
  ],
  [
    `Look for a new version, ${EDITIONS.mod.name}`,
    "Every few hours while the game runs, after the introduction. On until you turn it off, there or under Settings → Data",
    "Nothing about you: it fetches a small file, and the new version once you choose Update, or by itself if you switched that on",
    "GitHub",
  ],
];

const DISCORD = [
  ["Show Vigil on Discord", "Off until you turn it on", "That you play with Vigil, the version of Minecraft and since when, and a button “Get Vigil” for others"],
  [
    "Server and game",
    "On, but without the first it does nothing",
    "“Hypixel” and which of its games, or the name of another server that Vigil knows by itself; and whether you are in a lobby, a match, a world of your own or the menus. Any other server is only “a server”: never its address, nor the name you gave it",
  ],
  ["Numbers of the match", "Off until you turn it on", "How many players Vigil watches in your match, and how many of them it has flagged"],
];

/** Folder or file, what it holds, and how to have none of it. Everything here is in docs/PRIVACY.md. */
const STORED = [
  ["config.json", "Your settings, and your Bordic key if you entered one", "—"],
  ["history", "Players with something against them: names, sessions, detections; and whom you marked, with your notes", "Settings → Data → Player history (not your marks)"],
  ["history/matches.json, matches", "Your past matches and what Vigil had on the players it flagged. At most 500 matches, with the players of the latest 100", "Settings → Data → Match history"],
  ["sessions", "Every detection and its evidence, with player names", "Settings → Data → Session journal"],
  ["profiles, exports, imports", "Player records that you saved, exported or were given. With “Evidence replays” on, also where the players near a piece of evidence stood and looked", "Only when you save one; Settings → Data → Evidence replays"],
  ["cards", "Evidence cards that you saved", "Only when you save one"],
  [
    "traces, tapes",
    "Recordings, with player names, chat and the server's address, but never your Bordic key or how you sign in. “Make a copy to send” leaves names, chat and addresses out",
    "Only when you start one, or for each match with Settings → Data → Record my matches (off at first)",
  ],
  ["logs", "What Vigil did, with the names in its alerts. A file starts again at 4 MB", "—"],
  ["diagnostics", "Reports that you saved. They hold no player names", "Only when you save one"],
];

const INJECT_WINDOWS = `${EDITIONS.inject.name}, Windows`;
const INJECT_UNIX = `${EDITIONS.inject.name}, Linux and macOS`;
const MOD = EDITIONS.mod.name;
const BOTH = "Both";

const BEHAVIORS = [
  ["Opens the game's process with create-thread and memory-write rights", INJECT_WINDOWS, "To load Vigil into the game. It's how the product is delivered."],
  ["Loads its DLL with CreateRemoteThread(LoadLibraryW)", INJECT_WINDOWS, "The documented, least exotic way to load a DLL into another process."],
  ["Writes one DLL to disk from the executable", INJECT_WINDOWS, "Single-file distribution. Always %LOCALAPPDATA%\\Vigil\\runtime\\Vigil-<version>.dll, never a temporary or random path."],
  ["Copies its program to %LOCALAPPDATA%\\Programs\\Vigil", INJECT_WINDOWS, "Only if you install it, for the Start menu and Windows' list of apps."],
  ["Copies its program to ~/.local/lib/vigil or, on macOS, your applications", INJECT_UNIX, "Only if you install it, so that it can wait for the game."],
  ["Replaces its program with a newer one", INJECT_WINDOWS, "Updates, each time only after you choose it. The new version has to be signed with Vigil's own key."],
  ["Fetches a newer version of itself into Vigil's data folder", MOD, "Updates, when you choose it or if you switched that on. The new version has to be signed with Vigil's own key."],
  ["Starts with Windows", INJECT_WINDOWS, "To connect when the game starts, if that box is ticked when you install it. A switch in its menu and in Task Manager turns it off."],
  [
    "Asks Windows how a Java program was started, if a mod renamed the game's window",
    INJECT_WINDOWS,
    "To learn the version of the game. That line also holds the launcher's sign-in: only the version is kept, the rest is erased at once, and nothing is logged or sent.",
  ],
  [
    "Looks at how your Java programs were started",
    INJECT_UNIX,
    "To find the game and its version, with the same care: the rest of that line, with the launcher's sign-in, is never logged or sent.",
  ],
  [
    "Asks the game's Java to load Vigil's file",
    INJECT_UNIX,
    "Java's own way in for tools (“attach”). It touches no other program's memory and needs no rights that you don't have. A game that refuses it, such as Lunar Client, is left alone.",
  ],
  [
    "Writes Vigil-Inject.jar to ~/.local/share/Vigil or, on macOS, ~/Library/Vigil",
    INJECT_UNIX,
    "The file that Java loads. It stays there, so that your launcher can start Vigil too if you tell it to.",
  ],
  ["Writes its library to Vigil's data folder and has Java load it", MOD, "The game's own mod loader starts Vigil. Nothing is injected and no other program is touched."],
  ["Patches SwapBuffers import-table slots in the game", BOTH, "To draw its interface inside the game's frame on Windows."],
  [
    "Tells the Discord app what to show on your profile",
    BOTH,
    "Only if you switch it on. It's Discord's documented way for games, on your own computer: no sign-in, and no request over the internet by Vigil.",
  ],
  ["Subclasses the game window", BOTH, "To route keyboard and mouse to the menu on Windows."],
  ["Defines small Java classes in the game", BOTH, "To host the menu screen and schedule work on the game thread."],
];

function Table({ head, rows }: { head: string[]; rows: string[][] }) {
  return (
    <div className="hn-table-wrap">
      <table className="hn-table">
        <thead>
          <tr>
            {head.map((title) => (
              <th key={title}>{title}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(([what, ...cells]) => (
            <tr key={what}>
              <td>{what}</td>
              {cells.map((cell, index) => (
                <td key={index} className="hn-muted">
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Privacy() {
  usePageTitle(PAGES["/privacy"].title);
  useLinkedPart();
  return (
    <div className="hn-container vg-page">
      <PageHeader title="Privacy & trust" description="What Vigil does on your computer, what it never does, and how to check for yourself." />

      <section className="vg-prose-section">
        <h2>Privacy</h2>
        <ul className="hn-checklist">
          <li>
            <Check aria-hidden="true" />
            <span>
              No analytics, telemetry, usage tracking or automatic reports.
            </span>
          </li>
          <li>
            <Check aria-hidden="true" />
            <span>
              Vigil asks the internet only for what is listed below, and you can switch each of them off.
            </span>
          </li>
          <li>
            <Check aria-hidden="true" />
            <span>
              Everything else stays on your computer, in <DataFolder />.
            </span>
          </li>
          <li>
            <Check aria-hidden="true" />
            <span>
              No HungerNet account or sign-in in the app, ever. Signing in on this website is optional and is never
              needed to download or use Vigil.
            </span>
          </li>
        </ul>
        <Table head={["Request", "When", "What is sent", "To"]} rows={REQUESTS} />
        <p className="hn-muted">
          Every request goes over HTTPS and carries no cookies. As with every request on the internet, the other side sees your internet address.
        </p>
        <p className="hn-muted">
          This page is about the Vigil app and sums up <a href={POLICY_URL}>its full privacy policy</a>. The{" "}
          <a href={hubUrl("/privacy")}>HungerNet privacy policy</a> covers this website and HungerNet accounts.
        </p>
      </section>

      <section id="discord" className="vg-prose-section">
        <h2>Vigil on Discord</h2>
        <p className="hn-muted">
          Your Discord profile can show that you play with Vigil. It's off until you switch it on, in the introduction or under Settings → Data. Vigil tells only
          the Discord app on the same computer, which shows it to whoever can see your activity there. It never has a player's name, yours included. Switched
          off, or with the game closed, it is gone from your profile.
        </p>
        <Table head={["Switch", "At first", "What Discord is told"]} rows={DISCORD} />
      </section>

      <section id="stored" className="vg-prose-section">
        <h2>What stays on your computer</h2>
        <p className="hn-muted">
          Everything is in <DataFolder />, as files you can open. Nobody but you gets them, unless you send them to someone.
        </p>
        <Table head={["Folder or file", "What is in it", "How to have none"]} rows={STORED} />
        <p className="hn-muted">
          To delete it all, close the game and delete the folder. If you installed Vigil, you can also remove it and tick{" "}
          <strong>Delete settings, records and history too</strong>. On Linux and macOS, if you wrote Vigil's line into your launcher,{" "}
          <Link to="/help#remove">take that out first</Link>.
        </p>
      </section>

      <section className="vg-prose-section">
        <h2>Antivirus warnings</h2>
        <p className="hn-muted">
          Vigil Inject loads itself into the game, so some antivirus products may warn about it. Vigil Mod is loaded by the game's own
          mod loader. Neither hides or obfuscates anything or asks for administrator rights, and each release publishes{" "}
          <code className="hn-kbd">SHA256SUMS</code> so you can verify your download. <Link to="/antivirus">What to do about a warning</Link>
        </p>
        <div className="hn-table-wrap">
          <table className="hn-table">
            <thead>
              <tr>
                <th>What Vigil does</th>
                <th>Edition</th>
                <th>Why</th>
              </tr>
            </thead>
            <tbody>
              {BEHAVIORS.map(([what, edition, why]) => (
                <tr key={what}>
                  <td>{what}</td>
                  <td className="vg-nowrap">{edition}</td>
                  <td className="hn-muted">{why}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="vg-prose-section">
        <h2>What Vigil never adds</h2>
        <p className="hn-muted">
          Packers, string encryption, anti-debugging, sandbox checks, self-deletion, randomized file names, temporary-folder drops or
          process hollowing. The runtime is embedded uncompressed so security tools can scan it byte for byte. Removing an installed Vigil moves
          its program to the Temp folder, because Windows can't delete a running one; it is never started there.
        </p>
      </section>

      <Callout title="Check it yourself">
        The full source, build instructions and the trust audit are public in the <a href={REPO_URL}>Vigil repository</a>. Releases are
        not yet code-signed, so Windows SmartScreen may show "Unknown publisher", and macOS refuses Vigil Inject until you allow it.
      </Callout>
    </div>
  );
}
