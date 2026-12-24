import { Badge, Button, ErrorState, LoadingState, Markdown, PageHeader, usePageTitle } from "@hungernet/ui";
import { ExternalLink } from "lucide-react";
import { useReleases } from "../releases";
import { formatDate, RELEASES_URL } from "../vigil";
import { PAGES } from "../sitePages";

export function Changelog() {
  usePageTitle(PAGES["/changelog"].title);
  const releases = useReleases();
  return (
    <div className="hn-container hn-container--narrow vg-page">
      <PageHeader
        title="Changelog"
        description="Release notes from Vigil's GitHub releases."
        actions={
          <Button asChild variant="ghost" trailingIcon={<ExternalLink />}>
            <a href={RELEASES_URL}>On GitHub</a>
          </Button>
        }
      />
      {releases.error && !releases.data ? (
        <ErrorState bordered title="Couldn't reach GitHub" error={releases.error} onRetry={releases.retry} />
      ) : !releases.data ? (
        // The Worker puts the releases here for readers without JavaScript (worker.ts).
        <div data-slot="releases">
          <LoadingState label="Loading releases…" />
        </div>
      ) : (
        <ol className="vg-changelog">
          {releases.data.map((release, index) => (
            <li key={release.id} id={release.tag_name}>
              <header>
                <h2>
                  <a href={`#${release.tag_name}`}>{release.name || release.tag_name}</a>
                </h2>
                <div className="hn-cluster">
                  {index === 0 && <Badge tone="accent">Latest</Badge>}
                  {release.prerelease && <Badge tone="warning">Pre-release</Badge>}
                  <span className="hn-subtle">{formatDate(release.published_at)}</span>
                </div>
              </header>
              {release.body?.trim() ? <Markdown text={release.body} /> : <p className="hn-muted">No notes for this release.</p>}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
