import { Badge, Breadcrumbs, Button, Callout, ErrorState, LoadingState, Markdown, ModrinthIcon, usePageTitle } from "@hungernet/ui";
import { Download, ExternalLink } from "lucide-react";
import { useState } from "react";
import { useParams } from "react-router-dom";
import { channelLabel, channelTone, formatDate, getPackVersion, MODRINTH_URL, useVersion } from "../project";

export function DownloadVersion() {
  const { version: id = "" } = useParams();
  const version = useVersion(id);
  const [appError, setAppError] = useState("");
  const data = version.data;
  usePageTitle(data ? `Download ${getPackVersion(data.version_number)} for ${data.game_versions?.[0] ?? ""}` : "Download", "OptiFine for Fabric");

  if (version.error) {
    const missing = String(version.error).includes("404");
    return (
      <ErrorState
        page
        title={missing ? "Version not found" : "Couldn't reach Modrinth"}
        error={version.error}
        onRetry={missing ? undefined : version.retry}
      />
    );
  }
  if (!data) return <LoadingState page label="Loading version…" />;

  const file = data.files?.find((entry) => (entry as { primary?: boolean }).primary) ?? data.files?.[0];
  const openInApp = () => {
    let opened = false;
    const onHide = () => {
      if (document.visibilityState === "hidden") opened = true;
    };
    document.addEventListener("visibilitychange", onHide);
    setAppError("");
    window.location.href = `modrinth://version/${data.id}`;
    window.setTimeout(() => {
      document.removeEventListener("visibilitychange", onHide);
      if (!opened) setAppError("The Modrinth App didn't open. It may not be installed on this device.");
    }, 900);
  };

  return (
    <div className="hn-container hn-container--narrow off-page">
      <Breadcrumbs items={[{ label: "Download", to: "/download" }, { label: data.version_number }]} />
      <header className="off-version-head">
        <h1>OptiFine for Fabric {getPackVersion(data.version_number)}</h1>
        <div className="hn-cluster">
          <Badge>Minecraft {data.game_versions?.join(", ")}</Badge>
          <Badge tone={channelTone(data)} dot>
            {channelLabel(data)}
          </Badge>
          {data.date_published && <span className="hn-subtle">{formatDate(data.date_published)}</span>}
        </div>
      </header>
      <div className="hn-cluster">
        <Button size="lg" variant="primary" leadingIcon={<ModrinthIcon />} onClick={openInApp}>
          Open in Modrinth App
        </Button>
        {file?.url && (
          <Button asChild size="lg" leadingIcon={<Download />}>
            <a href={file.url} download>
              Download .mrpack
            </a>
          </Button>
        )}
        <Button asChild size="lg" variant="ghost" trailingIcon={<ExternalLink />}>
          <a href={`${MODRINTH_URL}/version/${encodeURIComponent(data.id)}`}>View on Modrinth</a>
        </Button>
      </div>
      {appError && (
        <div style={{ marginTop: "var(--space-5)" }}>
        <Callout tone="danger" title="Couldn't open the Modrinth App">
          {appError}{" "}
          <a href="https://modrinth.com/app">Get the Modrinth App</a>, or download the .mrpack file and import it into your launcher.
        </Callout>
        </div>
      )}
      <section className="off-changelog" aria-labelledby="changelog">
        <h2 id="changelog">Changelog</h2>
        {data.changelog?.trim() ? <Markdown text={data.changelog} /> : <p className="hn-muted">No changelog provided.</p>}
      </section>
    </div>
  );
}
