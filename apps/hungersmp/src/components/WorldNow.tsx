import { Badge, Skeleton } from "@hungernet/ui";
import type { FeastAndFamine } from "@hungernet/types";
import { duration, STATES } from "../feastAndFamine";

/** The state of the world right now, as players in the game are told. `null` when nobody knows. */
export function WorldNow({ data }: { data: FeastAndFamine | undefined }) {
  if (!data) return <Skeleton width={280} height={86} />;
  const { world } = data;
  if (!world) return null;
  const name = stateName(data, world.state);
  return (
    <div className="smp-world" data-state={world.state} aria-live="polite">
      <span className="smp-world-label">
        <span className={world.paused ? "smp-live-dot" : "smp-live-dot hn-ping"} data-online={world.paused ? undefined : true} aria-hidden="true" /> The world right now
      </span>
      <strong>
        {name}
        {world.tier && <span> · {world.tier}</span>}
      </strong>
      <span className="smp-world-age">For {world.age_seconds < 60 ? "less than a minute" : duration(world.age_seconds)}</span>
      {world.paused && <span className="smp-world-age">Paused until someone joins</span>}
      {(world.change_coming || world.surge || world.champions.length > 0) && (
        <span className="hn-cluster">
          {world.change_coming && <Badge tone="warning">Something is about to change</Badge>}
          {world.surge && <Badge tone="danger">Blight Surge</Badge>}
          {world.champions.map((champion) => (
            <Badge key={champion} tone="danger">
              {champion} is here
            </Badge>
          ))}
        </span>
      )}
    </div>
  );
}

/** What the server calls a state. */
export const stateName = (data: FeastAndFamine | undefined, id: string): string =>
  data?.states.find((state) => state.id === id)?.name || (STATES.find((state) => state.id === id)?.name ?? id);
