import { Callout, PageHeader, usePageTitle } from "@hungernet/ui";
import { hubUrl } from "@hungernet/api-client";
import { Check } from "lucide-react";
import { REPO_URL } from "../releases";

const BEHAVIORS = [
  ["Opens the Lunar Client process with create-thread and memory-write rights", "To load Vigil into the game. It's how the product is delivered."],
  ["Loads its DLL with CreateRemoteThread(LoadLibraryW)", "The documented, least exotic way to load a DLL into another process."],
  ["Writes one DLL to disk from the executable", "Single-file distribution. Always %LOCALAPPDATA%\\Vigil\\runtime\\Vigil-<version>.dll, never a temporary or random path."],
  ["Patches SwapBuffers import-table slots in the game", "To draw its interface inside the game's frame."],
  ["Subclasses the game window", "To route keyboard and mouse to the menu."],
  ["Defines small Java classes in the game", "To host the menu screen and schedule work on the game thread."],
  ["HTTPS requests (identity tools only)", "Denickers. Off unless you enable them, and only for nicked players."],
];

export function Privacy() {
  usePageTitle("Privacy & trust", "Vigil");
  return (
    <div className="hn-container vg-page">
      <PageHeader title="Privacy & trust" description="What Vigil does on your computer, what it never does, and how to check for yourself." />

      <section className="vg-prose-section">
        <h2>Privacy</h2>
        <ul className="hn-checklist">
          <li>
            <Check aria-hidden="true" /> No analytics, telemetry, usage tracking or automatic reports.
          </li>
          <li>
            <Check aria-hidden="true" /> The network is used only by the denickers you enable, only for nicked players, and only with Mojang's
            public profile service and (with your key) Bordic.
          </li>
          <li>
            <Check aria-hidden="true" /> Everything else stays on your computer, in <code className="hn-kbd">%LOCALAPPDATA%\Vigil</code>.
          </li>
          <li>
            <Check aria-hidden="true" /> No HungerNet account or sign-in in the app, ever. Signing in on this website is optional and is never
            needed to download or use Vigil.
          </li>
        </ul>
        <p className="hn-muted">
          This page is about the Vigil app. The <a href={hubUrl("/privacy")}>HungerNet privacy policy</a> covers this website and HungerNet
          accounts.
        </p>
      </section>

      <section className="vg-prose-section">
        <h2>Antivirus warnings</h2>
        <p className="hn-muted">
          Vigil loads itself into the game process, the same technique every in-game mod loader uses, so some antivirus products may warn
          about it. Vigil does not hide or obfuscate anything: it writes one file, never asks for administrator rights, and each release
          publishes <code className="hn-kbd">SHA256SUMS</code> so you can verify your download.
        </p>
        <div className="hn-table-wrap">
          <table className="hn-table">
            <thead>
              <tr>
                <th>What Vigil does</th>
                <th>Why</th>
              </tr>
            </thead>
            <tbody>
              {BEHAVIORS.map(([what, why]) => (
                <tr key={what}>
                  <td>{what}</td>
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
          process hollowing. The runtime is embedded uncompressed so security tools can scan it byte for byte.
        </p>
      </section>

      <Callout title="Check it yourself">
        The full source, build instructions and the trust audit are public in the <a href={REPO_URL}>Vigil repository</a>. Releases are
        not yet code-signed, so Windows SmartScreen may show "Unknown publisher".
      </Callout>
    </div>
  );
}
