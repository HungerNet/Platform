import { settingsUrl } from "@hungernet/api-client";
import type { LeaderboardSpan } from "@hungernet/types";
import { dayName } from "../periods";

/** Below every list of ranked players. */
export function BoardNotes({ span }: { span?: LeaderboardSpan | null }) {
  return (
    <>
      {span?.counted_from && <p className="smp-note">Counted from {dayName(span.counted_from)}, when weeks and months began.</p>}
      <p className="smp-note">
        Is this you? Type <code>/link</code> on the server to connect your player to your HungerNet account. Then you can show it on your profile, or{" "}
        <a href={settingsUrl("minecraft")}>hide it from these lists</a>.
      </p>
    </>
  );
}
