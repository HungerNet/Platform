import { Badge, Button, Callout, CopyField, ErrorState, PageHeader, Skeleton, usePageTitle } from "@hungernet/ui";
import { Download as DownloadIcon, ExternalLink, FileCheck } from "lucide-react";
import { Link } from "react-router-dom";
import { EditionCard } from "../components";
import { useReleases } from "../releases";
import { useSuggestion } from "../suggestion";
import { checksumsOf, downloadPath, EDITION_IDS, EDITIONS, fileOf, findFile, formatDate, formatSize, RELEASES_URL, type Edition } from "../vigil";
import { PAGES, SITE } from "../sitePages";

export function Download() {
  const releases = useReleases();
  const { suggestion } = useSuggestion();
  const latest = releases.data?.[0];
  usePageTitle(latest ? `Download Vigil ${latest.tag_name}` : PAGES["/download"].title);
  const sums = latest && checksumsOf(latest);

  return (
    <div className="hn-container vg-page">
      <PageHeader
        title="Download Vigil"
        description="Vigil comes in two versions that do the same in the game. Take one of them. Both are free and open source, straight from the project's GitHub releases."
      />
      <section aria-labelledby="latest-title">
        <div className="vg-release-head">
          {latest ? (
            <>
              <h2 id="latest-title">{latest.name || latest.tag_name}</h2>
              <Badge tone="accent">Latest</Badge>
              {latest.prerelease && <Badge tone="warning">Pre-release</Badge>}
              {latest.published_at && <span className="hn-muted">{formatDate(latest.published_at)}</span>}
              <span className="vg-release-actions">
                <a href={latest.html_url}>Release notes</a>
              </span>
            </>
          ) : (
            <h2 id="latest-title">{releases.error || releases.data ? "Latest version" : <Skeleton width={180} height={28} />}</h2>
          )}
        </div>
        {suggestion && (
          <Callout className="vg-suggestion" title={suggestion.title}>
            {suggestion.text}
          </Callout>
        )}
        <div className="vg-editions">
          {(suggestion?.order ?? EDITION_IDS).map((edition) => (
            <EditionCard key={edition} edition={edition}>
              <EditionDownload edition={edition} fits={!suggestion || suggestion.fits.length === 0 || suggestion.fits.includes(edition)} />
            </EditionCard>
          ))}
        </div>
        <p className="hn-hint vg-editions-note">
          Not sure whether it fits? Look up your setup under <Link to="/compatibility">Compatibility</Link>. Having both does no harm: Vigil Inject
          leaves a game alone that already has the mod.
        </p>
      </section>

      {latest && sums && (
        <section className="hn-band" aria-labelledby="verify-title">
          <div className="hn-band-head">
            <h2 id="verify-title">Verify your download</h2>
            <p>Compare the output with the line for your file in SHA256SUMS.</p>
          </div>
          <div className="vg-verify">
            {EDITION_IDS.map((edition) => {
              const file = fileOf(latest, edition);
              return file && <CopyField key={edition} label={`the PowerShell command for ${EDITIONS[edition].name}`} value={`Get-FileHash .\\${file.name}`} />;
            })}
            {fileOf(latest, "mod") && <CopyField label="the Linux command for Vigil Mod" value={`sha256sum ${fileOf(latest, "mod")?.name}`} />}
            <Button asChild leadingIcon={<FileCheck />}>
              <a href={sums.browser_download_url}>SHA256SUMS</a>
            </Button>
          </div>
        </section>
      )}

      <section className="hn-band" aria-labelledby="links-title">
        <div className="hn-band-head">
          <h2 id="links-title">Links to share</h2>
          <p>These always download the newest version.</p>
        </div>
        <div className="vg-verify">
          {EDITION_IDS.map((edition) => (
            <CopyField key={edition} label={`the link to ${EDITIONS[edition].name}`} value={`${SITE.origin}${downloadPath(edition)}`} />
          ))}
        </div>
      </section>

      {releases.error && !releases.data ? (
        <ErrorState
          bordered
          title="Couldn't load the list of versions"
          error={releases.error}
          onRetry={releases.retry}
          actions={
            <Button asChild trailingIcon={<ExternalLink />}>
              <a href={RELEASES_URL}>Open releases on GitHub</a>
            </Button>
          }
        />
      ) : (
        releases.data &&
        releases.data.length > 1 && (
          <section className="hn-band" aria-labelledby="older-title">
            <div className="hn-band-head">
              <h2 id="older-title">Earlier versions</h2>
              <p>
                Published versions are never replaced. See the <Link to="/changelog">changelog</Link> for what changed.
              </p>
            </div>
            <ul className="vg-release-list">
              {releases.data.slice(1, 16).map((release) => (
                <li key={release.id}>
                  <span className="vg-release-tag">{release.tag_name}</span>
                  <span className="hn-muted">{formatDate(release.published_at)}</span>
                  <span className="vg-release-actions">
                    {EDITION_IDS.map((edition) => {
                      const file = fileOf(release, edition);
                      return (
                        file && (
                          <a key={edition} href={file.browser_download_url} title={file.name}>
                            {EDITIONS[edition].name}
                          </a>
                        )
                      );
                    })}
                    <a href={release.html_url}>Notes</a>
                  </span>
                </li>
              ))}
            </ul>
            <p className="hn-hint" style={{ marginTop: "var(--space-3)" }}>
              <a href={RELEASES_URL}>All releases on GitHub</a>
            </p>
          </section>
        )
      )}
    </div>
  );
}

function EditionDownload({ edition, fits }: { edition: Edition; fits: boolean }) {
  const releases = useReleases().data;
  const file = releases && findFile(releases, edition);
  return (
    <footer>
      <Button asChild block size="lg" variant={fits ? "primary" : "secondary"} leadingIcon={<DownloadIcon />}>
        <a href={downloadPath(edition)}>Download {EDITIONS[edition].name}</a>
      </Button>
      <p className="hn-hint">
        {file && `${file.name} · ${formatSize(file.size)} · `}
        <Link to={`/install?edition=${edition}`}>How to install it</Link>
      </p>
    </footer>
  );
}
