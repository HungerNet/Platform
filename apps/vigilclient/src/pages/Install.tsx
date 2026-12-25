import { Callout, CopyField, PageHeader, Tabs, usePageTitle } from "@hungernet/ui";
import type { ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { EditionCoverage, LatestDownload } from "../components";
import { EDITION_IDS, EDITIONS, type Edition } from "../vigil";
import { PAGES } from "../sitePages";

const GUIDES: Record<Edition, () => ReactNode> = { inject: InjectGuide, mod: ModGuide };

export function Install() {
  const [params, setParams] = useSearchParams();
  const edition = params.get("edition") === "mod" ? "mod" : "inject";
  usePageTitle(edition === "mod" ? "Install Vigil Mod" : PAGES["/install"].title);
  return (
    <div className="hn-container hn-container--narrow vg-page">
      <PageHeader
        title="Install Vigil"
        description={
          <>
            Vigil Inject connects to the game from outside, Vigil Mod is loaded by your mod loader. In the game they do the same, so follow one of the two
            guides. <Link to="/compatibility">Check your setup</Link>
          </>
        }
      />
      <Tabs
        aria-label="Edition of Vigil"
        keepMounted
        value={edition}
        onValueChange={(next) => setParams(next === "mod" ? { edition: next } : {}, { replace: true })}
        items={EDITION_IDS.map((id) => {
          const Guide = GUIDES[id];
          return { value: id, label: EDITIONS[id].name, content: <Guide /> };
        })}
      />
    </div>
  );
}

function VerifyStep({ edition }: { edition: Edition }) {
  return (
    <li>
      <h3>Verify it (optional)</h3>
      <p>
        Compare the file's hash with the <code className="hn-kbd">SHA256SUMS</code> published next to it on the{" "}
        <Link to="/download">download page</Link>. In PowerShell:
      </p>
      <CopyField label="the PowerShell command" value={`Get-FileHash .\\${EDITIONS[edition].file}`} />
    </li>
  );
}

function OpenStep() {
  return (
    <li>
      <h3>Open it in game</h3>
      <p>
        Press <kbd className="hn-kbd">Right Shift</kbd> (rebindable) or type <code className="hn-kbd">/vigil</code>.
      </p>
    </li>
  );
}

function InjectGuide() {
  return (
    <>
      <EditionCoverage edition="inject" />
      <ol className="hn-steps">
        <li>
          <h3>Download Vigil Inject</h3>
          <p>
            Download <code className="hn-kbd">{EDITIONS.inject.file}</code> from the latest release. It's the only file you need.
          </p>
          <div style={{ marginTop: "var(--space-3)" }}>
            <LatestDownload size="sm" editions={["inject"]} showMeta={false} />
          </div>
        </li>
        <VerifyStep edition="inject" />
        <li>
          <h3>Run it</h3>
          <p>
            Vigil asks whether to install itself. Installed, it waits beside the clock and connects by itself whenever a supported Minecraft starts. Or
            choose <strong>Only this time</strong>: Vigil waits in its window for the game and leaves nothing installed.
          </p>
          <p>If an older Vigil is already running in the game, it asks you to restart the game instead of loading a second one.</p>
          <p>
            If other programs have to be in the game first, switch on <strong>Ask before connecting</strong> in the menu of Vigil's icon: then Vigil asks each
            time.
          </p>
        </li>
        <OpenStep />
      </ol>
      <Notes>
        <Callout title="Where Vigil keeps things">
          Installing copies the one file to <code className="hn-kbd">%LOCALAPPDATA%\Programs\Vigil</code> and needs no administrator rights. Settings
          and data live in <code className="hn-kbd">%LOCALAPPDATA%\Vigil</code> (Settings → Data opens it).
        </Callout>
        <Callout title="Updating and removing">
          An installed Vigil can look for a new version every few hours, if you agree. It tells you about it and opens the download page; it doesn't
          replace itself. To remove Vigil, use Windows' list of apps or the icon beside the clock.
        </Callout>
        <Callout tone="warning" title="If your antivirus warns">
          Vigil Inject loads itself into the game process, which some antivirus products flag. Read <Link to="/privacy">Privacy &amp; trust</Link> for
          exactly what it does, and verify your download with SHA256SUMS.
        </Callout>
        <Callout title="Self-check">
          <code className="hn-kbd">{EDITIONS.inject.file} --self-check report.json</code> checks that the file and the runtime inside it belong
          together, without starting anything.
        </Callout>
      </Notes>
    </>
  );
}

function ModGuide() {
  return (
    <>
      <EditionCoverage edition="mod" />
      <ol className="hn-steps">
        <li>
          <h3>Install a mod loader</h3>
          <p>
            Install <a href="https://fabricmc.net/use/">Fabric</a>, <a href="https://neoforged.net/">NeoForge</a> or{" "}
            <a href="https://files.minecraftforge.net/">Forge</a> for your version of Minecraft. For 1.8.9,
            Fabric comes from <a href="https://legacyfabric.net/">Legacy Fabric</a>. Vigil needs no other mod.
          </p>
        </li>
        <li>
          <h3>Download Vigil Mod</h3>
          <p>
            Download <code className="hn-kbd">{EDITIONS.mod.file}</code> from the latest release. One file serves every loader and version.
          </p>
          <div style={{ marginTop: "var(--space-3)" }}>
            <LatestDownload size="sm" editions={["mod"]} showMeta={false} />
          </div>
        </li>
        <VerifyStep edition="mod" />
        <li>
          <h3>Put it into your mods folder</h3>
          <p>
            Move the file into the folder <code className="hn-kbd">mods</code> of your game, then start the game. Vigil starts with it.
          </p>
        </li>
        <OpenStep />
      </ol>
      <Notes>
        <Callout title="Where Vigil keeps things">
          Settings and data live in <code className="hn-kbd">%LOCALAPPDATA%\Vigil</code>, on Linux in{" "}
          <code className="hn-kbd">~/.local/share/Vigil</code> and on macOS in <code className="hn-kbd">~/Library/Application Support/Vigil</code>. Vigil Inject uses the same folder.
        </Callout>
        <Callout title="Updating and removing">To update, replace the file in your mods folder. To remove Vigil, delete it.</Callout>
        <Callout title="If Vigil doesn't appear">
          The game starts without Vigil if something is wrong, and its log says why in a line that begins with{" "}
          <code className="hn-kbd">[Vigil]</code>. Check first that your setup is under <Link to="/compatibility?edition=mod">Compatibility</Link>.
        </Callout>
      </Notes>
    </>
  );
}

function Notes({ children }: { children: ReactNode }) {
  return (
    <section className="hn-band" aria-label="Good to know">
      <div className="hn-band-head">
        <h2>Good to know</h2>
      </div>
      <div className="hn-stack" style={{ gap: "var(--space-4)" }}>
        {children}
      </div>
    </section>
  );
}
