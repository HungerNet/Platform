import { Callout, CopyField, FaqAccordion, PageHeader, Tabs, usePageTitle, type FaqItem } from "@hungernet/ui";
import { Fragment, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { DataFolder, EditionCoverage, LatestDownload } from "../components";
import { useSystem } from "../suggestion";
import { EDITION_IDS, EDITIONS, hashCommand, isSystem, SYSTEM_IDS, SYSTEMS, type Edition, type System } from "../vigil";
import { PAGES } from "../sitePages";

const GUIDES: Record<Edition, () => ReactNode> = {
  inject: InjectGuide,
  mod: ModGuide,
};

export function Install() {
  const [params, setParams] = useSearchParams();
  const edition = params.get("edition") === "mod" ? "mod" : "inject";
  const system = params.get("system");
  usePageTitle(edition === "mod" ? "Install Vigil Mod" : isSystem(system) ? `Install Vigil Inject on ${SYSTEMS[system]}` : PAGES["/install"].title);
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

const SHELLS: Record<System, string> = {
  windows: "In PowerShell",
  linux: "In a terminal",
  macos: "In Terminal",
};

function VerifyStep({ edition, systems }: { edition: Edition; systems: System[] }) {
  return (
    <li>
      <h3>Verify it (optional)</h3>
      <p>
        Compare the file's hash with the <code className="hn-kbd">SHA256SUMS</code> published next to it on the <Link to="/download">download page</Link>.
      </p>
      {systems.map((system) => (
        <Fragment key={system}>
          <p>
            {SHELLS[system]}
            {systems.length > 1 && ` on ${SYSTEMS[system]}`}:
          </p>
          <CopyField label={`the command for ${SYSTEMS[system]}`} value={hashCommand(system, EDITIONS[edition].files[system])} />
        </Fragment>
      ))}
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

const INJECT_GUIDES: Record<System, () => ReactNode> = {
  windows: InjectOnWindows,
  linux: () => <InjectOnUnix system="linux" />,
  macos: () => <InjectOnUnix system="macos" />,
};

function InjectGuide() {
  const [params, setParams] = useSearchParams();
  const here = useSystem();
  const asked = params.get("system");
  return (
    <>
      <EditionCoverage edition="inject" />
      <Tabs
        aria-label="Your system"
        keepMounted
        value={isSystem(asked) ? asked : here}
        onValueChange={(system) => setParams({ system }, { replace: true })}
        items={SYSTEM_IDS.map((id) => {
          const Guide = INJECT_GUIDES[id];
          return { value: id, label: SYSTEMS[id], content: <Guide /> };
        })}
      />
    </>
  );
}

function DownloadInject({ system, children }: { system: System; children: ReactNode }) {
  return (
    <li>
      <h3>Download Vigil Inject</h3>
      <p>
        Download <code className="hn-kbd">{EDITIONS.inject.files[system]}</code> from the latest release. {children}
      </p>
      <div style={{ marginTop: "var(--space-3)" }}>
        <LatestDownload size="sm" editions={["inject"]} system={system} showMeta={false} />
      </div>
    </li>
  );
}

function InjectOnWindows() {
  return (
    <>
      <div className="vg-install-note">
        <Callout tone="warning" title="If your antivirus warns">
          Vigil Inject loads itself into the game process, which some antivirus products flag. See <Link to="/antivirus">what to do about each warning</Link>,
          and <Link to="/privacy">Privacy &amp; trust</Link> for exactly what Vigil does.
        </Callout>
      </div>
      <ol className="hn-steps">
        <DownloadInject system="windows">It's the only file you need.</DownloadInject>
        <VerifyStep edition="inject" systems={["windows"]} />
        <li>
          <h3>Run it</h3>
          <p>
            Vigil asks whether to install itself. Installed, it waits beside the clock and connects by itself whenever a supported Minecraft starts. Or choose{" "}
            <strong>Only this time</strong>: Vigil waits in its window for the game and leaves nothing installed.
          </p>
          <p>If an older Vigil is already running in the game, it asks you to restart the game instead of loading a second one.</p>
        </li>
        <OpenStep />
      </ol>
      <Notes
        items={[
          {
            question: "Where Vigil keeps things",
            answer: (
              <>
                Installing copies the one file to <code className="hn-kbd">%LOCALAPPDATA%\Programs\Vigil</code> and needs no administrator rights. Settings and
                data live in <code className="hn-kbd">%LOCALAPPDATA%\Vigil</code> (Settings → Data opens it).
              </>
            ),
          },
          {
            question: "Other programs in the game",
            answer: (
              <>
                If others have to be in the game first, switch on <strong>Ask before connecting</strong> in the menu of Vigil's icon. Then Vigil asks each time.
              </>
            ),
          },
          {
            question: "Updating and removing",
            answer: (
              <>
                An installed Vigil can look for a new version every few hours, if you agree. Choose <strong>Update</strong> and it takes the new one from
                GitHub, but only if it is signed with Vigil's own key. To remove Vigil, use Windows' list of apps or the icon beside the clock.
              </>
            ),
          },
          {
            question: "Self-check",
            answer: (
              <>
                <code className="hn-kbd">{EDITIONS.inject.files.windows} --self-check report.json</code> checks that the file and the runtime inside it belong
                together, without starting anything.
              </>
            ),
          },
        ]}
      />
    </>
  );
}

const JAVA_LINE: Record<Exclude<System, "windows">, string> = {
  linux: "-javaagent:/home/you/.local/share/Vigil/Vigil-Inject.jar",
  macos: "-javaagent:/Users/you/Library/Vigil/Vigil-Inject.jar",
};

const UNIX_PROGRAM: Record<Exclude<System, "windows">, string> = {
  linux: "./Vigil-Inject-<version>-linux",
  macos: "/Applications/Vigil.app/Contents/MacOS/vigil-inject",
};

function InjectOnUnix({ system }: { system: "linux" | "macos" }) {
  const linux = system === "linux";
  return (
    <>
      <div className="vg-install-note">
        <Callout title="New on this system">
          Vigil Inject for {SYSTEMS[system]} was tried by GitHub's computers in the real game, but hardly by people yet.{" "}
          <Link to={`/compatibility?edition=inject&system=${system}`}>See what was tested</Link>, and <Link to="/help#report">tell us how it goes</Link>.
        </Callout>
      </div>
      <ol className="hn-steps">
        <DownloadInject system={system}>
          {linux ? "It's the only file you need, for computers with an x64 processor." : "It works on Macs with Apple's processors and with Intel's."}
        </DownloadInject>
        <VerifyStep edition="inject" systems={[system]} />
        {linux ? (
          <li>
            <h3>Allow it to run</h3>
            <p>Right click the file → Properties → Executable, or in a terminal:</p>
            <CopyField label="the command that allows it to run" value="chmod +x Vigil-Inject-*-linux" />
          </li>
        ) : (
          <li>
            <h3>Allow it to run</h3>
            <p>
              Open the file, and then <strong>Vigil</strong> in it. macOS refuses the first time, because Vigil is not registered with Apple: open System
              Settings → Privacy &amp; Security and choose <strong>Open Anyway</strong>.
            </p>
          </li>
        )}
        <li>
          <h3>Run it</h3>
          <p>
            Open it{linux ? "" : " again"}. Vigil asks whether to install itself. Installed, it is{" "}
            {linux ? "in your applications menu, waits in the background" : "among your applications, waits in the menu bar"} and connects by itself whenever
            Minecraft starts. Or choose <strong>Only this time</strong>: Vigil waits in its window for the game and leaves nothing installed.
          </p>
          <p>Lunar Client lets Vigil in only through its launcher, as described under Good to know.</p>
        </li>
        <OpenStep />
      </ol>
      <Notes
        items={[
          {
            question: linux ? "Vigil's icon" : "Vigil's icon in the menu bar",
            answer: (
              <>
                {linux && (
                  <>
                    While Vigil waits, its icon is beside the clock. GNOME shows such icons only with the extension{" "}
                    <a href="https://extensions.gnome.org/extension/615/appindicator-support/">AppIndicator</a>; Vigil works without it too.{" "}
                  </>
                )}
                If other programs have to be in the game first, switch on <strong>Ask before connecting</strong> in the icon's menu. Then Vigil asks each time.
              </>
            ),
          },
          {
            question: "Lunar Client, and other games that let nothing in",
            answer: (
              <>
                <p>
                  Java can start Vigil together with the game. Nobody has tried this with Lunar Client yet. Run{" "}
                  <code className="hn-kbd">{UNIX_PROGRAM[system]} --install</code> once in a terminal. It puts Vigil's file where it stays and shows a line such
                  as <code className="hn-kbd">{JAVA_LINE[system]}</code>. Write the line it shows into your launcher's JVM arguments, behind what is there
                  already and with a space before it.
                </p>
              </>
            ),
          },
          {
            question: "Updating",
            answer: (
              <>
                An installed Vigil can look for a new version every few hours, if you agree. It tells you about it and opens the download page. Then run the new
                version. If your launcher starts Vigil, run it with <code className="hn-kbd">--install</code>; the line stays the same.
              </>
            ),
          },
          {
            question: "Removing",
            answer: (
              <>
                {linux ? "Right click Vigil in your applications menu, or use the menu of its icon." : "Choose Remove Vigil… in the menu of its icon."} If you
                wrote Vigil's line into your launcher, <strong>take that out first</strong>: Java doesn't start a game whose file is missing.
              </>
            ),
          },
          {
            question: "Where Vigil keeps things",
            answer: (
              <>
                {linux ? (
                  <>
                    The program is one file in <code className="hn-kbd">~/.local/lib/vigil</code> and needs no password. Settings and data are in{" "}
                    <code className="hn-kbd">~/.local/share/Vigil</code>.
                  </>
                ) : (
                  <>
                    Settings and data live in <code className="hn-kbd">~/Library/Application Support/Vigil</code>, the file that the game loads in{" "}
                    <code className="hn-kbd">~/Library/Vigil</code>.
                  </>
                )}
              </>
            ),
          },
          {
            question: "Several games at once",
            answer: (
              <>
                In a terminal, <code className="hn-kbd">--list</code> shows the games that are open, and <code className="hn-kbd">--pid NUMBER</code> connects
                to one of them without a window.
              </>
            ),
          },
        ]}
      />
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
            <a href="https://files.minecraftforge.net/">Forge</a> for your version of Minecraft. For 1.8.9, Fabric comes from{" "}
            <a href="https://legacyfabric.net/">Legacy Fabric</a>. Vigil needs no other mod.
          </p>
        </li>
        <li>
          <h3>Download Vigil Mod</h3>
          <p>
            Download <code className="hn-kbd">{EDITIONS.mod.files.windows}</code> from the latest release. One file serves every loader, version and system.
          </p>
          <div style={{ marginTop: "var(--space-3)" }}>
            <LatestDownload size="sm" editions={["mod"]} showMeta={false} />
          </div>
        </li>
        <VerifyStep edition="mod" systems={SYSTEM_IDS} />
        <li>
          <h3>Put it into your mods folder</h3>
          <p>
            Move the file into the folder <code className="hn-kbd">mods</code> of your game, then start the game. Vigil starts with it.
          </p>
        </li>
        <OpenStep />
      </ol>
      <Notes
        items={[
          {
            question: "Where Vigil keeps things",
            answer: (
              <>
                Settings and data live in <DataFolder />. Vigil Inject uses the same folder.
              </>
            ),
          },
          {
            question: "Updating",
            answer: (
              <>
                Vigil says in the chat when there is a new version. Settings → About gets it, and it starts with your next game. The file in your mods folder
                stays as it is, unless you switch on <strong>Replace the file in mods, too</strong>. Now and then a version needs a new file; then Vigil opens
                its download page.
              </>
            ),
          },
          {
            question: "Removing",
            answer: <>Delete the file from your mods folder.</>,
          },
          {
            question: "Other programs in the game",
            answer: (
              <>
                If others have to be in the game first, switch on <strong>Settings → General → Wait for the key that opens Vigil</strong>. From the next start
                on, Vigil leaves the game alone until you press that key.
              </>
            ),
          },
          {
            question: "If Vigil doesn't appear",
            answer: (
              <>
                The game starts without Vigil if something is wrong, and its log says why in a line that begins with <code className="hn-kbd">[Vigil]</code>.
                Check first that your setup is under <Link to="/compatibility?edition=mod">Compatibility</Link>.
              </>
            ),
          },
        ]}
      />
    </>
  );
}

/** What only some people need, closed until they look for it. */
function Notes({ items }: { items: FaqItem[] }) {
  return (
    <section className="hn-band" aria-label="Good to know">
      <div className="hn-band-head">
        <h2>Good to know</h2>
      </div>
      <FaqAccordion items={items} sections />
    </section>
  );
}
