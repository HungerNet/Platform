import { IconButton, Skeleton, useCopy } from "@hungernet/ui";
import { Check, Copy } from "lucide-react";
import { SERVER_ADDRESS, type ServerStatus } from "../server";

/**
 * The hero's "server card": the logo floating over the live numbers. Static facts come from
 * the Info page (Java 1.21+ and Bedrock, hosted in Ashburn); live ones from mcsrvstat.us.
 */
export function ServerCard({ status }: { status: ServerStatus | null | undefined }) {
  const [copied, copy] = useCopy(1600);
  const players = status?.players;
  const fill = players && players.max > 0 ? Math.min(100, (players.online / players.max) * 100) : 0;

  return (
    <aside className="smp-server-card" aria-label="Server details">
      <div className="smp-logo-stage">
        <div className="smp-logo-glow hn-glow-pulse" aria-hidden="true" />
        <div className="hn-float smp-logo-float">
          <img src="/brand/hunger-smp.png" alt="Hunger SMP logo" width={168} height={168} className="smp-logo" />
        </div>
      </div>

      <div className="smp-address">
        <span className="smp-address-label">Server address</span>
        <code>{SERVER_ADDRESS}</code>
        <IconButton
          label={copied ? "Copied" : "Copy server address"}
          icon={copied ? <Check /> : <Copy />}
          size="sm"
          variant="ghost"
          onClick={() => void copy(SERVER_ADDRESS)}
        />
      </div>

      <dl className="smp-facts">
        <div>
          <dt>Status</dt>
          <dd>
            {status === undefined ? (
              <Skeleton width={64} height={14} />
            ) : status === null ? (
              "Unavailable"
            ) : (
              <span className="smp-fact-status" data-online={status.online || undefined}>
                <span className="smp-live-dot hn-ping" data-online={status.online || undefined} aria-hidden="true" />
                {status.online ? "Online" : "Offline"}
              </span>
            )}
          </dd>
        </div>
        <div>
          <dt>Players</dt>
          <dd className="hn-tabular">
            {status === undefined ? <Skeleton width={48} height={14} /> : players ? `${players.online} / ${players.max}` : "—"}
          </dd>
        </div>
        <div>
          <dt>Editions</dt>
          <dd>Java 1.21+ · Bedrock</dd>
        </div>
        <div>
          <dt>Region</dt>
          <dd>Ashburn</dd>
        </div>
      </dl>
      {players && (
        <div className="smp-players-bar" role="presentation">
          <span style={{ width: `${Math.max(fill, 2)}%` }} />
        </div>
      )}
    </aside>
  );
}
