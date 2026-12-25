import { Badge, Button, IconButton, relativeTime, Skeleton } from "@hungernet/ui";
import { Download as DownloadIcon, Plug, Puzzle, RefreshCw } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useCoverage } from "./compatibility/load";
import { joinWords } from "./compatibility/model";
import { sourcePage, type Live } from "./live";
import { useReleases } from "./releases";
import { useSuggestion } from "./suggestion";
import { downloadPath, EDITION_IDS, EDITIONS, formatDate, type Edition, type LiveSource } from "./vigil";

export const EDITION_ICONS: Record<Edition, ReactNode> = { inject: <Plug />, mod: <Puzzle /> };

/** Download buttons for the newest version, the edition that fits this computer first. */
export function LatestDownload({ size = "lg", editions, showMeta = true }: { size?: "sm" | "lg"; editions?: Edition[]; showMeta?: boolean }) {
  const latest = useReleases().data?.[0];
  const { suggestion, pending } = useSuggestion();
  const shown = editions ?? suggestion?.order ?? EDITION_IDS;
  return (
    <div className="vg-latest">
      <div className="vg-latest-buttons">
        {shown.map((edition, index) =>
          pending && !editions ? (
            <Skeleton key={edition} width={220} height={size === "lg" ? 44 : 32} radius={10} />
          ) : (
            <Button key={edition} asChild size={size} variant={index === 0 ? "primary" : "secondary"} leadingIcon={<DownloadIcon />}>
              <a href={downloadPath(edition)}>Download {EDITIONS[edition].name}</a>
            </Button>
          ),
        )}
      </div>
      {showMeta && (
        <span className="vg-latest-meta">
          {latest && `${latest.tag_name}${latest.published_at ? ` · ${formatDate(latest.published_at)}` : ""} · `}
          {suggestion && `${suggestion.title} · `}
          <Link to="/download">Which one do I need?</Link>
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
  const { suggestion } = useSuggestion();
  // A hint only where the editions differ.
  const differs = suggestion?.fits.length === 1;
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
        {differs && (suggestion.fits.includes(edition) ? <Badge tone="accent">For {suggestion.system}</Badge> : <Badge>Not for {suggestion.system}</Badge>)}
      </header>
      <p>{pick}</p>
      <EditionCoverage edition={edition} />
      {children}
    </article>
  );
}

interface FreshnessProps {
  source: LiveSource;
  data: Live<unknown>;
  /** What the file says about itself, such as when it was edited. */
  detail?: string;
  failed: boolean;
  loading: boolean;
  onReload: () => void;
}

/** Where a page's data is from, and how old it is. */
export function Freshness({ source, data: { commit, checkedAt }, detail, failed, loading, onReload }: FreshnessProps) {
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => tick((count) => count + 1), 15_000);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <div className="vg-live" data-failed={failed || undefined}>
      <span className="vg-live-dot" aria-hidden="true" />
      <span>
        {failed ? "Can't reach GitHub, showing the last copy of " : "Live from "}
        <a href={sourcePage(source, commit)}>{source.file.split("/").pop()}</a>
        {commit && ` at ${commit.slice(0, 7)}`}
        {detail && ` · ${detail}`} · checked {relativeTime(checkedAt)}
      </span>
      <IconButton size="sm" variant="ghost" label="Check again" icon={<RefreshCw />} loading={loading} onClick={onReload} />
    </div>
  );
}

/** A screen of Vigil. `eager` for one that's in view when the page opens. */
export function Screenshot({ src, alt, caption, eager }: { src: string; alt: string; caption?: string; eager?: boolean }) {
  return (
    <figure className="vg-shot">
      <img src={src} alt={alt} width={1600} height={1000} loading={eager ? "eager" : "lazy"} fetchPriority={eager ? "high" : undefined} decoding="async" />
      {caption && <figcaption>{caption}</figcaption>}
    </figure>
  );
}
