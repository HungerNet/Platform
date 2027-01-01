"""What a server says about its Feast & Famine (format 1), and the news its mod has.

The mod builds the first in ``WorldSnapshot``; Hunger SMP Link sends both. It holds the
configuration in use and the state of the world now, and nothing about what comes next or about
players. Fields it doesn't know are ignored, so a newer mod keeps working.
"""

from __future__ import annotations

import json
from datetime import datetime
from typing import Annotated, Any, Literal

from pydantic import BaseModel, BeforeValidator, Field, field_validator

MAX_EVENTS = 50
MAX_EVENT_SIZE = 16_000

StateId = Literal["plenty", "balance", "famine_1", "famine_2", "famine_3", "blight"]


def _clip(length: int) -> BeforeValidator:
    return BeforeValidator(lambda value: value[:length] if isinstance(value, str) else value)


Name = Annotated[str, _clip(120)]
Text = Annotated[str, _clip(500)]
Version = Annotated[str, _clip(32)]
Seconds = Annotated[float, Field(ge=0, le=366 * 86_400, allow_inf_nan=False)]
Share = Annotated[float, Field(ge=0, le=1, allow_inf_nan=False)]
Factor = Annotated[float, Field(ge=0, le=1_000_000, allow_inf_nan=False)]
Amount = Annotated[int, Field(ge=0, le=1_000_000)]
MinecraftId = Annotated[str, Field(max_length=120, pattern=r"^[a-z0-9_.-]+:[a-z0-9_./-]+$")]
Color = Literal["pink", "blue", "red", "green", "yellow", "purple", "white"]


class FafRange(BaseModel):
    """A wait between ``min`` and ``max`` seconds, usually close to ``typical``."""

    min: Seconds
    typical: Seconds
    max: Seconds


class FafState(BaseModel):
    id: StateId
    name: Name


class FafTier(BaseModel):
    name: Name
    from_seconds: Seconds


class FafStateTimings(BaseModel):
    id: StateId
    # ``None`` when the state never ends on its own.
    average_seconds: Seconds | None = None
    reconsiders: FafRange | None = None
    tiers: list[FafTier] = Field(default_factory=list, max_length=8)


class FafChampionTimings(BaseModel):
    appears_after: FafRange
    warning_seconds: Seconds


class FafSurgeTimings(BaseModel):
    states: list[StateId] = Field(default_factory=list, max_length=6)
    quiet_seconds: Seconds
    duration: FafRange
    cooldown_seconds: Seconds


class FafTimings(BaseModel):
    """In active server time: a stopped or paused server doesn't move the world."""

    states: list[FafStateTimings] = Field(default_factory=list, max_length=6)
    blights_per_day: Factor | None = None
    warning: FafRange | None = None
    champion: FafChampionTimings | None = None
    surge: FafSurgeTimings | None = None
    endless_night: bool = False


class FafItem(BaseModel):
    id: MinecraftId
    min: Amount = 1
    max: Amount = 1
    # Its own name, for the mod's special items.
    name: Name | None = None
    enchantments: dict[str, Amount] = Field(default_factory=dict, max_length=64)
    # Enchanted at random, as at a table with this many levels. 0 for not.
    min_levels: Amount = 0
    max_levels: Amount = 0
    worn: bool = False
    # Extra attack reach in blocks.
    reach: Annotated[float, Field(ge=-100, le=100, allow_inf_nan=False)] = 0


class FafPoolEntry(BaseModel):
    item: FafItem
    # How often, relative to the others that the state can drop.
    weight: Factor
    # The mildest state that can drop it.
    from_state: StateId


class FafStateDrops(BaseModel):
    id: StateId
    # Of the drops that are rare in Minecraft itself.
    rare_multiplier: Factor = 1
    # Per kill, of one item from the pool.
    bonus_chance: Share = 0
    # Shares of natural monster spawns.
    blighted: Share = 0
    illusioners: Share = 0


class FafSurgeDrops(BaseModel):
    """On top of the state's own values."""

    rare_multiplier: Factor = 1
    bonus_multiplier: Factor = 1
    blighted_multiplier: Factor = 1


