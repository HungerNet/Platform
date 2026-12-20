import { Badge, Button, CopyField, ErrorState, PageHeader, Skeleton, usePageTitle } from "@hungernet/ui";
import { Download as DownloadIcon, ExternalLink, FileCheck } from "lucide-react";
import { Link } from "react-router-dom";
import { checksumsOf, formatDate, formatSize, installerOf, RELEASES_URL, useReleases } from "../releases";

export function Download() {
  usePageTitle("Download", "Vigil");
  const releases = useReleases();
  const latest = releases.data?.[0];
  const asset = latest && installerOf(latest);
  const sums = latest && checksumsOf(latest);

  return (
    <div className="hn-container vg-page">
      <PageHeader
        title="Download Vigil"
        description="Windows · Lunar Client 1.8.9 · Free and open source. Builds come straight from the project's GitHub releases."
      />
      {releases.error ? (
        <ErrorState
          bordered
          title="Couldn't reach GitHub"
          error={releases.error}
          onRetry={releases.retry}
          actions={
            <Button asChild trailingIcon={<ExternalLink />}>
              <a href={RELEASES_URL}>Open releases on GitHub</a>
            </Button>
          }
        />
      ) : !releases.data ? (
        <div className="vg-release-card">
          <Skeleton width="30%" height={28} />
          <Skeleton width="50%" />
          <Skeleton width={220} height={44} radius={10} />
        </div>
      ) : !latest ? (
        <ErrorState bordered title="No releases yet" actions={<a href={RELEASES_URL}>GitHub releases</a>} />
      ) : (
        <>
          <section className="vg-release-card" aria-labelledby="latest-title">
            <div className="hn-cluster">
              <h2 id="latest-title">{latest.name || latest.tag_name}</h2>
              <Badge tone="accent">Latest</Badge>
              {latest.prerelease && <Badge tone="warning">Pre-release</Badge>}
            </div>
            <p className="hn-muted">
              {latest.tag_name}
              {latest.published_at && ` · published ${formatDate(latest.published_at)}`}
            </p>
            <div className="hn-cluster">
              {asset && (
                <Button asChild size="lg" variant="primary" leadingIcon={<DownloadIcon />}>
                  <a href={asset.browser_download_url}>
                    {asset.name} · {formatSize(asset.size)}
                  </a>
                </Button>
              )}
              {sums && (
                <Button asChild size="lg" leadingIcon={<FileCheck />}>
                  <a href={sums.browser_download_url}>SHA256SUMS</a>
                </Button>
              )}
              <Button asChild size="lg" variant="ghost" trailingIcon={<ExternalLink />}>
                <a href={latest.html_url}>Release notes</a>
              </Button>
            </div>
            {asset && (
              <div className="vg-verify">
                <CopyField label="Verify in PowerShell" value={`Get-FileHash .\\${asset.name}`} />
                <p className="hn-hint">
                  Compare the output with the line for {asset.name} in SHA256SUMS. New here? Read the <Link to="/install">install guide</Link>.
                </p>
              </div>
            )}
          </section>

          {releases.data.length > 1 && (
            <section className="hn-band" aria-labelledby="older-title">
              <div className="hn-band-head">
                <h2 id="older-title">Earlier versions</h2>
                <p>Published versions are never replaced. See the <Link to="/changelog">changelog</Link> for what changed.</p>
              </div>
              <ul className="vg-release-list">
                {releases.data.slice(1, 16).map((release) => {
                  const file = installerOf(release);
                  return (
                    <li key={release.id}>
                      <span className="vg-release-tag">{release.tag_name}</span>
                      <span className="hn-muted">{formatDate(release.published_at)}</span>
                      <span className="vg-release-actions">
                        {file && <a href={file.browser_download_url}>{file.name}</a>}
                        <a href={release.html_url}>Notes</a>
                      </span>
                    </li>
                  );
                })}
              </ul>
              <p className="hn-hint" style={{ marginTop: "var(--space-3)" }}>
                <a href={RELEASES_URL}>All releases on GitHub</a>
              </p>
            </section>
          )}
        </>
      )}
    </div>
  );
}
