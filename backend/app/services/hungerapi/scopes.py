"""The permission nodes HungerAPI can hand out.

This list is the limit, whatever the settings say: nodes that change something on the server
(``server.run``, ``players.ban``, …) aren't in it, nor is ``players.whitelist``, which also changes
the whitelist; ``players.whitelist.read`` only reads it. Wildcards aren't either, because they
include the nodes that later versions of HungerBridge add.
"""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass
from typing import Literal

# Who decides, from the most open. A request is as strict as the strictest thing it asks for.
#   off     nobody can ask for it
#   auto    approved right away
#   review  a reviewer decides
#   reason  a reviewer decides, and has to be told what it's for
Level = Literal["off", "auto", "review", "reason"]
LEVELS: tuple[Level, ...] = ("off", "auto", "review", "reason")


@dataclass(frozen=True)
class Scope:
    node: str
    group: str
    label: str
    description: str
    level: Level
    preselected: bool = False
    # Why to think twice, for the admin app and the request form.
    warning: str | None = None
    # Whether it takes HungerBridge 5-beta.2, which can also create tokens with limits of their own.
    newer: bool = False


_ALL = (
    Scope("server.ping", "Server", "Ping", "Whether the server answers", "auto", True),
    Scope("server.meta", "Server", "Version", "Its software and Minecraft version", "auto", True),
    Scope(
        "server.status",
        "Server",
        "Status",
        "TPS, players online, memory and uptime, in one request",
        "auto",
        True,
    ),
    Scope(
        "server.status.basic",
        "Server",
        "Status without names",
        "The same, with how many players are online but not who",
        "auto",
        newer=True,
    ),
    Scope("players.list", "Players", "Player list", "Who's online", "auto", True),
    Scope(
        "players.info",
        "Players",
        "Player details",
        "One player's game mode, health, level, bans and more",
        "off",
        warning="Includes where the player is right now, so it can be used to hunt people.",
    ),
    Scope(
        "players.info.basic",
        "Players",
        "Player details without the place",
        "One player's game mode, health, level, bans and more, but not where they are",
        "review",
        newer=True,
    ),
    Scope(
        "players.whitelist.read",
        "Players",
        "Whitelist",
        "Whether the whitelist is on, and who's on it",
        "review",
        newer=True,
    ),
    Scope(
        "events.read",
        "Events",
        "Game events",
        "Joins, leaves, deaths, advancements and low TPS, as they happen",
        "review",
        warning="Each program that listens holds a connection. Tokens of one issuer share 16.",
    ),
    Scope(
        "events.chat",
        "Events",
        "Chat events",
        "What players say in chat",
        "off",
        warning="Players' chat, live. Needs game events too.",
    ),
    Scope(
        "events.audit",
        "Events",
        "Audit events",
        "What programs do through HungerBridge",
        "off",
        warning="Shows what the server's own bots and admins do, with their commands.",
    ),
    Scope("world.tps", "World", "TPS", "Ticks per second, now and on average", "auto"),
    Scope("world.mspt", "World", "MSPT", "How long a tick takes", "auto"),
    Scope("world.time", "World", "Time", "The time and day in the game", "auto"),
    Scope("world.weather", "World", "Weather", "Clear, rain or thunder", "auto"),
    Scope("world.chunks", "World", "Chunks", "How many chunks are loaded", "review"),
    Scope("world.entities", "World", "Entities", "How many entities are loaded", "review"),
    Scope("system.uptime", "System", "Uptime", "How long the server has been running", "auto"),
    Scope("system.cpu", "System", "CPU", "Processor load", "review"),
    Scope("system.memory", "System", "Memory", "Memory used and available", "review"),
    Scope("system.gc", "System", "Garbage collection", "Java's garbage collector", "review"),
    Scope("system.threads", "System", "Threads", "Java's threads", "review"),
    Scope("system.network", "System", "Network", "Traffic of the machine", "review"),
    Scope(
        "server.stream",
        "Server",
        "Console",
        "Everything the server writes to its console, live",
        "off",
        warning="Has the chat, private messages and the IP address of everyone who joins.",
    ),
)
SCOPES: dict[str, Scope] = {scope.node: scope for scope in _ALL}

DEFAULT_LIFETIMES: tuple[tuple[int, Level], ...] = (
    (30, "auto"),
    (90, "auto"),
    (365, "review"),
    (0, "reason"),
)

# What an issuer needs besides the scopes it hands out.
ISSUER_NODES = ("tokens.create", "tokens.list", "tokens.rotate", "tokens.revoke")
# What one of them needs to keep players who hid themselves out of the API (privacy.py).
HIDING_NODES = ("players.hidden", "players.hide")
# A wildcard leaves these out (HungerBridge's ENDPOINTS.md, "Permission nodes").
_ONLY_BY_NAME = {
    "server.run",
    "server.stop",
    "players.kick",
    "players.ban",
    "players.whitelist",
    "players.message",
    "players.whitelist.read",
    *HIDING_NODES,
    "tokens.create",
    "tokens.rotate",
    "tokens.revoke",
}
_CHANGES_THINGS = (
    *sorted(_ONLY_BY_NAME - {*ISSUER_NODES, *HIDING_NODES, "players.whitelist.read"}),
    "server.log",
)
# A node includes its smaller version.
_INCLUDED_IN = {
    "server.status.basic": "server.status",
    "players.info.basic": "players.info",
    "players.whitelist.read": "players.whitelist",
}


def holds(permissions: Iterable[str], node: str) -> bool:
    """Whether ``permissions``, which may have wildcards, include ``node``."""
    held = set(permissions)
    if node in held or "*" in held:
        return True
    if (whole := _INCLUDED_IN.get(node)) and holds(held, whole):
        return True
    return node not in _ONLY_BY_NAME and f"{node.split('.')[0]}.*" in held


def writes(permissions: Iterable[str]) -> list[str]:
    """The nodes among ``permissions`` that change something: an issuer has no use for them."""
    held = set(permissions)
    return [node for node in _CHANGES_THINGS if holds(held, node)]


def strictest(levels: Iterable[Level]) -> Level:
    """``off`` wins; then the one that asks for most."""
    found = set(levels)
    if "off" in found:
        return "off"
    return max(found, key=LEVELS.index, default="auto")


def in_order(nodes: Iterable[str]) -> list[str]:
    wanted = set(nodes)
    return [node for node in SCOPES if node in wanted]


def without_parts(nodes: Iterable[str]) -> list[str]:
    """In order, and without the smaller version of a node that's there too."""
    wanted = set(nodes)
    return in_order(node for node in wanted if _INCLUDED_IN.get(node) not in wanted)