class FafWeapon(FafItem):
    # How often it's the one that drops, relative to the champion's others.
    weight: Factor = 1
    # Takes no other enchantments.
    locked: bool = False
    # What two of it in an anvil raise by a level, and up to which one.
    merges: dict[str, Amount] = Field(default_factory=dict, max_length=64)
    # Calls lightning where it lands in rain and thunderstorms.
    lightning: bool = False


class FafChampion(BaseModel):
    id: Annotated[str, Field(max_length=80, pattern=r"^[a-z0-9_]+$")]
    name: Name
    color: Color = "white"
    # How often it's the one that comes, relative to the others.
    weight: Factor = 1
    # At most one of them drops.
    weapons: list[FafWeapon] = Field(default_factory=list, max_length=50)
    weapon_chance: Share = 0


class FafBounty(BaseModel):
    id: Annotated[str, _clip(80)]
    name: Name
    description: Text = ""
    rewards: list[FafItem] = Field(default_factory=list, max_length=50)
    # Only there in the Blights it is drawn for.
    rotates: bool = False


class FafHunt(BaseModel):
    """Defeated Blighted Creatures draw out more champions in a Blight, one after the other."""

    # With the one that came by itself.
    max_champions: Amount
    kills: Amount
    kills_per_player: Amount = 0
    # More health for the second, twice that for the third.
    stronger: Factor = 0
    # Multiplies the chance of a weapon.
    weapon_chance: Factor = 1
    # More rolls for the second, twice that for the third.
    more_rolls: Amount = 0


class FafSpecialFood(BaseModel):
    """Some Blighted Creatures carry it. In a Blight it keeps hunger away for a while."""

    name: Name
    chance: Share
    relief_seconds: Seconds = 0


class FafFarming(BaseModel):
    """A player's kills in one area count up to ``full_kills``, then less, then not at all."""

    window_seconds: Seconds
    full_kills: Amount
    no_kills: Amount


class FafDrops(BaseModel):
    states: list[FafStateDrops] = Field(default_factory=list, max_length=6)
    surge: FafSurgeDrops | None = None
    # How much more often a Blighted Creature gives a bonus drop.
    blighted_bonus_multiplier: Factor = 1
    pool: list[FafPoolEntry] = Field(default_factory=list, max_length=300)
    # Of the apples that fall from leaves in Plenty. ``None`` when that's off.
    golden_apple_chance: Share | None = None
    # That a Blight brings one. ``None`` when none come.
    champion_chance: Share | None = None
    champions: list[FafChampion] = Field(default_factory=list, max_length=100)
    # ``None`` when that's off, or the mod is older than 1.0-dev.18.
    hunt: FafHunt | None = None
    champion_rolls: Amount = 0
    champion_pool: list[FafPoolEntry] = Field(default_factory=list, max_length=300)
    bounties: list[FafBounty] = Field(default_factory=list, max_length=200)
    # How many of those that rotate each Blight has.
    bounty_rotation: Amount = 0
    special_food: FafSpecialFood | None = None
    farming: FafFarming | None = None


class FafBlightedMob(BaseModel):
    """How much stronger than its species it is."""

    id: MinecraftId
    health: Factor = 1
    damage: Factor = 1
    speed: Factor = 1
    # It has one of these. The mod's own names, so a newer mod can have more.
    traits: list[Annotated[str, Field(max_length=40, pattern=r"^[a-z0-9_]+$")]] = Field(
        default_factory=list, max_length=20
    )


class FafBlighted(BaseModel):
    scale: Factor = 1
    follow_range: Factor = 0
    mobs: list[FafBlightedMob] = Field(default_factory=list, max_length=200)


class FafAbility(BaseModel):
    type: Annotated[str, Field(max_length=40, pattern=r"^[a-z0-9_]+$")]
    # Durations in seconds, chances from 0 to 1, distances in blocks.
    settings: dict[
        Annotated[str, Field(max_length=40)],
        bool | Annotated[float, Field(allow_inf_nan=False)] | Name,
    ] = Field(default_factory=dict, max_length=30)


