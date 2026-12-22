import type { MinecraftPlayerDetail, PlayerMilestone } from "@hungernet/types";
import { formatStat, parseTime, relativeTime } from "@hungernet/ui";
import { Award } from "lucide-react";
import { useRecentMilestones } from "../stats";
import { PlayerName } from "./PlayerRow";

const date = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

/** Each statistic's round numbers: the last one reached, and how far the next one is. */
export function Milestones({ player }: { player: MinecraftPlayerDetail }) {
  const all = player.milestones ?? [];
  if (all.length === 0) return null;
  const rows = player.stats
    .map((stat) => ({ stat, steps: all.filter((milestone) => milestone.board === stat.key) }))
    .filter((row) => row.steps.length > 0);
  return (
    <section aria-labelledby="milestones-title">
      <div className="smp-section-head">
        <h2 id="milestones-title">Milestones</h2>
        <span className="hn-subtle">
          {all.filter((milestone) => milestone.reached).length} of {all.length} reached
        </span>
      </div>
      <ul className="smp-milestones">
        {rows.map(({ stat, steps }) => (
          <Track key={stat.key} label={stat.label} value={stat.value} unit={stat.unit} steps={steps} />
        ))}
      </ul>
    </section>
  );
}

function Track({ label, value, unit, steps }: { label: string; value: number; unit: MinecraftPlayerDetail["stats"][number]["unit"]; steps: PlayerMilestone[] }) {
  const last = steps.filter((step) => step.reached).at(-1);
  const next = steps.find((step) => !step.reached);
  const done = next ? Math.min(1, value / next.value) : 1;
  return (
    <li className="smp-panel" data-reached={last ? "" : undefined}>
      <Award aria-hidden="true" />
      <div>
        <span className="hn-subtle">{label}</span>
        <strong>{last ? last.title : "None yet"}</strong>
        {last?.reached_at && <span className="hn-subtle">{date.format(parseTime(last.reached_at))}</span>}
      </div>
      {next ? (
        <div className="smp-milestone-next">
          <span>
            Next: {next.title}
          </span>
          <span className="hn-tabular">{Math.floor(done * 100)}%</span>
          <span className="smp-bar" role="img" aria-label={`${formatStat(value, unit)} of ${formatStat(next.value, unit)}`}>
            <span style={{ width: `${done * 100}%` }} />
          </span>
        </div>
      ) : (
        <p className="smp-milestone-next">That&apos;s all of them.</p>
      )}
    </li>
  );
}

/** What players reached lately. Nothing at all until somebody has. */
export function RecentMilestones() {
  const { data } = useRecentMilestones();
  if (!data?.length) return null;
  return (
    <section aria-labelledby="recent-title">
      <div className="smp-section-head">
        <h2 id="recent-title">Latest milestones</h2>
      </div>
      <ul className="smp-board smp-panel">
        {data.map((item) => (
          <li key={`${item.player.uuid} ${item.title}`}>
            <PlayerName player={item.player} />
            <span className="smp-milestone-title">reached {item.title}</span>
            <time className="smp-board-value" dateTime={item.reached_at}>
              {relativeTime(item.reached_at)}
            </time>
          </li>
        ))}
      </ul>
    </section>
  );
}
