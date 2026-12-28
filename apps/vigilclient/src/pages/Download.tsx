import { Badge, Button, Callout, CopyField, ErrorState, PageHeader, Skeleton, Tabs, usePageTitle } from "@hungernet/ui";
import { Download as DownloadIcon, ExternalLink, FileCheck } from "lucide-react";
import { Link } from "react-router-dom";
import { Fragment, useState } from "react";
import { EditionCard } from "../components";
import { useReleases } from "../releases";
import { useSuggestion, useSystem } from "../suggestion";
import {
  checksumsOf,
  downloadName,
  downloadPath,
  EDITION_IDS,
  EDITIONS,
  fileOf,
  findFile,
  formatDate,
  formatSize,
  hashCommand,
  RELEASES_URL,
  SYSTEM_IDS,
  SYSTEMS,
  systemsOf,
  type Edition,
  type System,
} from "../vigil";
import { PAGES, SITE } from "../sitePages";

export function Download() {
  const releases = useReleases();
  const { suggestion } = useSuggestion();
  const here = useSystem();
  const [verifyFor, setVerifyFor] = useState<System | null>(null);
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
          Not sure whether it fits? Look up your setup under <Link to="/compatibility">Compatibility</Link>. Having both does no harm: Vigil
          starts only once in a game.
        </p>
      </section>

      {latest && sums && (
        <section className="hn-band" aria-labelledby="verify-title">
          <div className="hn-band-head">
            <h2 id="verify-title">Verify your download</h2>
            <p>
              Compare the output with the line for your file in SHA256SUMS. Does your browser or antivirus warn you?{" "}
              <Link to="/antivirus">See what to do</Link>.
            </p>
          </div>
          <div className="vg-verify">
            <Tabs
              aria-label="Your system"
              value={verifyFor ?? here}
              onValueChange={setVerifyFor}
              items={SYSTEM_IDS.map((system) => ({
                value: system,
                label: SYSTEMS[system],
                content: (
                  <div className="vg-verify">
                    {EDITION_IDS.map((edition) => {
                      const file = fileOf(latest, edition, system);
                      return file && <CopyField key={edition} label={`the command for ${EDITIONS[edition].name}`} value={hashCommand(system, file.name)} />;
                    })}
                  </div>
                ),
              }))}
            />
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
          {EDITION_IDS.flatMap((edition) =>
            systemsOf(edition).map((system) => (
              <div key={`${edition}-${system}`} className="vg-link">
                <span>{downloadName(edition, system)}</span>
                <CopyField label={`the link to ${downloadName(edition, system)}`} value={`${SITE.origin}${downloadPath(edition, system)}`} />
              </div>
            )),
          )}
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
                    {EDITION_IDS.flatMap((edition) =>
                      systemsOf(edition).map((system) => {
                        const file = fileOf(release, edition, system);
                        return (
                          file && (
                            <a key={`${edition}-${system}`} href={file.browser_download_url} title={file.name}>
                              {downloadName(edition, system)}
                            </a>
                          )
                        );
                      }),
                    )}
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
  const here = useSystem();
  const file = releases && findFile(releases, edition, here);
  const others = systemsOf(edition).filter((system) => system !== here);
  const guide = new URLSearchParams({ edition, ...(edition === "inject" && { system: here }) });
  return (
    <footer>
      <Button asChild block size="lg" variant={fits ? "primary" : "secondary"} leadingIcon={<DownloadIcon />}>
        <a href={downloadPath(edition, here)}>Download {downloadName(edition, here)}</a>
      </Button>
      <p className="hn-hint">
        {file && `${file.name} · ${formatSize(file.size)} · `}
        <Link to={`/install?${guide}`}>How to install it</Link>
      </p>
      {edition === "inject" ? (
        <p className="hn-hint">
          Also for{" "}
          {others.map((system, index) => (
            <Fragment key={system}>
              {index > 0 && " and "}
              <a href={downloadPath(edition, system)} aria-label={`Download ${downloadName(edition, system)}`}>
                {SYSTEMS[system]}
              </a>
            </Fragment>
          ))}
          . On Linux it needs an x64 processor.
        </p>
      ) : (
        <p className="hn-hint">The same file for Windows, Linux and macOS.</p>
      )}
    </footer>
  );
}
