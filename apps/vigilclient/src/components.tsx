import { Button, Skeleton } from "@hungernet/ui";
import { Download as DownloadIcon, Plug, Puzzle } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { useCoverage } from "./compatibility/load";
import { joinWords } from "./compatibility/model";
import { EDITION_IDS, EDITIONS, fileOf, formatDate, RELEASES_URL, useReleases, type Edition } from "./releases";

export const EDITION_ICONS: Record<Edition, ReactNode> = { inject: <Plug />, mod: <Puzzle /> };

/** Download buttons for the latest release, one per edition; they fall back to the GitHub releases page. */
export function LatestDownload({ size = "lg", editions = EDITION_IDS, showMeta = true }: { size?: "sm" | "lg"; editions?: Edition[]; showMeta?: boolean }) {
  const releases = useReleases();
  const latest = releases.data?.[0];
  if (!releases.data && !releases.error) {
    return (
      <div className="vg-latest">
        <div className="vg-latest-buttons">
          {editions.map((edition) => (
            <Skeleton key={edition} width={220} height={size === "lg" ? 44 : 32} radius={10} />
          ))}
        </div>
      </div>
    );
  }
  return (
    <div className="vg-latest">
      <div className="vg-latest-buttons">
        {editions.map((edition, index) => (
          <Button key={edition} asChild size={size} variant={index === 0 ? "primary" : "secondary"} leadingIcon={<DownloadIcon />}>
            <a href={(latest && fileOf(latest, edition)?.browser_download_url) ?? RELEASES_URL}>Download {EDITIONS[edition].name}</a>
          </Button>
        ))}
      </div>
      {showMeta && latest && (
        <span className="vg-latest-meta">
          {latest.tag_name}
          {latest.published_at && ` · ${formatDate(latest.published_at)}`} · <Link to="/download">Which one do I need?</Link>
        </span>
      )}
    </div>
  );
}

/** What an edition works with, live from Vigil's compatibility.json. Shows nothing if that can't be loaded. */
export function EditionCoverage({ edition }: { edition: Edition }) {
  const coverage = useCoverage(edition);
  if (!coverage) return null;
  return (
    <dl className="vg-coverage">
      {coverage.systems.map((system) => (
        <div key={system.id}>
          <dt>{system.name}</dt>
          <dd>Minecraft {system.versions}</dd>
        </div>
      ))}
      <div>
        <dt>Clients</dt>
        <dd>{joinWords(coverage.clients)}</dd>
      </div>
      <div>
        <dt>Loaders</dt>
        <dd>{joinWords(coverage.loaders)}</dd>
      </div>
    </dl>
  );
}

/** One edition of Vigil: what it is, whom it's for and what it works with. */
export function EditionCard({ edition, headingLevel: Heading = "h3", children }: { edition: Edition; headingLevel?: "h2" | "h3"; children?: ReactNode }) {
  const { name, what, pick } = EDITIONS[edition];
  return (
    <article className="vg-edition">
      <header>
        <span className="hn-feature-icon" aria-hidden="true">
          {EDITION_ICONS[edition]}
        </span>
        <div>
          <Heading>{name}</Heading>
          <p>{what}</p>
        </div>
      </header>
      <p>{pick}</p>
      <EditionCoverage edition={edition} />
      {children}
    </article>
  );
}

export function Screenshot({ src, alt, caption }: { src: string; alt: string; caption?: string }) {
  return (
    <figure className="vg-shot">
      <img src={src} alt={alt} loading="lazy" decoding="async" />
      {caption && <figcaption>{caption}</figcaption>}
    </figure>
  );
}
