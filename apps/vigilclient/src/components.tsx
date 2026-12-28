import { Badge, Button, Skeleton } from "@hungernet/ui";
import { Download as DownloadIcon, Plug, Puzzle } from "lucide-react";
import { useEffect, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import { useCoverage } from "./compatibility/load";
import { joinWords } from "./compatibility/model";
import { useReleases } from "./releases";
import { useSuggestion, useSystem } from "./suggestion";
import { downloadName, downloadPath, EDITION_IDS, EDITIONS, formatDate, type Edition, type System } from "./vigil";

export const EDITION_ICONS: Record<Edition, ReactNode> = { inject: <Plug />, mod: <Puzzle /> };

interface LatestDownloadProps {
  size?: "sm" | "lg";
  editions?: Edition[];
  /** Without it, this computer's. */
  system?: System;
  showMeta?: boolean;
}

/** Download buttons for the newest version, the edition that fits this computer first. */
export function LatestDownload({ size = "lg", editions, system, showMeta = true }: LatestDownloadProps) {
  const here = useSystem();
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
              <a href={downloadPath(edition, system ?? here)}>Download {downloadName(edition, system ?? here)}</a>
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

/** Where Vigil keeps settings and data, on every system. */
export function DataFolder() {
  return (
    <>
      <code className="hn-kbd">%LOCALAPPDATA%\Vigil</code>, on Linux in <code className="hn-kbd">~/.local/share/Vigil</code> and on macOS in{" "}
      <code className="hn-kbd">~/Library/Application Support/Vigil</code>
    </>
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

/** A screen of Vigil. `eager` for one that's in view when the page opens. */
export function Screenshot({ src, alt, caption, eager }: { src: string; alt: string; caption?: string; eager?: boolean }) {
  return (
    <figure className="vg-shot">
      <img src={src} alt={alt} width={1600} height={1000} loading={eager ? "eager" : "lazy"} fetchPriority={eager ? "high" : undefined} decoding="async" />
      {caption && <figcaption>{caption}</figcaption>}
    </figure>
  );
}

/** Goes to the part of the page after # in the address, and opens it if it's a question. */
export function useLinkedPart() {
  const { hash, key } = useLocation();
  useEffect(() => {
    const target = hash.length > 1 ? document.getElementById(hash.slice(1)) : null;
    if (target instanceof HTMLDetailsElement) target.open = true;
    target?.scrollIntoView();
  }, [hash, key]);
}
