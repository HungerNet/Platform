import { Aurora, Badge, Button, Skeleton } from "@hungernet/ui";
import { ArrowRight, Download } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { channelLabel, channelTone, formatDate, getPackVersion, type Loadable } from "../project";
import type { ModrinthVersion } from "@hungernet/api-client";

/** The pixel logo, floating with a periodic shine. The artwork itself is never altered. */
export function LogoStage({ size = 176 }: { size?: number }) {
  return (
    <div className="off-logo-stage">
      <div className="off-logo-glow hn-glow-pulse" aria-hidden="true" />
      <div className="hn-float off-logo-float">
        <div className="off-logo-frame hn-shine">
          <img
            src="/brand/optifineforfabric.png"
            alt="OptiFine for Fabric logo"
            width={size}
            height={size}
            className="off-logo"
          />
        </div>
      </div>
    </div>
  );
}

/** Latest release, live from Modrinth. Hidden if Modrinth can't be reached. */
export function LatestRelease({ versions }: { versions: Loadable<ModrinthVersion[]> }) {
  if (versions.error) return null;
  const latest = versions.data?.[0];
  return (
    <div className="off-latest" aria-live="polite">
      <div className="off-latest-head">
        <span className="off-latest-kicker">Latest release</span>
        {latest && <Badge tone={channelTone(latest)}>{channelLabel(latest)}</Badge>}
      </div>
      {latest ? (
        <>
          <strong className="off-latest-version">{getPackVersion(latest.version_number)}</strong>
          <span className="off-latest-meta">
            Minecraft {latest.game_versions?.slice(0, 3).join(", ")}
            {(latest.game_versions?.length ?? 0) > 3 ? "…" : ""} · {formatDate(latest.date_published)}
          </span>
          <Button asChild variant="primary" block leadingIcon={<Download />}>
            <Link to={`/download/${encodeURIComponent(latest.id)}`}>Get this version</Link>
          </Button>
        </>
      ) : (
        <>
          <Skeleton width={120} height={28} />
          <Skeleton width={200} height={14} />
          <Skeleton height={40} />
        </>
      )}
      <Link to="/download" className="off-latest-all">
        All versions <ArrowRight aria-hidden="true" />
      </Link>
    </div>
  );
}

/** Header band for inner pages: same warm glass atmosphere as the home hero. */
export function PageHero({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow: string;
  title: string;
  description: string;
  actions?: ReactNode;
}) {
  return (
    <section className="off-page-hero">
      <Aurora grid />
      <div className="hn-container hn-hero-enter off-page-hero-inner">
        <span className="off-label">{eyebrow}</span>
        <h1>{title}</h1>
        <p>{description}</p>
        {actions && <div className="off-page-hero-actions">{actions}</div>}
      </div>
    </section>
  );
}
