import { Callout, PageHeader, usePageTitle } from "@hungernet/ui";
import { hubUrl } from "@hungernet/api-client";
import { Check } from "lucide-react";
import { EDITIONS, REPO_URL } from "../vigil";
import { PAGES } from "../sitePages";

const POLICY_URL = `${REPO_URL}/blob/master/docs/PRIVACY.md`;

const REQUESTS = [
  [
    "Skin denicker",
    "A nicked player is in your game. Off until you turn it on",
    "The account number that the player's skin names",
    "Mojang",
    "The first start, or Utilities → Skin denicker",
  ],
  [
    "Number denicker",
    "A nicked player's number is announced. Off until you turn it on and enter your own key",
    "That number, and your key",
    "Bordic",
    "Utilities → Number denicker",
  ],
  [
    "What Vigil works with",
    "Once a day while the game runs, from the end of the introduction on. On until you turn it off",
    "Nothing about you",
    "GitHub",
    "The last page of the introduction, or Settings → Data → Look up what Vigil works with",
  ],
  [
    "Look for a new version",
    "Every few hours or when you ask for it. Only with an installed Vigil Inject, and only if you agreed when installing",
    "Nothing about you",
    "GitHub",
    "The menu of the icon beside the clock",
  ],
];

const INJECT = EDITIONS.inject.name;
const MOD = EDITIONS.mod.name;
const BOTH = "Both";

const BEHAVIORS = [
  ["Opens the game's process with create-thread and memory-write rights", INJECT, "To load Vigil into the game. It's how the product is delivered."],
  ["Loads its DLL with CreateRemoteThread(LoadLibraryW)", INJECT, "The documented, least exotic way to load a DLL into another process."],
  ["Writes one DLL to disk from the executable", INJECT, "Single-file distribution. Always %LOCALAPPDATA%\\Vigil\\runtime\\Vigil-<version>.dll, never a temporary or random path."],
  ["Copies its program to %LOCALAPPDATA%\\Programs\\Vigil", INJECT, "Only if you install it, for the Start menu and Windows' list of apps."],
  ["Starts with Windows", INJECT, "To connect when the game starts, if that box is ticked when you install it. A switch in its menu and in Task Manager turns it off."],
  [
    "Asks Windows how a Java program was started, if a mod renamed the game's window",
    INJECT,
    "To learn the version of the game. That line also holds the launcher's sign-in: only the version is kept, the rest is erased at once, and nothing is logged or sent.",
  ],
  ["Writes its library to Vigil's data folder and has Java load it", MOD, "The game's own mod loader starts Vigil. Nothing is injected and no other program is touched."],
  ["Patches SwapBuffers import-table slots in the game", BOTH, "To draw its interface inside the game's frame on Windows."],
  ["Subclasses the game window", BOTH, "To route keyboard and mouse to the menu on Windows."],
  ["Defines small Java classes in the game", BOTH, "To host the menu screen and schedule work on the game thread."],
];

export function Privacy() {
  usePageTitle(PAGES["/privacy"].title);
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
              Vigil asks the internet for four things only, listed below. Each can be switched off.
            </span>
          </li>
          <li>
            <Check aria-hidden="true" />
            <span>
              Everything else stays on your computer, in <code className="hn-kbd">%LOCALAPPDATA%\Vigil</code>, on Linux in{" "}
              <code className="hn-kbd">~/.local/share/Vigil</code>, and on macOS in <code className="hn-kbd">~/Library/Application Support/Vigil</code>.
            </span>
          </li>
          <li>
            <Check aria-hidden="true" />
            <span>
              Recordings are made only when you start one or switch on “Record my matches”. They hold player names, chat and the server's address, and stay
              on your computer too.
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
        <div className="hn-table-wrap">
          <table className="hn-table">
            <thead>
              <tr>
                <th>Request</th>
                <th>When</th>
                <th>What is sent</th>
                <th>To</th>
                <th>How to switch it off</th>
              </tr>
            </thead>
            <tbody>
              {REQUESTS.map(([what, ...cells]) => (
                <tr key={what}>
                  <td>{what}</td>
                  {cells.map((cell) => (
                    <td key={cell} className="hn-muted">
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="hn-muted">
          This page is about the Vigil app; <a href={POLICY_URL}>its full privacy policy</a> also says what is stored where and how to delete it. The{" "}
          <a href={hubUrl("/privacy")}>HungerNet privacy policy</a> covers this website and HungerNet accounts.
        </p>
      </section>

      <section className="vg-prose-section">
        <h2>Antivirus warnings</h2>
        <p className="hn-muted">
          Vigil Inject loads itself into the game process, so some antivirus products may warn about it. Vigil Mod is loaded by the game's own
          mod loader. Neither hides or obfuscates anything or asks for administrator rights, and each release publishes{" "}
          <code className="hn-kbd">SHA256SUMS</code> so you can verify your download.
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
        not yet code-signed, so Windows SmartScreen may show "Unknown publisher".
      </Callout>
    </div>
  );
}
