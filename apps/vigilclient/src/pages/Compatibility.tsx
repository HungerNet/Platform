import { Button, Callout, cx, EmptyState, ErrorState, IconButton, LoadingState, PageHeader, relativeTime, SearchInput, SegmentedControl, Select, usePageTitle } from "@hungernet/ui";
import { ChevronDown, LayoutGrid, List, RefreshCw, SearchX } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { Details } from "../compatibility/Details";
import { compatibilityPage, useCompatibility, type LiveCompatibility } from "../compatibility/load";
import {
  cellsOf,
  FACETS,
  filtersFrom,
  formatDay,
  isVigilVersion,
  issueState,
  joinWords,
  matchesFilters,
  matchesSearch,
  searchWords,
  statusesOf,
  versionRange,
  type Cell,
  type Compatibility as CompatibilityFile,
  type Facet,
  type Filters,
  type Issue,
} from "../compatibility/model";
import { StatusTag } from "../compatibility/Status";
import { GridView, ListView } from "../compatibility/Views";
import { useReleases } from "../releases";
import { PAGES } from "../sitePages";

const LATEST = "latest";
const SEARCH_DELAY_MS = 250;

/** The whole view is in the address, so any filter or combination can be linked to. */
function useAddress() {
  const [params, setParams] = useSearchParams();
  const change = useCallback(
    (changes: Record<string, string | null>, { replace = true } = {}) =>
      setParams(
        (current) => {
          const next = new URLSearchParams(current);
          for (const [key, value] of Object.entries(changes)) {
            if (value) next.set(key, value);
            else next.delete(key);
          }
          return next;
        },
        { replace, preventScrollReset: true },
      ),
    [setParams],
  );
  return [params, change] as const;
}

