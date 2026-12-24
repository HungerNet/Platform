import { Button, DiscordIcon, usePageTitle } from "@hungernet/ui";
import { PageHero } from "../components/Showcase";
import { CircleHelp, TriangleAlert } from "lucide-react";
import { Link } from "react-router-dom";
import { DISCORD_URL } from "../project";
import { PAGES } from "../sitePages";

const TROUBLESHOOTING = [
  { heading: "The Open in Modrinth App button isn't working", detail: "Make sure the Modrinth App is installed. You can also download the .mrpack file and import it into your launcher." },
  { heading: "Lower FPS after installing", detail: "Remove conflicting rendering mods (OptiFabric, Canvas, etc.) that override Sodium." },
  { heading: "Game crashes on launch", detail: "Open the instance logs in the Modrinth App and look for a failing mod in the stack trace." },
  { heading: "Other issues", detail: "Ask in the OptiFine for Fabric Discord. Happy to help." },
];

export function Install() {
  usePageTitle(PAGES["/install"].title);
  return (
    <>
      <PageHero eyebrow="Install" title="Installation guide" description="Install OptiFine for Fabric with the Modrinth App." />
    <div className="hn-container hn-container--narrow off-page">
      <ol className="hn-steps">
        <li>
          <h3>Install the Modrinth App</h3>
          <p>
            Download the <a href="https://modrinth.com/app">Modrinth App</a> for Windows, macOS, or Linux, run the installer, and open
            the app. It manages your Minecraft instances and modpacks for you.
          </p>
        </li>
        <li>
          <h3>Pick a version</h3>
          <p>
            Go to the <Link to="/download">download page</Link> and use the filters to choose the version that matches your Minecraft
            version.
          </p>
        </li>
        <li>
          <h3>Open it in the Modrinth App</h3>
          <p>
            Select <strong>Open in Modrinth App</strong>. The app opens and installs OptiFine for Fabric as a new instance.
          </p>
        </li>
        <li>
          <h3>Launch the instance</h3>
          <p>
            When installation finishes, select <strong>Play</strong> in the Modrinth App. All mod loading is handled for you; there's
            no manual file management.
          </p>
        </li>
      </ol>

      <section className="hn-band" aria-labelledby="trouble-title">
        <div className="hn-band-head">
          <span className="hn-eyebrow">Common issues</span>
          <h2 id="trouble-title">Troubleshooting</h2>
        </div>
        <ul className="off-trouble">
          {TROUBLESHOOTING.map((item) => (
            <li key={item.heading}>
              <TriangleAlert aria-hidden="true" />
              <div>
                <strong>{item.heading}</strong>
                <p>{item.detail}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <div className="hn-cta">
        <div>
          <h2>Still stuck?</h2>
          <p>Ask in the Discord server or read the FAQ.</p>
        </div>
        <div className="hn-cluster">
          <Button asChild variant="primary" leadingIcon={<DiscordIcon />}>
            <a href={DISCORD_URL}>Join Discord</a>
          </Button>
          <Button asChild leadingIcon={<CircleHelp />}>
            <Link to="/help">FAQ</Link>
          </Button>
        </div>
      </div>
    </div>
    </>
  );
}
