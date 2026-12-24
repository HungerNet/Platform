/**
 * The versions as HTML, which the Worker puts into the page for readers without JavaScript. The
 * parts and classes are those of pages/Download.tsx and pages/DownloadVersion.tsx.
 */
import { getPackVersion, type ModrinthVersion } from "@hungernet/api-client";
import { clip, type PageMeta } from "@hungernet/api-client/preview";
import { breadcrumbs } from "@hungernet/api-client/schema";
import { sitemapXml } from "@hungernet/api-client/sitemap";
import { Badge, Markdown } from "@hungernet/ui/document";
import { renderToStaticMarkup } from "react-dom/server";
import { PACK, SITE } from "./sitePages";
import { MODRINTH_URL, packFile, versionTitle } from "./versions";

const dateOnly = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" });
const dateOf = (version: ModrinthVersion) => (version.date_published ? dateOnly.format(new Date(version.date_published)) : "");
const pathOf = (version: ModrinthVersion) => `/download/${encodeURIComponent(version.id)}`;

/** The fixed pages and one for every version. */
export function sitemap(versions: readonly ModrinthVersion[]): string {
  return sitemapXml(SITE.origin, [
    ...Object.keys(SITE.pages).map((path) => ({ path })),
    ...versions.map((version) => ({ path: pathOf(version), updated_at: version.date_published })),
  ]);
}

export function versionList(versions: readonly ModrinthVersion[]): string {
  return renderToStaticMarkup(
    <ul className="off-version-list">
      {versions.map((version) => (
        <li key={version.id}>
          <a className="off-version" href={pathOf(version)}>
            <span className="off-version-pack">{getPackVersion(version.version_number)}</span>
            <span className="off-version-main">
              <strong>Minecraft {version.game_versions?.[0] ?? "?"}</strong>
              <span className="hn-muted">{[version.version_number, dateOf(version)].filter(Boolean).join(" · ")}</span>
            </span>
          </a>
        </li>
      ))}
    </ul>,
  );
}

export function versionMeta(version: ModrinthVersion): PageMeta {
  const games = version.game_versions?.join(", ") ?? "";
  return {
    title: versionTitle(version),
    description: clip(`OptiFine for Fabric ${version.version_number} for Minecraft ${games}${version.date_published ? `, released ${dateOf(version)}` : ""}: download, changelog and the Modrinth App.`),
    url: SITE.origin + pathOf(version),
    image: SITE.origin + SITE.image,
    schema: [
      breadcrumbs(SITE, [["Download", "/download"], [version.version_number, pathOf(version)]]),
      {
        ...PACK,
        url: SITE.origin + pathOf(version),
        softwareVersion: version.version_number,
        softwareRequirements: games ? `Minecraft ${games}, Fabric` : undefined,
        datePublished: version.date_published,
        downloadUrl: packFile(version)?.url,
      },
    ],
  };
}

export function versionDocument(version: ModrinthVersion): string {
  const file = packFile(version);
  return renderToStaticMarkup(
    <div className="hn-container hn-container--narrow off-page">
      <p>
        <a href="/download">Download</a> / {version.version_number}
      </p>
      <header className="off-version-head">
        <h1>OptiFine for Fabric {getPackVersion(version.version_number)}</h1>
        <div className="hn-cluster">
          <Badge>Minecraft {version.game_versions?.join(", ")}</Badge>
          <span className="hn-subtle">{dateOf(version)}</span>
        </div>
      </header>
      <p>
        {file?.url && <a href={file.url}>Download .mrpack</a>} <a href={`${MODRINTH_URL}/version/${encodeURIComponent(version.id)}`}>View on Modrinth</a>
      </p>
      <section className="off-changelog">
        <h2>Changelog</h2>
        {version.changelog?.trim() ? <Markdown text={version.changelog} /> : <p className="hn-muted">No changelog provided.</p>}
      </section>
    </div>,
  );
}
