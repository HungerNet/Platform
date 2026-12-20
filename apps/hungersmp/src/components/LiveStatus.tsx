import { Skeleton } from "@hungernet/ui";
import { useServerStatus, type ServerStatus } from "../server";

/** Online state + player count. Pass `status` when the page already holds it (one request per page). */
export function LiveStatusView({ status }: { status: ServerStatus | null | undefined }) {
  if (status === null) return null;
  return (
    <div className="smp-live" aria-live="polite">
      {status === undefined ? (
        <Skeleton width={180} height={16} />
      ) : (
        <>
          <span className="smp-live-dot hn-ping" data-online={status.online || undefined} aria-hidden="true" />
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

/** Self-fetching variant from mcsrvstat.us. Renders nothing if the lookup fails. */
export function LiveStatus() {
  return <LiveStatusView status={useServerStatus()} />;
}
