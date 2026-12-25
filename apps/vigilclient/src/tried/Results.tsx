/**
 * The results as tables. The Worker draws them too (src/documents.tsx), for readers without
 * JavaScript, so nothing here may need a browser.
 */
import { BellRing, CircleCheck, CircleDashed, EyeOff, FileSearch, TriangleAlert, type LucideIcon } from "lucide-react";
import { isHonest, measuredOf, tally, type Explained, type TriedAgainst } from "./model";

const LOOKS: Record<string, [LucideIcon, string]> = {
  alert: [BellRing, "best"],
  evidence: [FileSearch, "good"],
  unnoticed: [EyeOff, "faint"],
  silent: [CircleCheck, "best"],
  wrong: [TriangleAlert, "warning"],
};

/** A result as icon and name; the icon alone never carries the meaning. */
export function ResultTag({ result }: { result: string }) {
  const [Icon, tone] = LOOKS[result.toLowerCase()] ?? [CircleDashed, "faint"];
  return (
    <span className="vg-status" data-tone={tone}>
      <Icon aria-hidden="true" />
      <span className="vg-status-name">{result}</span>
    </span>
  );
}

/** One version of Minecraft: how it went overall, and every try under its check. */
export function VersionResults({ version, results }: { version: TriedAgainst["versions"][number]; results: Explained[] }) {
  const tries = version.checks.flatMap((check) => check.tries);
  const groups = [
    { name: "Cheat modules", counts: tally(tries.filter((entry) => !isHonest(entry)), results) },
    { name: "Honest play", counts: tally(tries.filter(isHonest), results) },
  ].filter(({ counts }) => counts.length > 0);
  return (
    <div className="vg-tried">
      <dl className="vg-tally">
        {groups.map(({ name, counts }) => (
          <div key={name}>
            <dt>{name}</dt>
            {counts.map(({ result, count }) => (
              <dd key={result}>
                <ResultTag result={result} />
                <span className="vg-chip-count">{count}</span>
              </dd>
            ))}
          </div>
        ))}
      </dl>
      {version.checks.map((check) => (
        <section key={check.name}>
          <h3 className="vg-grid-title">{check.name}</h3>
          <div className="hn-table-wrap">
            <table className="hn-table vg-tries">
              <thead>
                <tr>
                  <th scope="col">Tried against</th>
                  <th scope="col">How it was set</th>
                  <th scope="col">Result</th>
                  <th scope="col">Measured</th>
                  <th scope="col">Note</th>
                </tr>
              </thead>
              <tbody>
                {check.tries.map((entry, index) => (
                  <tr key={index}>
                    <td data-col="against">{entry.against}</td>
                    <td data-col="setup">{entry.setup}</td>
                    <td data-col="result">
                      <ResultTag result={entry.result} />
                    </td>
                    <td data-col="measured">{measuredOf(entry)}</td>
                    <td data-col="note">{entry.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}
    </div>
  );
}
