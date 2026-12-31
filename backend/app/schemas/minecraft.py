from __future__ import annotations

import logging
import re
from datetime import date, datetime
from typing import Annotated, Any
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator

from app.schemas.feast_and_famine import FeastAndFamineInfo
from app.schemas.public import ProfilePerson

logger = logging.getLogger("hungernet.api")

# Java names are 3-16 characters; Floodgate puts a prefix such as "." in front of Bedrock ones,
# which may contain spaces (it turns them into "_").
PlayerName = Annotated[str, Field(min_length=1, max_length=32, pattern=r"^[^\s\x00-\x1f<>]+$")]
Total = Annotated[int, Field(ge=0, le=2**62)]
_ID = re.compile(r"^[a-z0-9_.-]+:[a-z0-9_./-]+$")
MAX_REPORTED_PLAYERS = 200

# From the mod --------------------------------------------------------------------------------


class BridgeStats(BaseModel):
    """Totals from the player's vanilla statistics."""

    play_seconds: Total = 0
    deaths: Total = 0
    player_kills: Total = 0
    mob_kills: Total = 0
    distance_cm: Total = 0
    blocks_mined: Total = 0
    # Since 1.2.0 of the mod; ``None`` from an older one, which doesn't know.
    villager_trades: Total | None = None
    # Since 1.3.0: the level and progress to the next one, right now. Level 34 and a half is 3450.
    xp_centilevels: Total | None = None
    jumps: Total = 0
    damage_dealt: Total = 0
    items_crafted: Total = 0
    # The highest few, e.g. {"minecraft:stone": 120}.
    top_mined: dict[str, Total] = Field(default_factory=dict, max_length=10)
    top_killed: dict[str, Total] = Field(default_factory=dict, max_length=10)

    @field_validator("top_mined", "top_killed")
    @classmethod
    def known_ids(cls, value: dict[str, int]) -> dict[str, int]:
        return {key: count for key, count in value.items() if len(key) <= 80 and _ID.match(key)}

    def details(self) -> dict[str, Any]:
        return self.model_dump(
            include={"jumps", "damage_dealt", "items_crafted", "top_mined", "top_killed"}
        )


class BridgePlayer(BaseModel):
    uuid: UUID
    name: PlayerName
    first_seen: datetime | None = None
    last_seen: datetime
    stats: BridgeStats


class BridgeReport(BaseModel):
    """Sent every minute, with the players whose statistics changed."""

    online: int = Field(ge=0, le=100_000)
    max_players: int = Field(ge=0, le=1_000_000)
    platform: str | None = Field(default=None, max_length=32)
    minecraft_version: str | None = Field(default=None, max_length=32)
    mod_version: str | None = Field(default=None, max_length=32)
    # Whether the server has Feast & Famine and shares it. Before 1.5.0 the mod doesn't say.
    feast_and_famine: bool | None = None
    players: list[BridgePlayer] = Field(default_factory=list, max_length=MAX_REPORTED_PLAYERS)

    @field_validator("players", mode="before")
    @classmethod
    def skip_invalid(cls, value: Any) -> Any:
        """Leave out players that can't be taken in, so the others still get through."""
        if not isinstance(value, list) or len(value) > MAX_REPORTED_PLAYERS:
            return value
        players = []
        for item in value:
            try:
                players.append(BridgePlayer.model_validate(item))
            except ValidationError as exc:
                name = item.get("name") if isinstance(item, dict) else None
                problems = "; ".join(
                    f"{'.'.join(map(str, error['loc']))}: {error['msg']}" for error in exc.errors()
                )
                logger.warning("Skipped a reported Minecraft player, %.40r: %s", name, problems)
        return players


class BridgeMilestone(BaseModel):
    """For the mod to announce: "<name> reached <title>"."""

    uuid: str
    name: str
    title: str
    url: str | None = None


class BridgeReportResponse(BaseModel):
    server: str
    accepted: int
    milestones: list[BridgeMilestone] = Field(default_factory=list)
    resend: list[UUID] = Field(default_factory=list)
    """Players to send again, though nothing about them changed: they aren't hidden anymore."""


class BridgeLinkRequest(BaseModel):
    uuid: UUID
    name: PlayerName


class BridgeLinkResponse(BaseModel):
    code: str
    url: str
    expires_seconds: int


class BridgePlayerState(BaseModel):
    hidden: bool = False
    linked_to: ProfilePerson | None = None


class BridgePrivacyRequest(BaseModel):
    name: PlayerName
    hidden: bool


class BotLinksResponse(BaseModel):
    """Who gets the role for linked players on Discord."""

    server: str
    discord_ids: list[str] = Field(default_factory=list)


class BotLeaderboardEntry(BaseModel):
    rank: int
    name: str
    value: int
    # Their page on the server's site.
    url: str | None = None


class BotLeaderboardResponse(BaseModel):
    """The top of a leaderboard, for a Discord message."""

    server: str
    board: BoardInfo
    # ``None`` for all time.
    period: PeriodInfo | None = None
    total: int
    url: str | None = None
    entries: list[BotLeaderboardEntry] = Field(default_factory=list)


# Your linked players -------------------------------------------------------------------------


class LinkCodeRequest(BaseModel):
    code: str = Field(min_length=8, max_length=16)


class LinkRequest(LinkCodeRequest):
    show_on_profile: bool = True


class LinkPreview(BaseModel):
    uuid: str
    name: str
    skin: str | None = None
    server: str
    # The player is linked to another account, which loses it.
    moves: bool = False


