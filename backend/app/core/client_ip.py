"""The visitor's real address, behind Cloudflare and reverse proxies.

Rate limits are only as good as the address they count. Uvicorn's ``--forwarded-allow-ips "*"``
believed the left-most ``X-Forwarded-For`` entry from anyone, so any client could send a fresh
address with every request and never be limited. This middleware replaces that: the server runs
with ``--no-proxy-headers`` and the address is resolved here, trusting forwarding headers only
from the proxies in ``TRUSTED_PROXIES``.

From a trusted peer, in order:

1. ``X-HungerNet-Client-IP``, set by the frontend Workers, but only when the request also carries
   ``X-HungerNet-Proxy-Secret`` equal to ``PROXY_SHARED_SECRET``. Workers on the product domains
   (hungersmp.com, ...) call the API from another Cloudflare zone, where Cloudflare reports the
   Workers egress address instead of the visitor's.
2. ``CF-Connecting-IP``, which Cloudflare sets itself, unless it is the Workers egress address
   (a cross-zone Worker request). With a shared secret configured, an unauthenticated Workers
   request is then counted as that egress address; without one, step 3 decides.
3. ``X-Forwarded-For``, read right to left, skipping trusted proxies: the first address that
   isn't one of ours is the visitor. Proxies append, so a forged entry can only sit to the left.

The resolved address replaces ``scope["client"]``, so ``request.client.host`` is correct
everywhere, and is also kept in ``scope["state"]["client_ip"]``.
"""

from __future__ import annotations

import hmac
import ipaddress
from collections.abc import Iterable
from functools import lru_cache
from typing import Any

IPAddress = ipaddress.IPv4Address | ipaddress.IPv6Address
IPNetwork = ipaddress.IPv4Network | ipaddress.IPv6Network

# https://www.cloudflare.com/ips/ (stable for years; refresh if Cloudflare announces changes).
CLOUDFLARE_RANGES = (
    "173.245.48.0/20",
    "103.21.244.0/22",
    "103.22.200.0/22",
    "103.31.4.0/22",
    "141.101.64.0/18",
    "108.162.192.0/18",
    "190.93.240.0/20",
    "188.114.96.0/20",
    "197.234.240.0/22",
    "198.41.128.0/17",
    "162.158.0.0/15",
    "104.16.0.0/13",
    "104.24.0.0/14",
    "172.64.0.0/13",
    "131.0.72.0/22",
    "2400:cb00::/32",
    "2606:4700::/32",
    "2803:f800::/32",
    "2405:b500::/32",
    "2405:8100::/32",
    "2a06:98c0::/29",
    "2c0f:f248::/32",
)
PRIVATE_RANGES = (
    "10.0.0.0/8",
    "172.16.0.0/12",
    "192.168.0.0/16",
    "100.64.0.0/10",
    "fc00::/7",
    "fe80::/10",
)
LOOPBACK_RANGES = ("127.0.0.0/8", "::1/128")
# Cross-zone Worker subrequests reach origins from this address, with CF-Connecting-IP set to it.
WORKERS_EGRESS = ipaddress.ip_address("2a06:98c0:3600::103")

CLIENT_IP_HEADER = b"x-hungernet-client-ip"
PROXY_SECRET_HEADER = b"x-hungernet-proxy-secret"

_KEYWORDS = {
    "cloudflare": CLOUDFLARE_RANGES,
    "private": PRIVATE_RANGES,
    "loopback": LOOPBACK_RANGES,
    "none": (),
}


def parse_ip(value: str | None) -> IPAddress | None:
    """An address from a header value: tolerates ports, brackets and IPv4-mapped IPv6."""
    if not value:
        return None
    candidate = value.strip().strip('"')
    if candidate.startswith("["):  # [2001:db8::1]:443
        candidate = candidate[1:].split("]", 1)[0]
    elif candidate.count(":") == 1:  # 203.0.113.7:51234
        candidate = candidate.split(":", 1)[0]
    try:
        address = ipaddress.ip_address(candidate)
    except ValueError:
        return None
    if isinstance(address, ipaddress.IPv6Address) and address.ipv4_mapped:
        return address.ipv4_mapped
    return address


