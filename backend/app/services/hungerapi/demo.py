"""The "Try it" on hungersmp.com: a few questions to the server, for anyone.

Browsers can't ask HungerBridge themselves, and nobody has a token yet when they look around. So
this asks, with a token of its own that can only do this and lasts an hour. It isn't the issuer
that asks, because that one sees more, such as players who hid themselves. However many people
press the button, the server gets one request per question every few seconds.
"""

from __future__ import annotations

import asyncio
import logging
import time
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.services.hungerapi import access, bridge

logger = logging.getLogger("hungernet.api")

KEPT = 10.0
TOKEN_SECONDS = 3600
# Replaced a little before it ends.
RENEW_AFTER = TOKEN_SECONDS - 300


@dataclass(frozen=True)
class Answer:
    path: str
    body: dict[str, Any]
    asked_at: datetime


@dataclass(frozen=True)
class _Pass:
    """The token, and what it was made for."""

    key: tuple[str, ...]
    token: bridge.Credentials
    until: float


_pass: _Pass | None = None
_answers: dict[tuple[str, str], tuple[float, Answer | bridge.BridgeError]] = {}
_lock = asyncio.Lock()


def reset() -> None:
    """Forget everything (tests)."""
    global _pass, _lock
    _pass, _lock = None, asyncio.Lock()
    _answers.clear()


async def ask(db: AsyncSession, node: str, nodes: list[str]) -> Answer:
    """The server's answer about ``node``, a few seconds old at most. Raises ``BridgeError``."""
    base = access.bridge_url(await access.get_settings(db))
    makers = [
        access.credentials(issuer)
        for issuer in await access.issuers(db)
        if access.works(issuer) and all(access.can_give(issuer, item) for item in nodes)
    ]
    # Whoever waits below shouldn't keep a connection to the database.
    await db.close()
    async with _lock:
        kept = _answers.get((base, node))
        if kept is None or time.monotonic() - kept[0] > KEPT:
            found: Answer | bridge.BridgeError
            try:
                body = await _read(base, makers, nodes, access.DEMO_PATHS[node])
                found = Answer(access.DEMO_PATHS[node], body, access.now())
            except bridge.BridgeError as error:
                logger.warning("hungerapi_demo_failed", extra={"reason": error.reason})
                found = error
            kept = _answers[base, node] = (time.monotonic(), found)
    if isinstance(kept[1], bridge.BridgeError):
        raise kept[1]
    return kept[1]


async def _read(
    base: str, makers: list[bridge.Credentials], nodes: list[str], path: str
) -> dict[str, Any]:
    global _pass
    key = (base, *nodes)
    if _pass is not None and _pass.key == key and _pass.until > time.monotonic():
        try:
            return await bridge.read(base, _pass.token, path)
        except bridge.BridgeError as error:
            # Ended with its issuer, or on the console.
            if error.status not in {401, 403}:
                raise
    _pass = None
    token = await _new_pass(base, makers, nodes)
    _pass = _Pass(key, token, time.monotonic() + RENEW_AFTER)
    return await bridge.read(base, token, path)


async def _new_pass(
    base: str, makers: list[bridge.Credentials], nodes: list[str]
) -> bridge.Credentials:
    problem = bridge.BridgeError("No issuer can make a token for this", reason="no_issuer")
    for maker in makers:
        try:
            made = await bridge.create(
                base, maker, scopes=nodes, seconds=TOKEN_SECONDS, name="hungersmp.com"
            )
            return bridge.Credentials(made.token_id, made.secret)
        except bridge.BridgeError as error:
            if error.sent:
                raise
            problem = error
    raise problem