class LinkedPlayer(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    uuid: str
    name: str
    edition: str
    skin: str | None = None
    hidden: bool
    show_on_profile: bool
    linked_at: datetime | None = None


class LinkedPlayerUpdate(BaseModel):
    show_on_profile: bool | None = None
    hidden: bool | None = None


# Public --------------------------------------------------------------------------------------


class BoardInfo(BaseModel):
    key: str
    label: str
    unit: str
    # The heading it's under. Boards come in the order to show them, those of one group together.
    group: str = ""
    # What players have right now, rather than a total: there are no weeks and months of it.
    current: bool = False
    # Nobody is on it with less.
    minimum: int = 1


class PlayerSummary(BaseModel):
    uuid: str
    name: str
    edition: str = "java"
    skin: str | None = None
    # Their HungerNet profile, when they show it.
    profile: ProfilePerson | None = None


class ServerResponse(BaseModel):
    key: str
    name: str
    address: str | None = None
    # ``None``: not measured lately.
    online: bool | None = None
    players: int | None = None
    max_players: int | None = None
    minecraft_version: str | None = None
    # Players with statistics. 0 until the server's mod is connected.
    known_players: int = 0
    # HungerNet Bot gives linked players a role in the server's Discord.
    discord_role: bool = False
    boards: list[BoardInfo] = Field(default_factory=list)


class HistoryPoint(BaseModel):
    at: datetime
    average: float
    peak: int
    uptime: float


class HistoryResponse(BaseModel):
    range: str
    bucket_minutes: int
    points: list[HistoryPoint] = Field(default_factory=list)
    uptime: float | None = None
    average: float | None = None
    peak: int | None = None
    peak_at: datetime | None = None
    since: datetime | None = None


class LeaderboardEntry(BaseModel):
    rank: int
    value: int
    player: PlayerSummary


class PeriodInfo(BaseModel):
    """The week (from Monday) or month a leaderboard covers, in UTC days."""

    kind: str
    start: date
    # The last day.
    end: date
    # A day in the one before and after, for ``date``. ``None`` when there's nothing there.
    previous: date | None = None
    next: date | None = None
    # When counting by day began, if that was after ``start``.
    counted_from: date | None = None


class LeaderboardResponse(BaseModel):
    board: BoardInfo
    # ``None`` for all time.
    period: PeriodInfo | None = None
    total: int
    entries: list[LeaderboardEntry] = Field(default_factory=list)


class BoardLeaders(BaseModel):
    board: BoardInfo
    entries: list[LeaderboardEntry] = Field(default_factory=list)


class LeadersResponse(BaseModel):
    """The first few of every leaderboard."""

    # ``None`` for all time. Boards of what players have right now are the same in every period.
    period: PeriodInfo | None = None
    boards: list[BoardLeaders] = Field(default_factory=list)


class PlayerStat(BoardInfo):
    value: int
    rank: int | None = None
    # Of ``value``, what was added since Monday.
    this_week: int = 0


class PlayerMilestone(BaseModel):
    board: str
    value: int
    title: str
    reached: bool
    # ``None`` when it was reached before the platform was counting.
    reached_at: datetime | None = None


class RecentMilestone(BaseModel):
    player: PlayerSummary
    board: str
    title: str
    reached_at: datetime


class PastWinner(BaseModel):
    """First when a week or month was over."""

    kind: str
    start: date
    end: date
    value: int
    player: PlayerSummary


class PlayerWins(BaseModel):
    """How often a player won one leaderboard."""

    board: str
    label: str
    weeks: int
    months: int
    # The last one they won.
    kind: str
    start: date
    end: date


class PlayerResponse(PlayerSummary):
    server: str
    first_seen: datetime
    last_seen: datetime
    ranked_players: int
    stats: list[PlayerStat] = Field(default_factory=list)
    # Every one there is, lowest first per board.
    milestones: list[PlayerMilestone] = Field(default_factory=list)
    # Only the leaderboards they've won.
    wins: list[PlayerWins] = Field(default_factory=list)
    jumps: int = 0
    damage_dealt: int = 0
    items_crafted: int = 0
    top_mined: dict[str, int] = Field(default_factory=dict)
    top_killed: dict[str, int] = Field(default_factory=dict)


# Admin ---------------------------------------------------------------------------------------


class ServerAdminResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    key: str
    name: str
    address: str | None = None
    website_url: str | None = None
    monitored: bool
    has_token: bool
    token_created_at: datetime | None = None
    reported_at: datetime | None = None
    platform: str | None = None
    minecraft_version: str | None = None
    mod_version: str | None = None
    known_players: int = 0
    linked_players: int = 0
    has_bot_token: bool = False
    bot_token_created_at: datetime | None = None
    bot_seen_at: datetime | None = None
    # ``None`` when its Feast & Famine isn't linked.
    feast_and_famine: FeastAndFamineInfo | None = None


class ServerWriteRequest(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    address: str | None = Field(
        default=None,
        max_length=255,
        pattern=r"^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?(:\d{1,5})?$",
    )
    website_url: str | None = Field(default=None, max_length=500, pattern=r"^https://[^\s/]+$")
    monitored: bool = True

    @field_validator("address", "website_url", mode="before")
    @classmethod
    def blank_is_none(cls, value: Any) -> Any:
        return (value.strip().rstrip("/") or None) if isinstance(value, str) else value


class ServerCreateRequest(ServerWriteRequest):
    key: str = Field(min_length=2, max_length=48, pattern=r"^[a-z0-9]+(-[a-z0-9]+)*$")


class ServerTokenResponse(BaseModel):
    """Shown once."""

    token: str
