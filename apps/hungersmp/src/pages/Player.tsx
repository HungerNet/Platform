import { Badge, ErrorState, formatStat, NotFoundState, parseTime, PlayerHead, prettyId, relativeTime, Skeleton, usePageTitle } from "@hungernet/ui";
import type { MinecraftPlayerDetail } from "@hungernet/types";
import { ArrowLeft } from "lucide-react";
import { Link, useParams } from "react-router-dom";
import { boardPath, byGroup } from "../boards";
import { Milestones } from "../components/Milestones";
import { ProfileLink } from "../components/PlayerRow";
import { Wins } from "../components/Wins";
import { isNotFound, useNoIndex, usePlayer } from "../stats";

const date = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

export function Player() {
  const { name = "" } = useParams();
  const { data: player, error, reload } = usePlayer(name);
  usePageTitle(player?.name ?? name, "Hunger SMP");
  useNoIndex();

  if (error && !player) {
    return isNotFound(error) ? (
      <NotFoundState
        title={`No statistics for ${name}`}
        description="They haven't played here, have changed their name, or keep their statistics to themselves."
        homeTo="/players"
        homeLabel="Find a player"
      />
    ) : (
      <ErrorState page error={error} onRetry={() => void reload()} title="Couldn't load this player" />
    );
  }

  return (
    <div className="hn-container smp-page smp-player">
      <Link to="/players" className="smp-back">
        <ArrowLeft size={16} aria-hidden="true" /> Players
      </Link>
      {!player ? (
        <div className="smp-stack" aria-busy="true">
          <Skeleton height={112} />
          <Skeleton height={220} />
        </div>
      ) : (
        <PlayerDetails player={player} />
      )}
    </div>
  );
}

function PlayerDetails({ player }: { player: MinecraftPlayerDetail }) {
  const others = [
    { label: "Jumps", value: player.jumps.toLocaleString() },
    // Stored in tenths of a health point; a heart is two points.
    { label: "Damage dealt", value: `${Math.round(player.damage_dealt / 20).toLocaleString()} hearts` },
    { label: "Items crafted", value: player.items_crafted.toLocaleString() },
  ];
  return (
    <div className="smp-stack">
      <header className="smp-player-head">
        <PlayerHead name={player.name} skin={player.skin} size={96} />
        <div>
          <h1>{player.name}</h1>
          <p className="hn-cluster">
            {player.edition === "bedrock" && <Badge>Bedrock</Badge>}
            <ProfileLink player={player} />
            <span>Last seen {relativeTime(player.last_seen)}</span>
            <span>First seen {date.format(parseTime(player.first_seen))}</span>
          </p>
        </div>
      </header>

      <div className="smp-stat-groups">
        {byGroup(player.stats, (stat) => stat).map((group) => (
          <section key={group.name} aria-label={group.name || "Statistics"}>
            {group.name && <h2>{group.name}</h2>}
            <ul className="smp-player-stats">
              {group.items.map((stat) => (
                <li key={stat.key}>
                  <Link to={boardPath({ board: stat.key })}>
                    <span>{stat.label}</span>
                    <strong>{formatStat(stat.value, stat.unit)}</strong>
                    <span className="smp-player-rank" data-rank={stat.rank ?? undefined}>
                      {stat.rank ? `#${stat.rank.toLocaleString()} of ${player.ranked_players.toLocaleString()}` : "Not ranked"}
                    </span>
                    {!!stat.this_week && <span className="smp-player-week">+{formatStat(stat.this_week, stat.unit)} this week</span>}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>

      <Wins wins={player.wins ?? []} />
      <Milestones player={player} />

      <div className="smp-player-more">
        <Bars title="Mined the most" values={player.top_mined} empty="Nothing mined yet." />
        <Bars title="Killed the most" values={player.top_killed} empty="No mobs killed yet." />
        <section className="smp-panel">
          <h2>And also</h2>
          <dl className="hn-dl">
            {others.map((item) => (
              <div key={item.label} style={{ display: "contents" }}>
                <dt>{item.label}</dt>
                <dd className="hn-tabular">{item.value}</dd>
              </div>
            ))}
          </dl>
        </section>
      </div>
    </div>
  );
}

/** The highest few of something, with the numbers written out. */
function Bars({ title, values, empty }: { title: string; values: Record<string, number>; empty: string }) {
  const rows = Object.entries(values)
    .filter(([, value]) => value > 0)
    .sort(([, a], [, b]) => b - a);
  const most = rows[0]?.[1] ?? 1;
  return (
    <section className="smp-panel">
      <h2>{title}</h2>
      {rows.length === 0 ? (
        <p className="hn-subtle">{empty}</p>
      ) : (
        <ol className="smp-bars">
          {rows.map(([id, value]) => (
            <li key={id}>
              <span>{prettyId(id)}</span>
              <span className="hn-tabular">{value.toLocaleString()}</span>
              <span className="smp-bar" aria-hidden="true">
                <span style={{ width: `${(value / most) * 100}%` }} />
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
