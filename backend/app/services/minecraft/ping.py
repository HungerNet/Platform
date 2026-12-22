"""Asking a Minecraft server for its status, the way the game's server list does.

Only used for the addresses an administrator set, never for one a visitor typed: that would
let anyone make this server open connections on their behalf.
"""

from __future__ import annotations

import asyncio
import json
import logging
from dataclasses import dataclass

import httpx

logger = logging.getLogger("hungernet.api")

DEFAULT_PORT = 25565
TIMEOUT_SECONDS = 6
MAX_REPLY = 512 * 1024


class PingError(Exception):
    pass


@dataclass(frozen=True)
class ServerStatus:
    players: int
    max_players: int
    version: str | None = None


def split_address(address: str) -> tuple[str, int | None]:
    host, separator, port = address.strip().rpartition(":")
    if separator and port.isdigit() and host and ":" not in host:
        return host, int(port)
    return address.strip(), None


async def resolve(address: str) -> tuple[str, int]:
    """Follow the ``_minecraft._tcp`` SRV record, like the game does without a port."""
    host, port = split_address(address)
    if port is not None:
        return host, port
    try:
        async with httpx.AsyncClient(timeout=TIMEOUT_SECONDS) as client:
            response = await client.get(
                "https://cloudflare-dns.com/dns-query",
                params={"name": f"_minecraft._tcp.{host}", "type": "SRV"},
                headers={"Accept": "application/dns-json"},
            )
            records = response.json().get("Answer") or []
        best = min(
            (record["data"].split() for record in records if record.get("type") == 33),
            key=lambda parts: int(parts[0]),
            default=None,
        )
        if best is not None:
            return best[3].rstrip("."), int(best[2])
    except (httpx.HTTPError, ValueError, KeyError, IndexError, AttributeError) as error:
        logger.info("minecraft_srv_lookup_failed", extra={"host": host, "error": str(error)})
    return host, DEFAULT_PORT


def _varint(value: int) -> bytes:
    value &= 0xFFFFFFFF
    out = bytearray()
    while True:
        part = value & 0x7F
        value >>= 7
        out.append(part | (0x80 if value else 0))
        if not value:
            return bytes(out)


async def _read_varint(reader: asyncio.StreamReader) -> int:
    value = 0
    for position in range(5):
        byte = (await reader.readexactly(1))[0]
        value |= (byte & 0x7F) << (7 * position)
        if not byte & 0x80:
            return value
    raise PingError("The reply isn't a Minecraft status")


def _packet(*parts: bytes) -> bytes:
    body = b"".join(parts)
    return _varint(len(body)) + body


async def _ask(host: str, port: int, name: str) -> ServerStatus:
    reader, writer = await asyncio.open_connection(host, port)
    try:
        encoded = name.encode()
        writer.write(
            # Handshake: any protocol version (-1), the address, next state 1 (status).
            _packet(
                b"\x00", _varint(-1), _varint(len(encoded)), encoded, port.to_bytes(2), _varint(1)
            )
            + _packet(b"\x00")
        )
        await writer.drain()
        await _read_varint(reader)  # packet length
        if await _read_varint(reader) != 0:
            raise PingError("The reply isn't a Minecraft status")
        length = await _read_varint(reader)
        if length > MAX_REPLY:
            raise PingError("The reply is too large")
        status = json.loads(await reader.readexactly(length))
        players = status.get("players") or {}
        return ServerStatus(
            players=max(0, int(players.get("online") or 0)),
            max_players=max(0, int(players.get("max") or 0)),
            version=str((status.get("version") or {}).get("name") or "")[:32] or None,
        )
    finally:
        writer.close()


async def ping(address: str) -> ServerStatus:
    """The server's status; :class:`PingError` when it can't be reached."""
    try:
        host, port = await resolve(address)
        async with asyncio.timeout(TIMEOUT_SECONDS):
            return await _ask(host, port, split_address(address)[0])
    except (OSError, TimeoutError, EOFError, ValueError, AttributeError, TypeError) as error:
        raise PingError(str(error) or type(error).__name__) from error
