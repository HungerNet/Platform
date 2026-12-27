"""Requests to HungerBridge, signed as one of the issuers.

The protocol is HungerBridge's (ENDPOINTS.md there): every request is signed with the token's
secret, which never leaves this process. Only what HungerAPI needs is here: tokens, whom to hide,
and reading. So no mistake elsewhere can run a command on the server.
"""

from __future__ import annotations

import asyncio
import hashlib
import hmac
import ipaddress
import json
import re
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any
from urllib.parse import parse_qs, urlsplit
from uuid import uuid4

import httpx

PROTOCOL = "2"
TIMEOUT = httpx.Timeout(10, connect=5)
# An issuer shares its rate limit with everyone it made a token for, so a 429 is nothing unusual.
RETRIES = 3
# How often a request that can be repeated safely is sent again after a lost answer.
RESENDS = 2
LONGEST_WAIT = 3.0
RESEND_WAIT = 0.5
SECRET = re.compile(r"[0-9a-f]{64}")

_transport: Callable[[], httpx.AsyncBaseTransport] | None = None


def set_transport(factory: Callable[[], httpx.AsyncBaseTransport] | None) -> None:
    """Tests answer for the server."""
    global _transport
    _transport = factory


class BridgeError(Exception):
    """``reason`` is HungerBridge's own, or ``unreachable``, ``protocol``.

    ``sent`` is whether the server may have done what it was asked: true for a lost answer.
    """

    def __init__(
        self, message: str, *, reason: str, status: int | None = None, retry_after: float = 1
    ) -> None:
        super().__init__(message)
        self.reason = reason
        self.status = status
        self.retry_after = retry_after

    @property
    def sent(self) -> bool:
        return self.reason in {"unreachable", "protocol"} or (self.status or 0) >= 500

    @property
    def refused_us(self) -> bool:
        """The issuer itself isn't accepted, so neither is anything it made."""
        return self.status == 401 and self.reason != "timestamp_out_of_range"


@dataclass(frozen=True)
class Credentials:
    token_id: str
    secret: str = field(repr=False)


@dataclass(frozen=True)
class NewToken:
    token_id: str
    secret: str = field(repr=False)
    expires_at: datetime | None


@dataclass(frozen=True)
class Speed:
    burst: int
    rps: int


@dataclass(frozen=True)
class IssuerInfo:
    policy: str | None
    permissions: list[str]
    burst: int | None
    rps: int | None
    allowed_ips: list[str] | None
    expires_at: datetime | None
    # How many tokens it can have in use; null before HungerBridge 5-beta.2.
    token_max: int | None = None
    # The highest limit it can give each token for itself; null if they share its own.
    token_speed: Speed | None = None


@dataclass(frozen=True)
class Usage:
    last_used_at: datetime | None
    requests: int
    # Of requests over the token's rate limit.
    limited: int


@dataclass(frozen=True)
class ListedToken:
    token_id: str
    name: str | None
    status: str
    created_at: datetime | None
    speed: Speed | None = None
    usage: Usage | None = None


def _local(host: str) -> bool:
    if host == "localhost" or ("." not in host and ":" not in host):
        return True  # a container's name
    try:
        address = ipaddress.ip_address(host)
    except ValueError:
        return False
    return address.is_loopback or address.is_private


def check_url(url: str) -> str:
    """The address without a slash at the end. A new token's secret comes back over it, so it's
    HTTPS, except inside one's own network."""
    url = url.strip().rstrip("/")
    try:
        parts = urlsplit(url)
        host, _ = parts.hostname or "", parts.port
    except ValueError as error:
        raise ValueError("Enter an address like https://api.example.com") from error
    if parts.scheme not in {"http", "https"} or not host or parts.username or parts.password:
        raise ValueError("Enter an address like https://api.example.com")
    if parts.path or parts.query or parts.fragment:
        raise ValueError("Enter the address without a path")
    if parts.scheme == "http" and not _local(host):
        raise ValueError("Use https://, or the server's address in your own network")
    return url


def canonical_body(payload: dict[str, Any] | None) -> str:
    """What is signed and sent: HungerBridge's canonical form, for the names and numbers we send."""
    if payload is None:
        return ""
    return json.dumps(payload, sort_keys=True, separators=(",", ":"))


def sign(secret: str, method: str, path: str, timestamp: str, nonce: str, body: str) -> str:
    message = f"{method}\n{path}\n{timestamp}\n{nonce}\n{body}"
    return hmac.new(bytes.fromhex(secret), message.encode(), hashlib.sha256).hexdigest()


