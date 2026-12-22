"""Nobody gets to pick the address their requests are rate-limited by."""

from __future__ import annotations

import pytest
from pydantic import ValidationError

from app.core.client_ip import ClientIPMiddleware, TrustedProxies, rate_limit_key, resolve_client_ip
from app.core.config import Settings

CLOUDFLARE_PEER = "173.245.48.10"
WORKERS = "2a06:98c0:3600::103"
SECRET = "s" * 40


def resolve(peer: str, spec: str = "cloudflare,private", secret: str | None = None, **headers: str):
    raw = [(name.replace("_", "-").encode(), value.encode()) for name, value in headers.items()]
    return resolve_client_ip(peer, raw, trusted=TrustedProxies(spec), shared_secret=secret)


def test_headers_from_untrusted_peers_are_ignored() -> None:
    spoofed = {
        "x_forwarded_for": "1.2.3.4",
        "cf_connecting_ip": "1.2.3.4",
        "x_hungernet_client_ip": "1.2.3.4",
        "x_hungernet_proxy_secret": SECRET,
    }
    assert resolve("198.51.100.7", secret=SECRET, **spoofed) == "198.51.100.7"


def test_cloudflare_reports_the_visitor() -> None:
    headers = {"cf_connecting_ip": "203.0.113.5", "x_forwarded_for": "6.6.6.6, 203.0.113.5"}
    assert resolve(CLOUDFLARE_PEER, **headers) == "203.0.113.5"
    # The header means nothing when it didn't come from Cloudflare.
    assert resolve("10.0.0.2", cf_connecting_ip="203.0.113.5") == "10.0.0.2"


def test_forwarded_for_is_read_from_the_right() -> None:
    # The visitor wrote the first entry; our own proxies appended the rest.
    chain = f"6.6.6.6, 203.0.113.5, {CLOUDFLARE_PEER}"
    assert resolve("10.0.0.2", x_forwarded_for=chain) == "203.0.113.5"
    assert resolve("10.0.0.2", x_forwarded_for="6.6.6.6, garbage") == "10.0.0.2"
    assert resolve("10.0.0.2", x_forwarded_for="203.0.113.5:4711") == "203.0.113.5"


def test_the_sites_workers_prove_themselves_with_the_shared_secret() -> None:
    worker = {"cf_connecting_ip": WORKERS, "x_hungernet_client_ip": "203.0.113.5"}
    assert (
        resolve(CLOUDFLARE_PEER, secret=SECRET, x_hungernet_proxy_secret=SECRET, **worker)
        == "203.0.113.5"
    )
    # Anyone can run a Worker: without the secret its claims don't count.
    claims = {**worker, "x_forwarded_for": "203.0.113.5"}
    assert (
        resolve(CLOUDFLARE_PEER, secret=SECRET, x_hungernet_proxy_secret="wrong", **claims)
        == WORKERS
    )


def test_ipv6_visitors_are_counted_by_network() -> None:
    assert rate_limit_key("2001:db8:1:2:aaaa::1") == rate_limit_key("2001:db8:1:2:bbbb::9")
    assert rate_limit_key("2001:db8:1:2::1") != rate_limit_key("2001:db8:1:3::1")
    assert rate_limit_key("::ffff:203.0.113.5") == "203.0.113.5"


def test_trusting_everyone_is_refused(monkeypatch: pytest.MonkeyPatch) -> None:
    with pytest.raises(ValueError):
        TrustedProxies("*")
    monkeypatch.setenv("TRUSTED_PROXIES", "*")
    with pytest.raises(ValidationError):
        Settings()


@pytest.mark.asyncio
async def test_middleware_sets_the_client_and_scheme() -> None:
    seen: dict = {}

    async def inner(scope, _receive, _send) -> None:
        seen.update(scope)

    middleware = ClientIPMiddleware(inner, trusted="cloudflare")
    scope = {
        "type": "http",
        "scheme": "http",
        "client": (CLOUDFLARE_PEER, 443),
        "headers": [(b"cf-connecting-ip", b"203.0.113.5"), (b"x-forwarded-proto", b"https")],
    }
    await middleware(scope, None, None)
    assert seen["client"][0] == "203.0.113.5"
    assert seen["state"]["client_ip"] == "203.0.113.5"
    assert seen["scheme"] == "https"
