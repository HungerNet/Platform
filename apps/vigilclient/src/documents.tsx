/**
 * Vigil's releases, what it works with and what it was tried against as HTML, which the Worker puts into the page for
 * readers without JavaScript. The changelog's parts and classes are those of pages/Changelog.tsx.
 */
import type { GithubRelease } from "@hungernet/api-client";
import { Badge, Markdown } from "@hungernet/ui/document";
import { renderToStaticMarkup } from "react-dom/server";
import { cellsOf, coverageOf, isVigilVersion, joinWords, type Compatibility } from "./compatibility/model";
import type { TriedAgainst } from "./tried/model";
import { VersionResults } from "./tried/Results";
import { EDITION_IDS, EDITIONS, formatDate } from "./vigil";

export function changelog(releases: readonly GithubRelease[]): string {
  return renderToStaticMarkup(
    <ol className="vg-changelog">
      {releases.map((release, index) => (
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
    </ol>,
  );
}

/** What each edition works with, in words: the full table is the app's. */
export function summary(file: Compatibility, releases: readonly GithubRelease[] | null): string {
  const latest = releases?.[0]?.tag_name;
  const cells = cellsOf(file, latest && isVigilVersion(latest) ? latest : null);
  return renderToStaticMarkup(
    <div className="hn-prose">
      {EDITION_IDS.map((edition) => {
        const { systems, clients, loaders } = coverageOf(file, cells, edition);
        return (
          systems.length > 0 && (
            <section key={edition}>
              <h2>{EDITIONS[edition].name}</h2>
              <ul>
                {systems.map((system) => (
                  <li key={system.id}>
                    {system.name}: Minecraft {system.versions}
                  </li>
                ))}
                <li>Clients: {joinWords(clients)}</li>
                <li>Mod loaders: {joinWords(loaders)}</li>
              </ul>
            </section>
          )
        );
      })}
    </div>,
  );
}

/** Every version of Minecraft below the other, where the app has tabs. */
export function tries(file: TriedAgainst): string {
  return renderToStaticMarkup(
    <>
      {file.versions.map((version) => (
        <section key={version.minecraft} className="vg-prose-section">
          <h2>Minecraft {version.minecraft}</h2>
          <VersionResults version={version} results={file.results} />
        </section>
      ))}
    </>,
  );
}
