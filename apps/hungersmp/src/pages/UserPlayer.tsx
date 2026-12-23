import { ErrorState, LoadingState } from "@hungernet/ui";
import { Navigate, useParams } from "react-router-dom";
import { isNotFound, playerPath, useNoIndex, usePlayerOfUser } from "../stats";

/**
 * `/user/<HungerNet username>`: on to the player they linked, whose name is often a different one.
 * Without a linked player, the name is taken for a player's. The Worker does the same for links
 * from elsewhere.
 */
export function UserPlayer() {
  const { username = "" } = useParams();
  const { data: player, error, reload } = usePlayerOfUser(username);
  useNoIndex();
  if (player || isNotFound(error)) return <Navigate to={playerPath(player?.name ?? username)} replace />;
  if (error) return <ErrorState page error={error} onRetry={() => void reload()} title="Couldn't find this player" />;
  return <LoadingState />;
}
