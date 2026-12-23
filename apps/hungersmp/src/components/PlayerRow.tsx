import type { MinecraftPlayer } from "@hungernet/types";
import { hubUrl } from "@hungernet/api-client";
import { PlayerHead } from "@hungernet/ui";
import type { CSSProperties } from "react";
import { Link } from "react-router-dom";
import { playerPath } from "../stats";

/** Head and name, linking to the player's page. */
export function PlayerName({ player, size = 32 }: { player: MinecraftPlayer; size?: number }) {
  return (
    <Link to={playerPath(player.name)} className="smp-player-name">
      <PlayerHead name={player.name} skin={player.skin} size={size} />
      <span>{player.name}</span>
    </Link>
  );
}

/** Their HungerNet profile, when they show it. */
export function ProfileLink({ player }: { player: MinecraftPlayer }) {
  if (!player.profile) return null;
  return (
    <a href={hubUrl(`/user/${encodeURIComponent(player.profile.username)}`)} className="smp-player-profile">
      @{player.profile.username}
    </a>
  );
}

/** A player in a list: the name, and their HungerNet profile next to it (under it on phones). */
export function PlayerEntry({ player, size = 32 }: { player: MinecraftPlayer; size?: number }) {
  return (
    <div className="smp-player-entry" style={{ "--head": `${size}px` } as CSSProperties}>
      <PlayerName player={player} size={size} />
      <ProfileLink player={player} />
    </div>
  );
}