def _moment(value: Any) -> datetime | None:
    """HungerBridge's unix seconds; 0 is never. A token may last longer than Python can count."""
    if not isinstance(value, int) or value <= 0:
        return None
    try:
        return datetime.fromtimestamp(value, UTC)
    except (OverflowError, ValueError, OSError):
        return None


def _client(base: str) -> httpx.AsyncClient:
    return httpx.AsyncClient(
        base_url=base,
        timeout=TIMEOUT,
        follow_redirects=False,
        headers={"User-Agent": "hungerapi"},
        transport=_transport() if _transport else None,
    )


async def _send(client: httpx.AsyncClient, request: httpx.Request) -> dict[str, Any]:
    try:
        response = await client.send(request)
    except httpx.HTTPError as error:
        raise BridgeError("The server didn't answer", reason="unreachable") from error
    if response.headers.get("X-HungerBridge-Protocol") != PROTOCOL:
        # The proxy in front of it, or something else entirely.
        down = response.status_code in {502, 503, 504}
        raise BridgeError(
            "The server didn't answer"
            if down
            else f"This address doesn't answer like HungerBridge (HTTP {response.status_code})",
            reason="unreachable" if down else "protocol",
            status=response.status_code,
        )
    try:
        body = response.json()
    except ValueError:
        body = None
    if response.status_code == 200 and isinstance(body, dict) and body.get("ok") is True:
        return body
    known = body if isinstance(body, dict) else {}
    wait = response.headers.get("Retry-After", "")
    raise BridgeError(
        str(known.get("message") or f"HTTP {response.status_code}")[:300],
        reason=str(known.get("reason") or known.get("error") or "unknown"),
        status=response.status_code,
        retry_after=float(wait)
        if (wait := response.headers.get("Retry-After", "")).isdigit()
        else 1,
    )


async def _call(
    base: str,
    credentials: Credentials,
    method: str,
    path: str,
    payload: dict[str, Any] | None = None,
) -> dict[str, Any]:
    body = canonical_body(payload)
    async with _client(base) as client:
        for attempt in range(RETRIES + 1):
            timestamp, nonce = str(int(time.time())), uuid4().hex
            headers = {
                "X-Auth-Id": credentials.token_id,
                "X-Auth-Timestamp": timestamp,
                "X-Auth-Nonce": nonce,
                "X-Auth-Signature": sign(credentials.secret, method, path, timestamp, nonce, body),
            }
            if payload is not None:
                headers["Content-Type"] = "application/json"
            request = client.build_request(method, path, headers=headers, content=body or None)
            try:
                return await _send(client, request)
            except BridgeError as error:
                if error.status != 429 or attempt == RETRIES or error.retry_after > LONGEST_WAIT:
                    raise
                await asyncio.sleep(error.retry_after)
    raise AssertionError("unreachable")


def _count(value: Any) -> int:
    return value if isinstance(value, int) and value > 0 else 0


def _speed(value: Any) -> Speed | None:
    if not isinstance(value, dict) or not (_count(value.get("burst")) and _count(value.get("rps"))):
        return None
    return Speed(value["burst"], value["rps"])


def _usage(value: Any) -> Usage | None:
    if not isinstance(value, dict):
        return None
    return Usage(
        last_used_at=_moment(value.get("last_used")),
        requests=_count(value.get("requests")),
        limited=_count(value.get("limited")),
    )


async def _resend(work: Callable[[], Awaitable[dict[str, Any]]]) -> dict[str, Any]:
    """Again after a lost answer. Only for what comes to the same if it's done twice."""
    for _ in range(RESENDS):
        try:
            return await work()
        except BridgeError as error:
            if not error.sent:
                raise
        await asyncio.sleep(RESEND_WAIT)
    return await work()


def _new_token(body: dict[str, Any]) -> NewToken:
    token_id, secret = body.get("token_id"), body.get("token_secret")
    if not isinstance(token_id, str) or not SECRET.fullmatch(str(secret)):
        raise BridgeError("The server's answer had no token in it", reason="protocol")
    return NewToken(token_id=token_id, secret=str(secret), expires_at=_moment(body.get("expiry")))


async def check(base: str, credentials: Credentials) -> IssuerInfo:
    body = await _call(base, credentials, "GET", "/auth/check")
    limit = body.get("rate_limit") or {}
    ips = body.get("allowed_ips")
    created = body.get("created_tokens") or {}
    return IssuerInfo(
        policy=body.get("policy_id"),
        permissions=[str(node) for node in body.get("permissions") or []],
        burst=limit.get("burst"),
        rps=limit.get("rps"),
        allowed_ips=[str(ip) for ip in ips] if isinstance(ips, list) else None,
        expires_at=_moment(body.get("expiry")),
        token_max=_count(created.get("max")) or None,
        token_speed=_speed(created.get("rate_limit")),
    )


