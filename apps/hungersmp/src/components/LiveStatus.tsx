import { Skeleton } from "@hungernet/ui";
import { useServerStatus } from "../server";

/** Online state + player count from mcsrvstat.us. Renders nothing if the lookup fails. */
export function LiveStatus() {
  const status = useServerStatus();
  if (status === null) return null;
  return (
    <div className="smp-live" aria-live="polite">
      {status === undefined ? (
        <Skeleton width={180} height={16} />
      ) : (
        <>
          <span className="smp-live-dot" data-online={status.online || undefined} aria-hidden="true" />
          <span>
            {status.online ? (
              <>
                <strong>Online</strong>
                {status.players && (
                  <>
                    {" · "}
                    <strong className="hn-tabular">{status.players.online}</strong>
                    {status.players.max ? ` / ${status.players.max}` : ""} players
                  </>
                )}
              </>
            ) : (
              <strong>Offline right now</strong>
            )}
          </span>
          <span className="smp-live-source">Live · mcsrvstat.us</span>
        </>
      )}
    </div>
  );
}