/** What's typed answers at once; the address follows a moment later, as browsers limit changes to it. */
function useSearchText(address: string, write: (text: string) => void) {
  const [text, setText] = useState(address);
  const written = useRef(address);
  useEffect(() => {
    // Changed from outside: the back button, or "Clear filters".
    if (address !== written.current) {
      written.current = address;
      setText(address);
    }
  }, [address]);
  useEffect(() => {
    const search = text.trim();
    if (search === written.current) return;
    const timer = window.setTimeout(() => {
      written.current = search;
      write(search);
    }, SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [text, write]);
  return [text, setText] as const;
}

export function Compatibility() {
  usePageTitle(PAGES["/compatibility"].title);
  const { data, error, loading, reload } = useCompatibility({ live: true });
  return (
    <div className="hn-container hn-container--wide vg-page">
      <PageHeader title="Compatibility" description="Every version of Minecraft, client, mod loader and system that Vigil Inject and Vigil Mod work with, and how well each was tested." />
      {data ? (
        <>
          <Freshness data={data} failed={Boolean(error) || data.behind} loading={loading} onReload={() => void reload()} />
          <Explorer file={data.file} />
        </>
      ) : error ? (
        <ErrorState
          bordered
          title="Couldn't load the compatibility list"
          error={error}
          onRetry={() => void reload()}
          actions={
            <Button asChild>
              <a href={compatibilityPage(null)}>Open it on GitHub</a>
            </Button>
          }
        />
      ) : (
        // The Worker puts a summary here for readers without JavaScript (worker.ts).
        <div data-slot="compatibility">
          <LoadingState label="Loading what Vigil works with…" />
        </div>
      )}
    </div>
  );
}

function Freshness({ data, failed, loading, onReload }: { data: LiveCompatibility; failed: boolean; loading: boolean; onReload: () => void }) {
  const { commit, checkedAt } = data;
  const { updated } = data.file;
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
        <a href={compatibilityPage(commit)}>compatibility.json</a>
        {commit && ` at ${commit.slice(0, 7)}`}
        {updated && ` · edited ${formatDay(updated)}`} · checked {relativeTime(checkedAt)}
      </span>
      <IconButton size="sm" variant="ghost" label="Check again" icon={<RefreshCw />} loading={loading} onClick={onReload} />
    </div>
  );
}

function Explorer({ file }: { file: CompatibilityFile }) {
  const [params, change] = useAddress();
  const [query, setQuery] = useSearchText(params.get("q") ?? "", useCallback((text: string) => change({ q: text || null }), [change]));
  const [filtersOpen, setFiltersOpen] = useState(false);

  const releases = useReleases().data;
  const versions = useMemo(() => releases?.map((release) => release.tag_name).filter(isVigilVersion) ?? [], [releases]);
  const asked = params.get("vigil");
  const chosen = asked && isVigilVersion(asked) ? asked : null;
  // What the file promises for a version that isn't out yet doesn't work today.
  const vigil = chosen ?? versions[0] ?? null;

  const cells = useMemo(() => cellsOf(file, vigil), [file, vigil]);
  const statuses = useMemo(() => statusesOf(file, cells), [file, cells]);
  const words = useMemo(() => new Map(cells.map((cell) => [cell, searchWords(file, cell)])), [file, cells]);
  const found = useMemo(() => cells.filter((cell) => matchesSearch(words.get(cell) ?? [], query)), [cells, words, query]);

  const filters = filtersFrom(params);
  const facets: Array<{ id: Facet; label: string; options: Array<{ value: string; label: string }> }> = [
    { id: "minecraft", label: "Minecraft", options: file.minecraft.map(({ version }) => ({ value: version, label: version })) },
    { id: "client", label: "Client", options: named(file.clients) },
    { id: "loader", label: "Mod loader", options: named(file.loaders) },
    { id: "edition", label: "Vigil", options: named(file.editions) },
    { id: "system", label: "System", options: named(file.systems) },
  ];
  const active = FACETS.reduce((sum, facet) => sum + filters[facet].length, 0);
  const toggle = (facet: Facet, value: string) => {
    const next = filters[facet].includes(value) ? filters[facet].filter((entry) => entry !== value) : [...filters[facet], value];
    change({ [facet]: next.join(",") || null });
  };
  const clear = () => {
    setQuery("");
    change({ q: null, all: null, ...Object.fromEntries(FACETS.map((facet) => [facet, null])) });
  };

  const setups = found.filter((cell) => matchesFilters(cell, filters, "status"));
  const working = setups.filter((cell) => cell.status.works);
  // Without anything that works, the answer is why not, so what isn't supported shows by itself.
  const everything = params.has("all") || working.length === 0;
  const shown = new Set(filters.status.length ? setups.filter((cell) => filters.status.includes(cell.status.id)) : everything ? setups : working);
  const outlook = outlookOf(file, filters, query);

  const view = params.get("view") === "list" ? "list" : "grid";
  const View = view === "list" ? ListView : GridView;
  const open = (cell: Cell) => change({ setup: cell.id }, { replace: params.has("setup") });

  return (
    <>
      <section className="vg-finder" aria-label="Search and filter">
        <div className="vg-finder-top">
          <SearchInput
            size="lg"
            aria-label="Search compatibility"
            placeholder="Search, e.g. “lunar 1.8.9” or “fabric mod linux”"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <Button
            className="vg-finder-toggle"
            size="lg"
            aria-expanded={filtersOpen}
            aria-controls="vg-facets"
            trailingIcon={<ChevronDown />}
            onClick={() => setFiltersOpen(!filtersOpen)}
          >
            Filters{active > 0 && ` (${active})`}
          </Button>
        </div>
        <div id="vg-facets" className="vg-facets" data-open={filtersOpen || undefined}>
          {facets.map(({ id, label, options }) => {
            const possible = new Set(found.filter((cell) => matchesFilters(cell, filters, id) && (everything || cell.status.works)).map((cell) => cell[id as Exclude<Facet, "status">]));
            return (
              <Chips key={id} label={label}>
                {options.map((option) => (
                  <Chip key={option.value} pressed={filters[id].includes(option.value)} empty={!possible.has(option.value)} onClick={() => toggle(id, option.value)}>
                    {option.label}
                  </Chip>
                ))}
              </Chips>
            );
          })}
          <Chips label="Status" className="vg-facet--wide">
            {statuses.map((status) => {
              const count = setups.filter((cell) => cell.status.id === status.id).length;
              return (
                <Chip key={status.id} pressed={filters.status.includes(status.id)} empty={count === 0} title={status.text} onClick={() => toggle("status", status.id)}>
                  <StatusTag status={status} /> <span className="vg-chip-count">{count}</span>
                </Chip>
              );
            })}
          </Chips>
        </div>
      </section>

      <div className="vg-results-bar">
        <p role="status">
          <strong>{shown.size}</strong> of {cells.length} combinations
          {(active > 0 || query.trim() || params.has("all")) && (
            <Button size="sm" variant="ghost" onClick={clear}>
              Clear filters
            </Button>
          )}
        </p>
        {!filters.status.length && working.length > 0 && setups.length > working.length && (
          <Button size="sm" variant="ghost" onClick={() => change({ all: everything ? null : "1" })}>
            {everything ? "Hide what isn't supported" : `Show ${setups.length - working.length} not supported`}
          </Button>
        )}
        {versions.length > 0 && (
          <Select
            className="vg-version-select"
            aria-label="Version of Vigil"
            value={chosen ?? LATEST}
            onValueChange={(value) => change({ vigil: value === LATEST ? null : value })}
            options={[
              { value: LATEST, label: `Latest Vigil (${versions[0]})` },
              ...[...new Set([...(chosen ? [chosen] : []), ...versions.slice(1)])].map((version) => ({ value: version, label: `Vigil ${version}` })),
            ]}
          />
        )}
        <SegmentedControl
          aria-label="View"
          value={view}
          onValueChange={(next) => change({ view: next === "list" ? "list" : null })}
          options={[
            { value: "grid", label: "Grid", icon: <LayoutGrid /> },
            { value: "list", label: "List", icon: <List /> },
          ]}
        />
      </div>

      {outlook.map((entry) => (
        <Callout key={entry.name} className="vg-outlook" title={`${entry.name}: ${file.support[entry.support]?.name ?? entry.support}`}>
          {[file.support[entry.support]?.text, entry.note].filter(Boolean).join(" ")}
        </Callout>
      ))}
      {shown.size > 0 ? (
        <View file={file} cells={setups} shown={shown} onOpen={open} />
      ) : (
        outlook.length === 0 && (
          <EmptyState
            bordered
            icon={<SearchX />}
            title="No combination matches"
            description={`Vigil knows Minecraft ${versionRange(file, file.minecraft.map((entry) => entry.version))}. Any other version isn't supported.`}
            actions={<Button onClick={clear}>Clear filters</Button>}
          />
        )
      )}

      <Reference file={file} vigil={vigil} />
      <Details
        file={file}
        cells={cells}
        cell={cells.find((cell) => cell.id === params.get("setup"))}
        vigil={vigil}
        onOpen={open}
        onClose={() => change({ setup: null })}
      />
    </>
  );
}

function named(part: Record<string, { name: string }>) {
  return Object.entries(part).map(([value, entry]) => ({ value, label: entry.name }));
}

interface Outlook {
  name: string;
  support: string;
  note?: string;
}

/** Clients and versions that Vigil doesn't support yet have no combinations, only a line of their own. */
function outlooks(file: CompatibilityFile): Array<Outlook & { facet: Facet; id: string }> {
  return [
    ...file.minecraft.map((entry) => ({ ...entry, facet: "minecraft" as const, id: entry.version, name: `Minecraft ${entry.version}` })),
    ...Object.entries(file.clients).map(([id, entry]) => ({ ...entry, facet: "client" as const, id })),
  ].filter((entry) => entry.support !== "supported");
}

function outlookOf(file: CompatibilityFile, filters: Filters, query: string): Outlook[] {
  return outlooks(file).filter(
    (entry) => filters[entry.facet].includes(entry.id) || (query.trim() !== "" && matchesSearch(entry.name.toLowerCase().split(" "), query)),
  );
}

function Chips({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  return (
    <fieldset className={cx("vg-facet", className)}>
      <legend>{label}</legend>
      <div>{children}</div>
    </fieldset>
  );
}

function Chip({ pressed, empty, title, onClick, children }: { pressed: boolean; empty: boolean; title?: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" className="vg-chip" aria-pressed={pressed} data-empty={empty || undefined} title={title} onClick={onClick}>
      {children}
    </button>
  );
}

/** What the statuses mean, and what the file says beyond single combinations. */
function Reference({ file, vigil }: { file: CompatibilityFile; vigil: string | null }) {
  const later = outlooks(file);
  const checks = Object.entries(file.checks).flatMap(([id, text]) => {
    const versions = file.minecraft.filter((entry) => entry.checks === id).map((entry) => entry.version);
    return versions.length ? [{ versions: versionRange(file, versions), text }] : [];
  });
  const levels = Object.entries(file.testing).sort(([, a], [, b]) => b.rank - a.rank);
  const issues = file.issues.filter((issue) => issueState(issue, vigil) !== "not-yet").sort((a, b) => Number(issueState(a, vigil) === "fixed") - Number(issueState(b, vigil) === "fixed"));
  return (
    <div className="vg-reference">
      <section>
        <h2>What was tested</h2>
        <dl className="vg-legend">
          {levels.map(([id, level]) => (
            <div key={id}>
              <dt>
                <StatusTag status={{ id, name: level.name }} />
              </dt>
              <dd>{level.text}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section>
        <h2>What is supported</h2>
        <dl className="vg-legend">
          {Object.entries(file.support).map(([id, support]) => (
            <div key={id}>
              <dt>
                <StatusTag status={{ id, name: support.name }} />
              </dt>
              <dd>{support.text}</dd>
            </div>
          ))}
        </dl>
      </section>
      {issues.length > 0 && (
        <section>
          <h2>Known issues</h2>
          <ul className="vg-issues">
            {issues.map((issue) => (
              <li key={issue.text}>
                <span>{issue.text}</span>
                <span className="hn-subtle">
                  {issueState(issue, vigil) === "fixed" ? `Fixed in Vigil ${issue.fixedIn}` : "Open"} · {scopeOf(file, issue)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section>
        <h2>Checks by version</h2>
        <ul className="vg-issues">
          {checks.map((entry) => (
            <li key={entry.text}>
              <span>Minecraft {entry.versions}</span>
              <span className="hn-subtle">{entry.text}</span>
            </li>
          ))}
        </ul>
      </section>
      {later.length > 0 && (
        <section>
          <h2>Not supported yet</h2>
          <ul className="vg-issues">
            {later.map((entry) => (
              <li key={entry.name}>
                <span>{entry.name}</span>
                <StatusTag status={{ id: entry.support, name: file.support[entry.support]?.name ?? entry.support }} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

/** Where an issue is. What it leaves out means all of them, and so does naming every one. */
function scopeOf(file: CompatibilityFile, issue: Issue): string {
  const names = (part: Record<string, { name: string }>, ids: string[] | undefined) =>
    ids && ids.length < Object.keys(part).length ? joinWords(ids.map((id) => part[id]?.name ?? id)) : "";
  const parts = [
    issue.minecraft && `Minecraft ${versionRange(file, issue.minecraft)}`,
    names(file.clients, issue.clients),
    names(file.loaders, issue.loaders),
    names(file.editions, issue.editions),
    names(file.systems, issue.systems),
  ].filter(Boolean);
  return parts.length ? parts.join(", ") : "everywhere";
}
