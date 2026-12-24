/**
 * A project's releases: `<project>/releases` (the latest one first and in full, then a compact
 * list of the others) and `<project>/releases/<version>`, a page for each. Both are shown inside
 * the project's page (see ProjectPage.tsx).
 */
import { fetchProjectReleases } from "@hungernet/api-client";
import { useLoader } from "@hungernet/auth";
import type { ProjectRelease } from "@hungernet/types";
import { Badge, Button, EmptyState, ErrorState, Input, Markdown, SegmentedControl, Skeleton } from "@hungernet/ui";
import { ArrowLeft, ArrowRight, ArrowUpRight, ChevronDown, Download, Pencil, Plus, Search, Tag } from "lucide-react";
import { useId, useState } from "react";
import { Link, Navigate, useParams } from "react-router-dom";
import { formatDate } from "../lib";
import { CHANNEL_LABELS, downloadLabel, findRelease, latestRelease, releaseKey } from "../releases";

/** Rows shown at first, and added by "Show more". */
const PAGE = 20;
/** From this many on, the list can be searched. */
const SEARCHABLE = 8;

export function useReleases(slug: string) {
  return useLoader(["project-releases", slug], (signal) => fetchProjectReleases(slug, signal));
}

type Loaded = ReturnType<typeof useReleases>;

interface ReleasesProps {
  /** The project's address, without a slash at the end. */
  path: string;
  /** For people who can edit the project: its editor, open at the releases. */
  editPath: string | null;
  releases: Loaded;
}

const releasePath = (path: string, release: ProjectRelease, all: readonly ProjectRelease[]) =>
  `${path}/releases/${encodeURIComponent(releaseKey(release, all))}`;

/* ── Pieces ─────────────────────────────────────────────────────────────────────────── */

function DownloadButton({ release, size = "sm", variant = "secondary" }: { release: ProjectRelease; size?: "sm" | "md"; variant?: "primary" | "secondary" }) {
  if (!release.download_url) return null;
  const label = downloadLabel(release.download_url);
  const elsewhere = label !== "Download";
  return (
    <Button asChild size={size} variant={variant} leadingIcon={elsewhere ? undefined : <Download />} trailingIcon={elsewhere ? <ArrowUpRight /> : undefined}>
      <a href={release.download_url} rel="noopener" aria-label={`${label}: ${release.version}`}>
        {label}
      </a>
    </Button>
  );
}

function Channel({ release }: { release: ProjectRelease }) {
  return release.channel === "release" ? null : <Badge tone="warning">{CHANNEL_LABELS[release.channel]}</Badge>;
}

function ReleaseDate({ release }: { release: ProjectRelease }) {
  return (
    <time className="hn-subtle" dateTime={release.published_at}>
      {formatDate(release.published_at)}
    </time>
  );
}

/** In the sidebar of the project's other pages. */
export function LatestRelease({ path, releases }: { path: string; releases: readonly ProjectRelease[] }) {
  const latest = latestRelease(releases);
  if (!latest) return null;
  return (
    <section>
      <h2 className="hn-eyebrow">Latest release</h2>
      <div className="hub-latest">
        <Link className="hub-latest-version" to={releasePath(path, latest, releases)}>
          {latest.version}
        </Link>
        <Channel release={latest} />
        <ReleaseDate release={latest} />
      </div>
      <div className="hn-cluster hub-latest-actions">
        <DownloadButton release={latest} />
        {releases.length > 1 && (
          <Button asChild size="sm" variant="ghost">
            <Link to={`${path}/releases`}>All {releases.length} releases</Link>
          </Button>
        )}
      </div>
    </section>
  );
}

function ReleasesSkeleton() {
  return (
    <div className="hn-stack" aria-busy="true">
      <Skeleton width="40%" height={28} />
      <Skeleton width="100%" />
      <Skeleton width="90%" />
      <Skeleton width="60%" />
    </div>
  );
}

/* ── All releases ───────────────────────────────────────────────────────────────────── */