async def create(
    base: str,
    issuer: Credentials,
    *,
    scopes: list[str],
    seconds: int,
    name: str,
    speed: Speed | None = None,
    request_id: str | None = None,
) -> NewToken:
    """With a ``request_id`` (HungerBridge 5-beta.2 or later) a lost answer is asked for again."""
    payload: dict[str, Any] = {"permissions": scopes, "expiry_seconds": seconds, "name": name}
    if speed is not None:
        payload["rate_limit"] = {"burst": speed.burst, "rps": speed.rps}
    if request_id is None:
        return _new_token(await _call(base, issuer, "POST", "/auth/tokens", payload))
    payload["request_id"] = request_id
    return _new_token(await _resend(lambda: _call(base, issuer, "POST", "/auth/tokens", payload)))


async def set_speed(base: str, issuer: Credentials, token_id: str, speed: Speed) -> None:
    payload = {"token_id": token_id, "rate_limit": {"burst": speed.burst, "rps": speed.rps}}
    await _call(base, issuer, "POST", "/auth/tokens/update", payload)


async def list_tokens(base: str, issuer: Credentials) -> list[ListedToken]:
    body = await _call(base, issuer, "GET", "/auth/tokens")
    return [
        ListedToken(
            token_id=str(row.get("token_id")),
            name=row.get("name"),
            status=str(row.get("status")),
            created_at=_moment(row.get("created_at")),
            speed=_speed(row.get("rate_limit")),
            usage=_usage(row.get("usage")),
        )
        for row in body.get("tokens") or []
    ]


async def rotate(
    base: str, issuer: Credentials, token_id: str, *, overlap: int | None = None
) -> NewToken:
    """A new secret. With an ``overlap`` the old one works for that many seconds more."""
    payload: dict[str, Any] = {"token_id": token_id}
    if overlap is not None:
        payload["overlap_seconds"] = overlap
    if overlap is None or token_id != issuer.token_id:
        return _new_token(await _call(base, issuer, "POST", "/auth/tokens/rotate", payload))
    # Its own: a lost answer isn't the end, because the secret we have works for that long.
    return _new_token(
        await _resend(lambda: _call(base, issuer, "POST", "/auth/tokens/rotate", payload))
    )


async def hidden_players(base: str, issuer: Credentials) -> set[str]:
    """The UUIDs of the players whom tokens don't see."""
    body = await _call(base, issuer, "GET", "/players/hidden")
    return {str(row.get("uuid")).lower() for row in body.get("players") or []}


async def set_player_hidden(
    base: str, issuer: Credentials, *, uuid: str, name: str, hidden: bool
) -> None:
    payload = {"player": name, "uuid": uuid, "hidden": hidden}
    await _call(base, issuer, "POST", "/players/hidden", payload)


async def read(base: str, token: Credentials, path: str) -> dict[str, Any]:
    return await _call(base, token, "GET", path)


async def remove(base: str, issuer: Credentials, token_id: str) -> None:
    """End a token and forget it. Fine if it's gone already."""
    try:
        await _call(base, issuer, "POST", "/auth/tokens/remove", {"token_id": token_id})
    except BridgeError as error:
        if error.reason != "token_not_found":
            raise


async def revoke_self(base: str, issuer: Credentials) -> None:
    """End the issuer, and with it every token it made."""
    await _call(base, issuer, "POST", "/auth/tokens/revoke", {"token_id": issuer.token_id})


async def redeem(base: str, link: str) -> Credentials:
    """The token behind the link that ``/hb token create`` prints. Works once, for 5 minutes.

    Only the end of the link is used: it has the address the server knows itself by.
    """
    parts = urlsplit(link.strip())
    match = re.fullmatch(r"(?:/.*)?/pickup/([0-9A-Za-z-]{1,64})", parts.path)
    passkey = parse_qs(parts.query).get("passkey", [""])[0]
    if match is None or not re.fullmatch(r"[0-9A-Za-z]{1,256}", passkey):
        raise BridgeError("That isn't a pickup link", reason="bad_link", status=422)
    async with _client(base) as client:
        request = client.build_request(
            "GET", f"/pickup/{match.group(1)}", headers={"X-Pickup-Passkey": passkey}
        )
        body = await _send(client, request)
    made = _new_token(body)
    return Credentials(made.token_id, made.secret)
