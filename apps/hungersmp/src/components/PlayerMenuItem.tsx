import { settingsUrl } from "@hungernet/api-client";
import { useApiQuery } from "@hungernet/auth";
import type { LinkedPlayer } from "@hungernet/types";
import { MenuItem } from "@hungernet/ui";
import { Pickaxe } from "lucide-react";
import { Link } from "react-router-dom";
import { playerPath } from "../stats";

/** In the account menu: the page of each player they linked, or the way to link one. */
export function PlayerMenuItem() {
  const { data: linked, error } = useApiQuery<LinkedPlayer[]>("/users/me/minecraft");
  if (!linked) return error ? null : <MenuItem icon={<Pickaxe />} disabled>Your player page</MenuItem>;
  // Hidden ones have no page.
  const shown = linked.filter((player) => !player.hidden);
  if (shown.length === 0) {
    return (
      <MenuItem asChild>
        <a href={settingsUrl("minecraft")}>
          <Pickaxe />
          <span>{linked.length ? "Your Minecraft account" : "Link your Minecraft account"}</span>
        </a>
      </MenuItem>
    );
  }
  return shown.map((player) => (
    <MenuItem key={player.uuid} asChild>
      <Link to={playerPath(player.name)}>
        <Pickaxe />
        <span>{shown.length > 1 ? `Player page of ${player.name}` : "Your player page"}</span>
      </Link>
    </MenuItem>
  ));
}
