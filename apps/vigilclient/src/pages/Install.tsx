import { Callout, CopyField, PageHeader, usePageTitle } from "@hungernet/ui";
import { Link } from "react-router-dom";
import { LatestDownload } from "../components";

export function Install() {
  usePageTitle("Install", "Vigil");
  return (
    <div className="hn-container hn-container--narrow vg-page">
      <PageHeader title="Install Vigil" description="Vigil runs on Windows with Lunar Client for Minecraft 1.8.9. There's nothing else to install." />
      <ol className="hn-steps">
        <li>
          <h3>Download Vigil</h3>
          <p>
            Download <code className="hn-kbd">Vigil-&lt;version&gt;.exe</code> from the latest release. It's the only file you need.
          </p>
          <div style={{ marginTop: "var(--space-3)" }}>
            <LatestDownload size="sm" />
          </div>
        </li>
        <li>
          <h3>Verify it (optional)</h3>
          <p>
            Compare the file's hash with the <code className="hn-kbd">SHA256SUMS</code> published next to it on the{" "}
            <Link to="/download">download page</Link>. In PowerShell:
          </p>
          <CopyField label="PowerShell" value="Get-FileHash .\Vigil-<version>.exe" />
        </li>
        <li>
          <h3>Start Lunar Client, then run Vigil</h3>
          <p>
            Start Minecraft 1.8.9 in Lunar Client first, or Vigil will wait for it. Vigil finds the game, starts itself inside it and
            confirms when it's active. If an older Vigil is already running in the game, it asks you to restart Lunar Client instead of
            loading a second one.
          </p>
        </li>
        <li>
          <h3>Open it in game</h3>
          <p>
            Press <kbd className="hn-kbd">Right Shift</kbd> (rebindable) or type <code className="hn-kbd">/vigil</code>.
          </p>
        </li>
      </ol>

      <section className="hn-band" aria-labelledby="notes-title">
        <div className="hn-band-head">
          <h2 id="notes-title">Good to know</h2>
        </div>
        <div className="hn-stack" style={{ gap: "var(--space-4)" }}>
          <Callout title="Where Vigil keeps things">
            Settings and data live in <code className="hn-kbd">%LOCALAPPDATA%\Vigil</code> (Settings → Data opens it). The runtime is
            written once per version to <code className="hn-kbd">%LOCALAPPDATA%\Vigil\runtime</code>.
          </Callout>
          <Callout tone="warning" title="If your antivirus warns">
            Vigil loads itself into the game process, which some antivirus products flag. Read <Link to="/privacy">Privacy &amp; trust</Link>{" "}
            for exactly what it does, and verify your download with SHA256SUMS.
          </Callout>
          <Callout title="Self-check">
            <code className="hn-kbd">Vigil-&lt;version&gt;.exe --self-check report.json</code> checks that the file and the runtime inside it
            belong together, without starting anything.
          </Callout>
        </div>
      </section>
    </div>
  );
}