class TrustedProxies:
    """The networks allowed to report a client address on someone else's behalf."""

    def __init__(self, spec: str | Iterable[str]):
        parts = spec.split(",") if isinstance(spec, str) else list(spec)
        networks: list[IPNetwork] = []
        for raw in parts:
            item = raw.strip().lower()
            if not item:
                continue
            if item == "*":
                raise ValueError("Refusing to trust every address as a proxy")
            ranges = _KEYWORDS.get(item, (item,))
            for cidr in ranges:
                networks.append(ipaddress.ip_network(cidr, strict=False))
        self.networks = tuple(networks)
        self.cloudflare = tuple(ipaddress.ip_network(cidr) for cidr in CLOUDFLARE_RANGES)

    def __contains__(self, address: IPAddress | None) -> bool:
        return address is not None and any(address in network for network in self.networks)

    def is_cloudflare(self, address: IPAddress | None) -> bool:
        return address is not None and any(address in network for network in self.cloudflare)


@lru_cache(maxsize=8)
def trusted_proxies(spec: str) -> TrustedProxies:
    return TrustedProxies(spec)


def _header(headers: list[tuple[bytes, bytes]], name: bytes) -> str | None:
    values = [value.decode("latin-1") for key, value in headers if key.lower() == name]
    return ",".join(values) if values else None


def resolve_client_ip(
    peer: str | None,
    headers: list[tuple[bytes, bytes]],
    *,
    trusted: TrustedProxies,
    shared_secret: str | None,
) -> str:
    peer_ip = parse_ip(peer)
    if peer_ip is None or peer_ip not in trusted:
        return str(peer_ip) if peer_ip is not None else (peer or "unknown")

    if shared_secret:
        supplied = _header(headers, PROXY_SECRET_HEADER)
        if supplied and hmac.compare_digest(supplied.encode(), shared_secret.encode()):
            reported = parse_ip(_header(headers, CLIENT_IP_HEADER))
            if reported is not None:
                return str(reported)

    cf_ip = parse_ip(_header(headers, b"cf-connecting-ip"))
    if cf_ip is not None and trusted.is_cloudflare(peer_ip):
        if cf_ip != WORKERS_EGRESS:
            return str(cf_ip)
        if shared_secret:
            # A Worker that couldn't prove it is ours: count it as the shared egress address.
            return str(cf_ip)

    forwarded = _header(headers, b"x-forwarded-for")
    if forwarded:
        hops = [parse_ip(item) for item in forwarded.split(",")]
        for hop in reversed(hops):
            if hop is None:
                break  # malformed entry: stop trusting what's further left
            if hop in trusted:
                continue
            return str(hop)
    return str(peer_ip)


def rate_limit_key(address: str) -> str:
    """IPv6 visitors control a whole /64, so they are counted per /64."""
    parsed = parse_ip(address)
    if isinstance(parsed, ipaddress.IPv6Address):
        return str(ipaddress.ip_network(f"{parsed}/64", strict=False))
    return str(parsed) if parsed is not None else address


class ClientIPMiddleware:
    """Pure ASGI middleware: resolves the client address before anything else runs."""

    def __init__(self, app: Any, *, trusted: str, shared_secret: str | None = None):
        self.app = app
        self.trusted = trusted_proxies(trusted)
        self.shared_secret = shared_secret

    async def __call__(self, scope: dict[str, Any], receive: Any, send: Any) -> None:
        if scope["type"] not in ("http", "websocket"):
            await self.app(scope, receive, send)
            return
        client = scope.get("client")
        peer = client[0] if client else None
        headers = scope.get("headers") or []
        address = resolve_client_ip(
            peer, headers, trusted=self.trusted, shared_secret=self.shared_secret
        )
        peer_ip = parse_ip(peer)
        if peer_ip is not None and peer_ip in self.trusted:
            proto = _header(headers, b"x-forwarded-proto")
            if proto:
                scheme = proto.split(",")[-1].strip().lower()
                if scheme in ("http", "https"):
                    scope["scheme"] = (
                        scheme
                        if scope["type"] == "http"
                        else ("wss" if scheme == "https" else "ws")
                    )
        scope["client"] = (address, client[1] if client else 0)
        scope.setdefault("state", {})["client_ip"] = address
        await self.app(scope, receive, send)


def client_ip(request: Any) -> str:
    """The resolved address of a Starlette request (``unknown`` outside a request)."""
    if request is None:
        return "unknown"
    state = getattr(request, "scope", {}).get("state") or {}
    address = state.get("client_ip")
    if address:
        return str(address)
    client = getattr(request, "client", None)
    return client.host if client else "unknown"
