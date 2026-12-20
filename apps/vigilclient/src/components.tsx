import { Button, Skeleton } from "@hungernet/ui";
import { Download as DownloadIcon } from "lucide-react";
import { Link } from "react-router-dom";
import { formatDate, formatSize, installerOf, RELEASES_URL, useReleases } from "./releases";

/** Primary download button for the latest release; falls back to the GitHub releases page. */
export function LatestDownload({ size = "lg", showMeta = true }: { size?: "sm" | "lg"; showMeta?: boolean }) {
  const releases = useReleases();
  const latest = releases.data?.[0];
  const asset = latest && installerOf(latest);
  if (!releases.data && !releases.error) {
    return (
      <div className="vg-latest">
        <Skeleton width={220} height={44} radius={10} />
      </div>
    );
  }
  return (
    <div className="vg-latest">
      <Button asChild size={size} variant="primary" leadingIcon={<DownloadIcon />}>
        {asset ? <a href={asset.browser_download_url}>Download {asset.name}</a> : <a href={RELEASES_URL}>Download from GitHub</a>}
      </Button>
      {showMeta && latest && (
        <span className="vg-latest-meta">
          {latest.tag_name}
          {latest.published_at && ` · ${formatDate(latest.published_at)}`}
          {asset && ` · ${formatSize(asset.size)}`} · Windows ·{" "}
          <Link to="/download">All versions &amp; checksums</Link>
        </span>
      )}
    </div>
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