class FafPhase(BaseModel):
    """From this share of its health on, it has these besides its own; the last phase's end."""

    below: Share
    abilities: list[FafAbility] = Field(default_factory=list, max_length=30)


class FafChampionStats(BaseModel):
    id: Annotated[str, Field(max_length=80, pattern=r"^[a-z0-9_]+$")]
    name: Name
    color: Color = "white"
    mob: MinecraftId
    health: Factor
    # What each further player nearby adds, as a share of it.
    health_per_player: Factor = 0
    damage: Factor = 0
    ranged_damage: Factor = 0
    speed: Factor = 1
    knockback_resistance: Share = 0
    scale: Factor = 1
    follow_range: Factor = 0
    totems: Amount = 0
    abilities: list[FafAbility] = Field(default_factory=list, max_length=30)
    phases: list[FafPhase] = Field(default_factory=list, max_length=20)


class FafCreatures(BaseModel):
    # ``None`` when there are none.
    blighted: FafBlighted | None = None
    champions: list[FafChampionStats] = Field(default_factory=list, max_length=100)


class FafWorld(BaseModel):
    """What players are told in the game."""

    state: StateId
    tier: Name | None = None
    age_seconds: Annotated[int, Field(ge=0, le=2**40)] = 0
    # Players were warned; where it leads isn't said.
    change_coming: bool = False
    surge: bool = False
    champions: list[Name] = Field(default_factory=list, max_length=100)
    # An empty server is paused, and the world's time stands still. Older mods don't say.
    paused: bool = False


class FafSnapshot(BaseModel):
    """Sent when something changes and every minute. A part the owner doesn't share is ``None``."""

    format: Literal[1]
    mod_version: Version | None = None
    minecraft_version: Version | None = None
    platform: Version | None = None
    states: list[FafState] = Field(default_factory=list, max_length=6)
    timings: FafTimings | None = None
    drops: FafDrops | None = None
    creatures: FafCreatures | None = None
    world: FafWorld | None = None

    @field_validator("format", mode="before")
    @classmethod
    def known_format(cls, value: Any) -> Any:
        if isinstance(value, int) and value > 1:
            raise ValueError("this version of Feast & Famine is newer than the website")
        return value


class FafEvents(BaseModel):
    """News, as the mod words it (``WebhookPayloads``): the bot knows what to make of it."""

    events: list[dict[str, Any]] = Field(max_length=MAX_EVENTS)

    @field_validator("events")
    @classmethod
    def check_events(cls, value: list[dict[str, Any]]) -> list[dict[str, Any]]:
        for event in value:
            for key in ("event", "event_id"):
                if not isinstance(event.get(key), str) or not 0 < len(event[key]) <= 64:
                    raise ValueError(f"an event needs a short {key}")
            if len(json.dumps(event)) > MAX_EVENT_SIZE:
                raise ValueError("an event is too large")
        return value


class FafAccepted(BaseModel):
    server: str


class FeastAndFamineResponse(BaseModel):
    """For the server's site. Everything is empty when the server doesn't have the mod."""

    installed: bool = False
    # The server reported in the last minutes. The configuration stays when it stops.
    live: bool = False
    reported_at: datetime | None = None
    mod_version: str | None = None
    states: list[FafState] = Field(default_factory=list)
    timings: FafTimings | None = None
    drops: FafDrops | None = None
    creatures: FafCreatures | None = None
    # ``None`` too when the server isn't live: nobody knows.
    world: FafWorld | None = None


class FeastAndFamineInfo(BaseModel):
    """For the admin app."""

    reported_at: datetime
    live: bool = False
    mod_version: str | None = None


class BotFafEvent(BaseModel):
    id: int
    at: datetime
    # As the mod sent it.
    data: dict[str, Any]


class BotFafResponse(BaseModel):
    """For HungerNet Bot, which asks every few seconds."""

    installed: bool = False
    live: bool = False
    states: list[FafState] = Field(default_factory=list)
    # ``None`` when the server isn't live or doesn't share it.
    world: FafWorld | None = None
    # What to ask ``after`` next time.
    last: int = 0
    events: list[BotFafEvent] = Field(default_factory=list)