function ReleaseRow({ release, to }: { release: ProjectRelease; to: string }) {
  const [open, setOpen] = useState(false);
  const notes = useId();
  return (
    <li>
      <div className="hub-release-row">
        <div className="hub-release-about">
          <h3>
            <Link to={to}>{release.version}</Link>
          </h3>
          <Channel release={release} />
          <ReleaseDate release={release} />
          {release.title && <p>{release.title}</p>}
        </div>
        <div className="hub-release-actions">
          {release.notes && (
            <Button
              size="sm"
              variant="ghost"
              trailingIcon={<ChevronDown />}
              className="hub-release-toggle"
              aria-expanded={open}
              aria-controls={notes}
              aria-label={`Notes for ${release.version}`}
              onClick={() => setOpen(!open)}
            >
              Notes
            </Button>
          )}
          <DownloadButton release={release} />
        </div>
      </div>
      {release.notes && (
        <div id={notes} hidden={!open} className="hub-release-notes">
          {open && <Markdown text={release.notes} />}
        </div>
      )}
    </li>
  );
}

type Kind = "all" | "stable" | "early";

function OtherReleases({ path, others, all }: { path: string; others: ProjectRelease[]; all: ProjectRelease[] }) {
  const [kind, setKind] = useState<Kind>("all");
  const [search, setSearch] = useState("");
  const [shown, setShown] = useState(PAGE);
  const mixed = others.some((release) => release.channel === "release") && others.some((release) => release.channel !== "release");
  const wanted = search.trim().toLowerCase();
  const found = others.filter(
    (release) =>
      (!mixed || kind === "all" || (release.channel === "release") === (kind === "stable")) &&
      (!wanted || `${release.version} ${release.title ?? ""}`.toLowerCase().includes(wanted)),
  );
  return (
    <section aria-labelledby="other-releases">
      <div className="hub-releases-bar">
        <h2 id="other-releases">Other releases</h2>
        {mixed && (
          <SegmentedControl<Kind>
            aria-label="Which releases"
            value={kind}
            onValueChange={setKind}
            options={[
              { value: "all", label: "All" },
              { value: "stable", label: "Stable" },
              { value: "early", label: "Pre-releases" },
            ]}
          />
        )}
        {others.length >= SEARCHABLE && (
          <div className="hub-releases-search">
            <Input
              type="search"
              aria-label="Search releases"
              placeholder="Find a version"
              icon={<Search />}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
        )}
      </div>
      {found.length === 0 ? (
        <p className="hn-muted" role="status">
          No releases match.
        </p>
      ) : (
        <ol className="hub-releases-list" aria-labelledby="other-releases">
          {found.slice(0, shown).map((release) => (
            <ReleaseRow key={release.id} release={release} to={releasePath(path, release, all)} />
          ))}
        </ol>
      )}
      {found.length > shown && (
        <Button variant="secondary" onClick={() => setShown(shown + PAGE)}>
          Show more ({found.length - shown})
        </Button>
      )}
    </section>
  );
}

