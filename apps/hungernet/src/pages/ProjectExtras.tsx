import { ApiClientError, fetchProjectReleases, fetchProjectStats } from "@hungernet/api-client";
import { beginAuthorization, resolveAccountBaseUrl, useApiQuery, useAuth, useLoader } from "@hungernet/auth";
import type { ProjectImage, ProjectRelease, ProjectSummary, ReportReason, StarState, WatchState } from "@hungernet/types";
import { Badge, Button, Dialog, Field, GithubIcon, IconButton, Markdown, ModrinthIcon, Select, Textarea, useToast } from "@hungernet/ui";
import { Bell, BellRing, ChevronLeft, ChevronRight, Download, Flag, Star } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { formatDate } from "../lib";

const compact = new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 });
export const formatCount = (value: number | null | undefined) => (value == null ? "—" : compact.format(value));

export function signIn() {
  void beginAuthorization("hungernet", "HungerNet", resolveAccountBaseUrl());
}

/* ── Stars ──────────────────────────────────────────────────────────────────────────── */

export function StarButton({ project }: { project: ProjectSummary }) {
  const { user, client } = useAuth();
  const toast = useToast();
  const path = `/projects/${project.id}/star`;
  const star = useApiQuery<StarState>(user ? path : null);
  const state = star.data ?? { starred: false, star_count: project.star_count ?? 0 };
  const [busy, setBusy] = useState(false);

  const toggle = async () => {
    if (!user) return signIn();
    setBusy(true);
    try {
      star.setData(await client.request<StarState>(path, { method: state.starred ? "DELETE" : "PUT" }));
    } catch (cause) {
      toast.error("Couldn't update your star", cause instanceof Error ? cause.message : undefined);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Button
      size="lg"
      variant={state.starred ? "accent" : "secondary"}
      leadingIcon={<Star fill={state.starred ? "currentColor" : "none"} />}
      aria-pressed={state.starred}
      disabled={busy}
      onClick={() => void toggle()}
      className="hub-star-button"
    >
      {state.starred ? "Starred" : "Star"}
      <span className="hub-star-count">{formatCount(state.star_count)}</span>
    </Button>
  );
}

/* ── Watching ───────────────────────────────────────────────────────────────────────── */

/** Watchers get a notification for every new release. */
export function WatchButton({ project }: { project: ProjectSummary }) {
  const { user, client } = useAuth();
  const toast = useToast();
  const path = `/projects/${project.id}/watch`;
  const watch = useApiQuery<WatchState>(user ? path : null);
  const watching = Boolean(watch.data?.watching);
  const [busy, setBusy] = useState(false);

  const toggle = async () => {
    if (!user) return signIn();
    setBusy(true);
    try {
      const next = await client.request<WatchState>(path, { method: watching ? "DELETE" : "PUT" });
      watch.setData(next);
      if (next.watching) toast.success(`Watching ${project.title}`, "You'll get a notification for each new release.");
    } catch (cause) {
      toast.error("Couldn't change that", cause instanceof Error ? cause.message : undefined);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Button
      size="lg"
      variant={watching ? "accent" : "secondary"}
      leadingIcon={watching ? <BellRing /> : <Bell />}
      aria-pressed={watching}
      title={watching ? "Stop notifications about new releases" : "Get notified about new releases"}
      disabled={busy}
      onClick={() => void toggle()}
    >
      {watching ? "Watching" : "Watch"}
    </Button>
  );
}

/* ── Reports ────────────────────────────────────────────────────────────────────────── */

const REASONS: Array<{ value: ReportReason; label: string }> = [
  { value: "spam", label: "Spam or advertising" },
  { value: "malware", label: "Malware or something harmful" },
  { value: "copyright", label: "Copied without permission" },
  { value: "impersonation", label: "Pretends to be someone else" },
  { value: "inappropriate", label: "Inappropriate content" },
  { value: "other", label: "Something else" },
];

export function ReportButton({ project }: { project: ProjectSummary }) {
  const { user, client } = useAuth();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<ReportReason>("spam");
  const [details, setDetails] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    try {
      await client.post(`/projects/${project.id}/reports`, { reason, details: details.trim() || null });
      setOpen(false);
      setDetails("");
      toast.success("Report sent", "Thanks. A HungerNet moderator will look at it.");
    } catch (cause) {
      const message = cause instanceof ApiClientError || cause instanceof Error ? cause.message : "Please try again.";
      toast.error("Couldn't send the report", message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button variant="ghost" size="sm" leadingIcon={<Flag />} onClick={() => (user ? setOpen(true) : signIn())}>
        Report
      </Button>
      <Dialog
        open={open}
        onOpenChange={(next) => !busy && setOpen(next)}
        title={`Report ${project.title}`}
        description="Reports go to HungerNet moderators. The project's owner doesn't see who reported it."
        onSubmit={() => void submit()}
        footer={
          <>
            <Button type="button" variant="ghost" onClick={() => setOpen(false)} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" variant="danger" loading={busy}>
              Send report
            </Button>
          </>
        }
      >
        <div className="hn-stack">
          <Field label="What's wrong?">
            <Select value={reason} onValueChange={setReason} options={REASONS} />
          </Field>
          <Field label="Details" optional hint="Links or anything that helps a moderator check.">
            <Textarea value={details} rows={4} maxLength={2000} onChange={(event) => setDetails(event.target.value)} />
          </Field>
        </div>
      </Dialog>
    </>
  );
}

/* ── Gallery ────────────────────────────────────────────────────────────────────────── */

export function Gallery({ images, title }: { images: ProjectImage[]; title: string }) {
  const [index, setIndex] = useState<number | null>(null);
  const step = useCallback(
    (delta: number) => setIndex((current) => (current === null ? null : (current + delta + images.length) % images.length)),
    [images.length],
  );

  useEffect(() => {
    if (index === null) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "ArrowRight") step(1);
      if (event.key === "ArrowLeft") step(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [index, step]);

  const current = index === null ? null : images[index];
  return (
    <>
      <ul className="hub-gallery" data-reveal-group>
        {images.map((image, position) => (
          <li key={image.id}>
            <button type="button" onClick={() => setIndex(position)} aria-label={`Open screenshot ${position + 1}${image.caption ? `: ${image.caption}` : ""}`}>
              <img src={image.url} alt={image.caption ?? ""} loading="lazy" />
            </button>
            {image.caption && <span className="hub-gallery-caption">{image.caption}</span>}
          </li>
        ))}
      </ul>
      <Dialog
        open={current !== null}
        onOpenChange={(open) => !open && setIndex(null)}
        size="lg"
        title={current?.caption || `${title} screenshot`}
        description={index !== null && images.length > 1 ? `${index + 1} of ${images.length}` : undefined}
      >
        {current && (
          <div className="hub-lightbox">
            <img src={current.url} alt={current.caption ?? ""} />
            {images.length > 1 && (
              <div className="hub-lightbox-nav">
                <IconButton label="Previous" icon={<ChevronLeft />} onClick={() => step(-1)} />
                <IconButton label="Next" icon={<ChevronRight />} onClick={() => step(1)} />
              </div>
            )}
          </div>
        )}
      </Dialog>
    </>
  );
}

/* ── Releases ───────────────────────────────────────────────────────────────────────── */

export const CHANNEL_LABELS = { release: "Release", beta: "Beta", alpha: "Alpha" } as const;

/** `null` while loading; none when they can't be loaded (the rest of the page still works). */
export function useReleases(slug: string): ProjectRelease[] | null {
  const releases = useLoader(["project-releases", slug], (signal) => fetchProjectReleases(slug, signal));
  return releases.data ?? (releases.error ? [] : null);
}

export function Changelog({ releases }: { releases: ProjectRelease[] }) {
  return (
    <ol className="hub-changelog">
      {releases.map((release) => (
        <li key={release.id} id={`release-${release.version}`}>
          <div className="hub-changelog-head">
            <h3>{release.version}</h3>
            {release.channel !== "release" && <Badge tone="warning">{CHANNEL_LABELS[release.channel]}</Badge>}
            <time className="hn-subtle" dateTime={release.published_at}>
              {formatDate(release.published_at)}
            </time>
            {release.download_url && (
              <Button asChild size="sm" variant="secondary" leadingIcon={<Download />} className="hub-changelog-download">
                <a href={release.download_url} rel="noopener">
                  Download
                </a>
              </Button>
            )}
          </div>
          {release.title && <p className="hub-changelog-title">{release.title}</p>}
          {release.notes && <Markdown text={release.notes} />}
        </li>
      ))}
    </ol>
  );
}

export function LatestRelease({ release, onOpen }: { release: ProjectRelease; onOpen: () => void }) {
  return (
    <section>
      <h2 className="hn-eyebrow">Latest release</h2>
      <div className="hub-latest">
        <button type="button" className="hub-latest-version" onClick={onOpen}>
          {release.version}
        </button>
        {release.channel !== "release" && <Badge tone="warning">{CHANNEL_LABELS[release.channel]}</Badge>}
        <span className="hn-subtle">{formatDate(release.published_at)}</span>
      </div>
      {release.download_url && (
        <Button asChild size="sm" variant="secondary" leadingIcon={<Download />} style={{ marginTop: "var(--space-2)" }}>
          <a href={release.download_url} rel="noopener">
            Download
          </a>
        </Button>
      )}
    </section>
  );
}

/* ── Live stats ─────────────────────────────────────────────────────────────────────── */

export function StatsPanel({ project }: { project: ProjectSummary }) {
  const linked = Boolean(project.links.github || project.links.modrinth);
  const stats = useLoader(["project-stats", project.slug], (signal) => fetchProjectStats(project.slug, signal), { enabled: linked }).data;

  if (!stats || (!stats.github && !stats.modrinth)) return null;
  const rows: Array<{ icon: React.ReactNode; label: string; value: string; href: string }> = [];
  if (stats.modrinth) {
    rows.push({ icon: <ModrinthIcon />, label: "Downloads", value: formatCount(stats.modrinth.downloads), href: stats.modrinth.url });
    if (stats.modrinth.followers != null)
      rows.push({ icon: <ModrinthIcon />, label: "Followers", value: formatCount(stats.modrinth.followers), href: stats.modrinth.url });
  }
  if (stats.github) {
    rows.push({ icon: <GithubIcon />, label: "Stars", value: formatCount(stats.github.stars), href: stats.github.url });
    if (stats.github.forks != null) rows.push({ icon: <GithubIcon />, label: "Forks", value: formatCount(stats.github.forks), href: stats.github.url });
  }
  const latest = stats.modrinth?.latest_version ?? stats.github?.latest_version;

  return (
    <section>
      <h2 className="hn-eyebrow">Stats</h2>
      <ul className="hub-stats">
        {rows.map((row) => (
          <li key={`${row.label}-${row.href}`}>
            <a href={row.href} rel="noopener">
              {row.icon}
              <span>{row.label}</span>
              <strong>{row.value}</strong>
            </a>
          </li>
        ))}
      </ul>
      {latest && <p className="hn-subtle hub-stats-note">Latest upstream version: {latest}</p>}
    </section>
  );
}
