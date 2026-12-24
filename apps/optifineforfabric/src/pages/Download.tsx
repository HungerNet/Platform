import type { ModrinthVersion } from "@hungernet/api-client";
import { Badge, Button, EmptyState, ErrorState, SearchInput, Select, Skeleton, usePageTitle } from "@hungernet/ui";
import { PageHero } from "../components/Showcase";
import { ChevronRight, SearchX } from "lucide-react";
import { useMemo } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { channelLabel, channelTone, formatDate, getPackVersion, packVersionsOf, useVersions } from "../project";
import { PAGES } from "../sitePages";

export function Download() {
  usePageTitle(PAGES["/download"].title);
  const versions = useVersions();
  const [params, setParams] = useSearchParams();
  const type = params.get("type") ?? "all";
  const mc = params.get("mc") ?? "all";
  const pack = params.get("pack") ?? "all";
  const q = params.get("q") ?? "";

  const set = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (!value || value === "all") next.delete(key);
    else next.set(key, value);
    setParams(next, { replace: true });
  };

  const list = versions.data ?? [];
  const mcVersions = useMemo(() => {
    const all = new Set<string>();
    list.forEach((version) => version.game_versions?.forEach((game) => all.add(game)));
    return [...all].sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
  }, [list]);
  const packVersions = useMemo(() => packVersionsOf(list), [list]);

  const filtered = list.filter((version) => {
    if (type !== "all" && version.version_type !== type) return false;
    if (mc !== "all" && !version.game_versions?.includes(mc)) return false;
    if (pack !== "all") {
      if (pack === "Legacy") {
        const number = version.version_number.toLowerCase();
        if (!(number === "legacy" || number.endsWith("-legacy"))) return false;
      } else if (getPackVersion(version.version_number) !== pack) return false;
    }
    if (q.trim()) {
      const needle = q.toLowerCase();
      return [version.name ?? "", version.version_number, version.version_type ?? ""].some((value) => value.toLowerCase().includes(needle));
    }
    return true;
  });
  const filteredAny = type !== "all" || mc !== "all" || pack !== "all" || Boolean(q);
  const latest = list.find((version) => version.version_type === "release") ?? list[0];

  return (
    <>
      <PageHero eyebrow="Releases"
        title="Download"
        description="Choose the release that matches your Minecraft version. Every version is published on Modrinth."
        actions={
          latest && (
            <Button asChild variant="primary">
              <Link to={`/download/${encodeURIComponent(latest.id)}`}>
                Latest: {getPackVersion(latest.version_number)} for {latest.game_versions?.[0]}
              </Link>
            </Button>
          )
        }
      />
    <div className="hn-container off-page">
      <div className="hn-toolbar off-filters">
        <div style={{ flex: "1 1 14rem" }}>
          <SearchInput aria-label="Search versions" placeholder="Search versions" value={q} onChange={(event) => set("q", event.target.value)} />
        </div>
        <Select
          aria-label="Release type"
          value={type}
          onValueChange={(value) => set("type", value)}
          options={[
            { value: "all", label: "All channels" },
            { value: "release", label: "Release" },
            { value: "beta", label: "Beta" },
            { value: "alpha", label: "Alpha" },
          ]}
        />
        <Select
          aria-label="Minecraft version"
          value={mc}
          onValueChange={(value) => set("mc", value)}
          options={[{ value: "all", label: "All Minecraft versions" }, ...mcVersions.map((value) => ({ value, label: `Minecraft ${value}` }))]}
        />
        <Select
          aria-label="Pack version"
          value={pack}
          onValueChange={(value) => set("pack", value)}
          options={[{ value: "all", label: "All pack versions" }, ...packVersions.map((value) => ({ value, label: value }))]}
        />
      </div>

      {versions.error && !versions.data ? (
        <ErrorState bordered title="Couldn't reach Modrinth" error={versions.error} onRetry={versions.retry} />
      ) : !versions.data ? (
        // The Worker puts the versions here for readers without JavaScript (worker.ts).
        <div data-slot="versions">
          <ul className="off-version-list" aria-busy="true">
            {Array.from({ length: 6 }, (_, index) => (
              <li key={index} className="off-version">
                <Skeleton width={72} height={22} />
                <Skeleton width="40%" />
              </li>
            ))}
          </ul>
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState
          bordered
          icon={<SearchX />}
          title="No versions match"
          actions={filteredAny && <Button onClick={() => setParams(new URLSearchParams(), { replace: true })}>Clear filters</Button>}
        />
      ) : (
        <ul className="off-version-list">
          {filtered.map((version) => (
            <VersionRow key={version.id} version={version} />
          ))}
        </ul>
      )}
    </div>
    </>
  );
}

function VersionRow({ version }: { version: ModrinthVersion }) {
  return (
    <li>
      <Link className="off-version" to={`/download/${encodeURIComponent(version.id)}`}>
        <span className="off-version-pack">{getPackVersion(version.version_number)}</span>
        <span className="off-version-main">
          <strong>Minecraft {version.game_versions?.[0] ?? "?"}</strong>
          <span className="hn-muted">
            {version.version_number}
            {version.date_published && ` · ${formatDate(version.date_published)}`}
          </span>
        </span>
        <Badge tone={channelTone(version)} dot>
          {channelLabel(version)}
        </Badge>
        <ChevronRight className="off-version-chevron" aria-hidden="true" />
      </Link>
    </li>
  );
}