export function ReleasesPage({ path, editPath, releases }: ReleasesProps) {
  if (releases.error && !releases.data) return <ErrorState bordered error={releases.error} onRetry={() => void releases.reload()} title="Couldn't load the releases" />;
  const all = releases.data;
  if (!all) return <ReleasesSkeleton />;
  const latest = latestRelease(all);
  if (!latest) {
    return (
      <EmptyState
        bordered
        icon={<Tag />}
        title="No releases yet"
        description={editPath ? "Publish the first one, or import them from GitHub or Modrinth." : "Press Watch to hear about the first one."}
        actions={
          editPath && (
            <Button asChild variant="primary" leadingIcon={<Plus />}>
              <Link to={editPath}>Add releases</Link>
            </Button>
          )
        }
      />
    );
  }
  // Newest first, so what comes before the latest stable release are newer betas and alphas.
  const newer = all[0] === latest ? null : all[0];
  const others = all.filter((release) => release !== latest);
  return (
    <div className="hub-releases">
      <section className="hub-release-latest" aria-labelledby="latest-release">
        <div className="hub-release-head">
          <div>
            <p className="hn-eyebrow">Latest release</p>
            <div className="hub-release-name">
              <h2 id="latest-release">
                <Link to={releasePath(path, latest, all)}>{latest.version}</Link>
              </h2>
              <Channel release={latest} />
              <ReleaseDate release={latest} />
            </div>
          </div>
          <div className="hub-release-actions">
            {editPath && (
              <Button asChild variant="ghost" leadingIcon={<Pencil />}>
                <Link to={editPath}>Manage</Link>
              </Button>
            )}
            <DownloadButton release={latest} size="md" variant="primary" />
          </div>
        </div>
        {latest.title && <p className="hub-release-title">{latest.title}</p>}
        {latest.notes && <Markdown text={latest.notes} />}
        {newer && (
          <p className="hub-release-newer">
            Want to try what's next? <Link to={releasePath(path, newer, all)}>{newer.version}</Link> is a newer {CHANNEL_LABELS[newer.channel].toLowerCase()}.
          </p>
        )}
      </section>
      {others.length > 0 && <OtherReleases path={path} others={others} all={all} />}
    </div>
  );
}

/* ── One release ────────────────────────────────────────────────────────────────────── */

export function ReleasePage({ path, editPath, releases }: ReleasesProps) {
  const { version = "" } = useParams();
  if (releases.error && !releases.data) return <ErrorState bordered error={releases.error} onRetry={() => void releases.reload()} title="Couldn't load this release" />;
  const all = releases.data;
  if (!all) return <ReleasesSkeleton />;
  const release = findRelease(all, version);
  if (!release) {
    return (
      <EmptyState
        bordered
        icon={<Tag />}
        title="Release not found"
        description="It may have been removed, or its version changed."
        actions={
          <Button asChild variant="primary">
            <Link to={`${path}/releases`}>All releases</Link>
          </Button>
        }
      />
    );
  }
  // Notifications link to a release by its id, which still works if its version is corrected.
  if (releaseKey(release, all) !== version) return <Navigate to={releasePath(path, release, all)} replace />;
  const index = all.indexOf(release);
  const [newer, older] = [all[index - 1], all[index + 1]];
  const latest = latestRelease(all);
  return (
    <article className="hub-release" aria-labelledby="release-version">
      <Link to={`${path}/releases`} className="hub-release-back">
        <ArrowLeft size={16} aria-hidden="true" />
        All releases
      </Link>
      <div className="hub-release-head">
        <div className="hub-release-name">
          <h2 id="release-version">{release.version}</h2>
          {release === latest && <Badge tone="success">Latest</Badge>}
          <Channel release={release} />
          <ReleaseDate release={release} />
        </div>
        <div className="hub-release-actions">
          {editPath && (
            <Button asChild variant="ghost" leadingIcon={<Pencil />}>
              <Link to={editPath}>Manage</Link>
            </Button>
          )}
          <DownloadButton release={release} size="md" variant="primary" />
        </div>
      </div>
      {release.title && <p className="hub-release-title">{release.title}</p>}
      {release !== latest && latest && (
        <p className="hub-release-newer">
          The latest release is <Link to={releasePath(path, latest, all)}>{latest.version}</Link>.
        </p>
      )}
      {release.notes ? <Markdown text={release.notes} /> : <p className="hn-muted">This release has no notes.</p>}
      {(newer || older) && (
        <nav className="hub-release-nav" aria-label="Other releases">
          {older && (
            <Link to={releasePath(path, older, all)} rel="prev">
              <ArrowLeft size={16} aria-hidden="true" />
              <span>
                <small>Older</small>
                {older.version}
              </span>
            </Link>
          )}
          {newer && (
            <Link to={releasePath(path, newer, all)} rel="next" data-newer>
              <span>
                <small>Newer</small>
                {newer.version}
              </span>
              <ArrowRight size={16} aria-hidden="true" />
            </Link>
          )}
        </nav>
      )}
    </article>
  );
}
