"""HungerAPI: asking for a token, deciding, collecting it, and its end on the server."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

import httpx
import pytest
import pytest_asyncio
from sqlalchemy import select, text, update

from app.db.models import (
    AuditEvent,
    HungerApiIssuer,
    HungerApiRequest,
    HungerApiToken,
    MinecraftPlayer,
    Notification,
    User,
)
from app.services.hungerapi import bridge, demo, tokens
from app.services.hungerapi.scopes import SCOPES, holds, strictest, without_parts, writes
from app.tests.helpers import make_user, set_up_email, sign_in, templates
from app.tests.hungerbridge import ISSUER_NODES, FakeBridge

API = "/api/v1"
MINE = f"{API}/users/me/hungerapi"
ADMIN = f"{API}/admin/hungerapi"
BOTH = ("admin.access", "admin.hungerapi.review", "admin.hungerapi.manage")


@pytest.fixture
def server():
    fake = FakeBridge()
    fake.install()
    yield fake
    bridge.set_transport(None)
    demo.reset()


@pytest_asyncio.fixture
async def boss(client, db) -> User:
    boss = await make_user(db, "boss", *BOTH)
    await sign_in(client, db, boss, sudo=True, app="admin")
    return boss


async def _tier(client, name: str = "Standard", level: str = "auto", **speed) -> str:
    made = await client.post(f"{ADMIN}/tiers", json={"name": name, "level": level, **speed})
    assert made.status_code == 201, made.text
    return next(tier["id"] for tier in made.json()["tiers"] if tier["name"] == name)


async def _connect(
    client, server: FakeBridge, tier_id: str | None, token_id: str = "hungerapi", **limits
):
    token = server.issuer(token_id, **limits)
    body = {"tier_id": tier_id, "token_id": token.token_id, "token_secret": token.secret}
    return await client.post(f"{ADMIN}/issuers", json=body)


async def _save(client, **changes):
    current = (await client.get(f"{ADMIN}/settings")).json()
    current["scopes"] = {}
    return await client.put(f"{ADMIN}/settings", json=current | changes)


@pytest_asyncio.fixture
async def tier(client, server, boss) -> str:
    """HungerAPI is open, with one tier that needs no review."""
    tier_id = await _tier(client)
    assert (await _connect(client, server, tier_id)).status_code == 201
    assert (await _save(client, enabled=True)).status_code == 200
    return tier_id


def _wish(tier: str, **changes) -> dict:
    wish = {"name": "Status  page", "scopes": ["players.list", "server.ping"], "days": 30}
    return {**wish, "tier_id": tier, **changes}


async def _member(client, db, name: str = "alex", **values) -> User:
    user = await make_user(db, name, **values)
    await sign_in(client, db, user)
    return user


# Rules ---------------------------------------------------------------------------------------


def test_nothing_that_changes_the_server_is_on_offer() -> None:
    assert writes(SCOPES) == []
    assert not {"players.whitelist", "server.run", "tokens.create"} & SCOPES.keys()
    assert not any("*" in node for node in SCOPES)
    assert not any(scope.level == "auto" and scope.warning for scope in SCOPES.values())


def test_wildcards_mean_what_they_do_on_the_server() -> None:
    assert holds(["*"], "server.run") and holds(["server.*"], "server.stream")
    assert not holds(["server.*"], "server.run") and not holds(["tokens.*"], "tokens.create")
    assert "server.run" in writes(["*"]) and writes(["server.*"]) == ["server.log"]
    assert holds(["players.info"], "players.info.basic") and holds(["*"], "players.hidden")
    assert holds(["players.whitelist"], "players.whitelist.read")
    assert not holds(["players.*"], "players.whitelist.read")
    assert not holds(["players.info.basic"], "players.info")
    both = ["server.status.basic", "server.status", "players.info.basic"]
    assert without_parts(both) == ["server.status", "players.info.basic"]


def test_a_request_is_as_strict_as_its_strictest_part() -> None:
    assert strictest(["auto", "review", "auto"]) == "review"
    assert strictest(["reason", "auto"]) == "reason"
    assert strictest(["reason", "off"]) == "off"


def test_requests_are_signed_like_hungerbridge_wants() -> None:
    """From HungerBridge's protocol-vectors.json."""
    secret = "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff"
    signature = bridge.sign(secret, "GET", "/ping", "1700000000", "nonce-1", "")
    assert signature == "6f50333057e6a113133fe7ab6cbf87ca5bc9e7b42ad2ee6ea97f509d2621f99a"
    body = bridge.canonical_body({"permissions": ["world.tps"], "name": "a b", "expiry_seconds": 0})
    assert body == '{"expiry_seconds":0,"name":"a b","permissions":["world.tps"]}'


def test_secrets_only_travel_encrypted() -> None:
    for url in ("https://api.hungersmp.com/", "http://127.0.0.1:1913", "http://minecraft:1913"):
        assert bridge.check_url(url) == url.rstrip("/")
    for url in ("http://api.hungersmp.com", "ftp://x", "https://a:b@x.y", "https://x.y/path", "x"):
        with pytest.raises(ValueError):
            bridge.check_url(url)


# Asking --------------------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_closed_until_it_is_set_up(client, db, server, boss) -> None:
    assert (await client.get(f"{API}/hungerapi")).json()["open"] is False
    assert (await _save(client, enabled=True)).status_code == 200
    overview = (await client.get(ADMIN)).json()
    assert overview["open"] is False and "no tier" in overview["problem"]
    tier_id = await _tier(client)
    assert "No issuer" in (await client.get(ADMIN)).json()["problem"]

    user = await _member(client, db)
    mine = (await client.get(MINE)).json()
    assert [item["code"] for item in mine["obstacles"]] == ["closed"]
    assert (await client.post(f"{MINE}/requests", json=_wish(tier_id))).status_code == 409
    assert user.id and server.made() == []


@pytest.mark.asyncio
async def test_a_token_without_review(client, db, server, tier) -> None:
    await _member(client, db)
    offer = (await client.get(f"{API}/hungerapi")).json()
    assert offer["open"] and offer["api_url"] == "https://api.hungersmp.com"
    assert offer["tiers"][0]["burst"] == 10 and offer["tiers"][0]["rps"] == 5
    assert "server.stream" not in [scope["node"] for scope in offer["scopes"]]

    asked = await client.post(f"{MINE}/requests", json=_wish(tier))
    assert asked.status_code == 201, asked.text
    request = asked.json()
    assert request["status"] == "approved" and request["automatic"]
    assert request["name"] == "Status page"
    assert request["scopes"] == ["server.ping", "players.list"]
    assert server.made() == []  # nothing until it's collected

    collected = await client.post(f"{MINE}/requests/{request['id']}/token")
    assert collected.status_code == 200, collected.text
    [made] = server.made()
    body = collected.json()
    assert body["token_secret"] == made.secret and body["token"]["token_id"] == made.token_id
    assert made.permissions == ["server.ping", "players.list"]
    assert made.name and made.name.startswith("alex.")
    lasts = datetime.fromtimestamp(made.expiry, UTC) - datetime.now(UTC)
    assert timedelta(days=29, hours=23) < lasts <= timedelta(days=30)

    # Shown once, and kept nowhere.
    assert (await client.post(f"{MINE}/requests/{request['id']}/token")).status_code == 409
    assert made.secret not in (await client.get(MINE)).text
    row = await db.scalar(select(HungerApiToken))
    assert made.secret not in str(vars(row))
    events = await db.scalars(select(AuditEvent.details))
    assert not any(made.secret in (details or "") for details in events)


@pytest.mark.asyncio
async def test_only_what_is_offered(client, db, server, tier) -> None:
    await _member(client, db)
    for wrong, status in (
        ({"scopes": ["server.run"]}, 422),
        ({"scopes": ["*"]}, 422),
        ({"scopes": []}, 422),
        ({"scopes": ["server.stream"]}, 409),
        ({"days": 31}, 409),
        ({"tier_id": "nope"}, 409),
        ({"name": " "}, 422),
    ):
        answer = await client.post(f"{MINE}/requests", json=_wish(tier, **wrong))
        assert answer.status_code == status, (wrong, answer.text)
    # Never expiring needs a reason, and a real one.
    for reason in (None, "because"):
        answer = await client.post(f"{MINE}/requests", json=_wish(tier, days=0, reason=reason))
        assert answer.json()["code"] == "reason_required"
    reason = "A screen in our living room shows it."
    answer = await client.post(f"{MINE}/requests", json=_wish(tier, days=0, reason=reason))
    assert answer.json()["status"] == "pending"


@pytest.mark.asyncio
async def test_who_may_ask(client, db, server, tier) -> None:
    await _save(client, require_linked_player=True, min_account_days=30, max_tokens=1)
    alex = await _member(client, db, email_verified_at=None)
    codes = [item["code"] for item in (await client.get(MINE)).json()["obstacles"]]
    assert codes == ["email", "player", "account_age"]
    alex.email_verified_at = datetime.now(UTC)
    alex.created_at = datetime.now(UTC) - timedelta(days=31)
    uuid = "5c3b9c1e-6c2f-4c3a-9d5e-1f2a3b4c5d6e"
    db.add(MinecraftPlayer(uuid=uuid, name="Alex", name_lower="alex", user_id=alex.id))
    await db.commit()
    assert (await client.get(MINE)).json()["obstacles"] == []
    assert (await client.post(f"{MINE}/requests", json=_wish(tier))).status_code == 201
    refused = await client.post(f"{MINE}/requests", json=_wish(tier))
    assert refused.status_code == 409 and refused.json()["code"] == "tokens"


@pytest.mark.asyncio
async def test_someone_elses_things_are_not_there(client, db, server, tier) -> None:
    await _member(client, db)
    request = (await client.post(f"{MINE}/requests", json=_wish(tier))).json()
    token = (await client.post(f"{MINE}/requests/{request['id']}/token")).json()["token"]
    await _member(client, db, "sam")
    assert (await client.delete(f"{MINE}/requests/{request['id']}")).status_code == 404
    assert (await client.post(f"{MINE}/requests/{request['id']}/token")).status_code == 404
    assert (await client.post(f"{MINE}/tokens/{token['id']}/secret")).status_code == 404
    assert (await client.delete(f"{MINE}/tokens/{token['id']}")).status_code == 404
    assert (await client.get(MINE)).json()["tokens"] == []
    assert (await client.get(ADMIN)).status_code == 403


# Deciding ------------------------------------------------------------------------------------


async def _pending(client, db, tier: str, **changes) -> dict:
    wish = _wish(tier, scopes=["players.list", "events.read"], reason="For our Discord", **changes)
    asked = await client.post(f"{MINE}/requests", json=wish)
    assert asked.json()["status"] == "pending", asked.text
    return asked.json()


@pytest.mark.asyncio
async def test_approving_less_than_was_asked(client, db, server, tier, boss) -> None:
    mailbox = await set_up_email(db)
    alex = await _member(client, db)
    request = await _pending(client, db, tier, days=365)
    # Whoever can decide hears about it, by mail and under the bell; nobody else does.
    news = await db.scalar(select(Notification).where(Notification.user_id == boss.id))
    assert news is not None and news.title == "Alex asks for a HungerAPI token"
    [mail] = await mailbox.deliver(db)
    assert mail.to_address == boss.email and "For our Discord" in mail.text

    await sign_in(client, db, boss, sudo=True, app="admin")
    page = (await client.get(f"{ADMIN}/requests")).json()
    assert page["total"] == 1
    [item] = page["items"]
    assert item["user"]["username"] == "alex" and item["reviewed_scopes"] == ["events.read"]
    url = f"{ADMIN}/requests/{request['id']}/decision"
    more = {"approve": True, "scopes": ["world.tps"]}
    assert (await client.post(url, json=more)).status_code == 422
    choice = {"approve": True, "message": "Have fun!", "scopes": ["events.read"], "days": 90}
    decided = await client.post(url, json=choice)
    assert decided.status_code == 200, decided.text
    assert (await client.post(url, json=choice)).status_code == 409

    [mail] = await mailbox.deliver(db)
    assert mail.to_address == alex.email
    assert "ready" in mail.subject and "Have fun!" in mail.text and "90 days" in mail.text
    assert "not quite what you asked for" in mail.text

    await sign_in(client, db, alex)
    [mine] = (await client.get(MINE)).json()["requests"]
    assert mine["granted"] == {"scopes": ["events.read"], "tier": "Standard", "days": 90}
    assert mine["message"] == "Have fun!"
    assert (await client.post(f"{MINE}/requests/{request['id']}/token")).status_code == 200
    assert server.made()[0].permissions == ["events.read"]


@pytest.mark.asyncio
async def test_denying_says_why(client, db, server, tier, boss) -> None:
    await _save(client, wait_days=7)
    alex = await _member(client, db)
    request = await _pending(client, db, tier)
    await sign_in(client, db, boss, sudo=True, app="admin")
    url = f"{ADMIN}/requests/{request['id']}/decision"
    assert (await client.post(url, json={"approve": False, "message": " "})).status_code == 422
    answer = await client.post(url, json={"approve": False, "message": "Too much for a page."})
    assert answer.json()["status"] == "denied"

    news = await db.scalar(select(Notification).where(Notification.user_id == alex.id))
    assert news is not None and news.body == "Too much for a page."
    await sign_in(client, db, alex)
    mine = (await client.get(MINE)).json()
    assert mine["requests"][0]["message"] == "Too much for a page."
    assert [item["code"] for item in mine["obstacles"]] == ["waiting"]
    assert (await client.post(f"{MINE}/requests/{request['id']}/token")).status_code == 409


@pytest.mark.asyncio
async def test_what_reviewers_and_managers_may_do(client, db, server, tier) -> None:
    reviewer = await make_user(db, "reviewer", "admin.access", "admin.hungerapi.review")
    await sign_in(client, db, reviewer)
    own = await _pending(client, db, tier)
    await sign_in(client, db, reviewer, sudo=True, app="admin")
    assert (await client.get(ADMIN)).json()["pending"] == 1
    assert (await client.get(f"{ADMIN}/settings")).status_code == 403
    assert (await client.get(f"{ADMIN}/connection")).status_code == 403
    url = f"{ADMIN}/requests/{own['id']}/decision"
    assert (await client.post(url, json={"approve": True})).status_code == 403

    manager = await make_user(db, "manager", "admin.access", "admin.hungerapi.manage")
    await sign_in(client, db, manager, sudo=True, app="admin")
    assert (await client.get(ADMIN)).status_code == 200
    assert (await client.get(f"{ADMIN}/requests")).status_code == 403
    assert (await client.get(f"{ADMIN}/tokens")).status_code == 403


# Tokens --------------------------------------------------------------------------------------


async def _token(client, tier: str, **changes) -> dict:
    request = (await client.post(f"{MINE}/requests", json=_wish(tier, **changes))).json()
    made = await client.post(f"{MINE}/requests/{request['id']}/token")
    assert made.status_code == 200, made.text
    return made.json()


@pytest.mark.asyncio
async def test_replacing_the_secret_and_revoking(client, db, server, tier) -> None:
    await _member(client, db)
    made = await _token(client, tier)
    url = f"{MINE}/tokens/{made['token']['id']}"
    fresh = (await client.post(f"{url}/secret")).json()
    assert fresh["token_secret"] == server.made()[0].secret != made["token_secret"]
    assert fresh["token"]["rotated_at"]
    revoked = (await client.delete(url)).json()
    assert revoked["end_reason"] == "You revoked it" and not revoked["still_works"]
    assert server.made() == []
    assert (await client.post(f"{url}/secret")).status_code == 409


@pytest.mark.asyncio
async def test_a_server_that_is_down_only_delays_the_end(client, db, server, tier) -> None:
    await _member(client, db)
    made = await _token(client, tier)
    server.down = True
    revoked = (await client.delete(f"{MINE}/tokens/{made['token']['id']}")).json()
    assert revoked["ended_at"] and revoked["still_works"] and len(server.made()) == 1
    waiting = (await client.post(f"{MINE}/requests", json=_wish(tier))).json()
    failed = await client.post(f"{MINE}/requests/{waiting['id']}/token")
    assert failed.status_code == 503 and failed.json()["code"] == "hungerapi_unavailable"

    server.down = False
    await tokens.upkeep(db)
    assert server.made() == []
    assert (await client.get(MINE)).json()["tokens"][0]["still_works"] is False
    assert (await client.post(f"{MINE}/requests/{waiting['id']}/token")).status_code == 200


@pytest.mark.asyncio
async def test_a_lost_answer_leaves_no_token_behind(client, db, server, tier) -> None:
    server.old = True  # a newer one can be asked again
    await _check_again(db)
    await _member(client, db)
    request = (await client.post(f"{MINE}/requests", json=_wish(tier))).json()
    server.lose_answers = True
    url = f"{MINE}/requests/{request['id']}/token"
    assert (await client.post(url)).status_code == 503
    assert server.made() == []
    assert (await client.post(url)).status_code == 200


@pytest.mark.asyncio
async def test_a_busy_server_is_asked_again(client, db, server, tier) -> None:
    await _member(client, db)

    def busy(_: httpx.Request) -> httpx.Response:
        answer = server.refuse(429, "rate_limited")
        answer.headers["Retry-After"] = "0"
        return answer

    server.interrupt = busy
    assert (await _token(client, tier))["token_secret"]


@pytest.mark.asyncio
async def test_a_full_issuer_leaves_it_to_the_next(client, db, server, tier, boss) -> None:
    await _member(client, db)
    server.capacity = 1
    await _token(client, tier)
    request = (await client.post(f"{MINE}/requests", json=_wish(tier))).json()
    url = f"{MINE}/requests/{request['id']}/token"
    assert (await client.post(url)).status_code == 503
    alex = await db.scalar(select(User).where(User.username == "alex"))
    await sign_in(client, db, boss, sudo=True, app="admin")
    assert (await _connect(client, server, tier, "hungerapi-2", burst=6, rps=2)).status_code == 201
    await sign_in(client, db, alex)
    # People can count on the lower limit of the two.
    assert (await client.get(f"{API}/hungerapi")).json()["tiers"][0]["rps"] == 2
    assert (await client.post(url)).status_code == 200
    assert {token.creator for token in server.made()} == {"hungerapi", "hungerapi-2"}


@pytest.mark.asyncio
async def test_an_admin_revokes_a_token(client, db, server, tier, boss) -> None:
    mailbox = await set_up_email(db)
    alex = await _member(client, db)
    made = await _token(client, tier)
    await sign_in(client, db, boss, sudo=True, app="admin")
    [row] = (await client.get(f"{ADMIN}/tokens?q=alex")).json()["items"]
    assert row["issuer"] == "hungerapi" and row["user"]["username"] == "alex"
    url = f"{ADMIN}/tokens/{made['token']['id']}/revoke"
    assert (await client.post(url, json={"reason": ""})).status_code == 422
    assert (await client.post(url, json={"reason": "It was on GitHub."})).status_code == 200
    assert server.made() == []
    [mail] = await mailbox.deliver(db)
    assert mail.to_address == alex.email and "It was on GitHub." in mail.text
    assert (await client.get(f"{ADMIN}/tokens")).json()["total"] == 0
    assert (await client.get(f"{ADMIN}/tokens?status=ended")).json()["total"] == 1


@pytest.mark.asyncio
@pytest.mark.parametrize("how", ["suspended", "deleted"])
async def test_tokens_end_with_the_account(client, db, server, tier, boss, how) -> None:
    alex = await _member(client, db)
    await _token(client, tier)
    waiting = await _pending(client, db, tier)
    superuser = await make_user(db, "root", "*", totp_enabled=True)
    await sign_in(client, db, superuser, sudo=True, app="admin")
    url = f"{API}/admin/users/{alex.id}"
    if how == "suspended":
        answer = await client.patch(f"{url}/status", json={"active": False})
        assert answer.status_code == 200, answer.text
        row = await db.get(HungerApiRequest, waiting["id"], populate_existing=True)
        assert row is not None and row.status == "withdrawn"
    else:
        assert (await client.delete(url)).status_code == 204
        assert await db.scalar(select(HungerApiRequest.id)) is None
    assert server.made() == []
    token = await db.scalar(select(HungerApiToken).execution_options(populate_existing=True))
    assert token is not None and token.ended_at and token.removed_at


@pytest.mark.asyncio
@pytest.mark.parametrize("last", ["hungerapi_requests", "hungerapi_tokens"])
async def test_an_account_is_deleted_in_any_order(client, db, server, tier, last) -> None:
    """PostgreSQL follows foreign keys in the order of their internal names, which differs."""
    if db.bind.dialect.name == "postgresql":
        key = f"{last}_user_id_fkey"
        action = "CASCADE" if last == "hungerapi_requests" else "SET NULL"
        await db.execute(text(f"ALTER TABLE {last} DROP CONSTRAINT {key}"))
        await db.execute(
            text(
                f"ALTER TABLE {last} ADD CONSTRAINT {key} FOREIGN KEY (user_id)"
                f" REFERENCES users (id) ON DELETE {action}"
            )
        )
        await db.commit()
    alex = await _member(client, db)
    await _token(client, tier)
    superuser = await make_user(db, "root", "*", totp_enabled=True)
    await sign_in(client, db, superuser, sudo=True, app="admin")
    assert (await client.delete(f"{API}/admin/users/{alex.id}")).status_code == 204
    token = await db.scalar(select(HungerApiToken).execution_options(populate_existing=True))
    assert token is not None and token.ended_at and token.removed_at
    assert token.user_id is None and token.request_id is None


@pytest.mark.asyncio
async def test_upkeep(client, db, server, tier) -> None:
    mailbox = await set_up_email(db)
    await _member(client, db)
    soon = await _token(client, tier, name="Soon")
    old = await _token(client, tier, name="Old")
    request = (await client.post(f"{MINE}/requests", json=_wish(tier))).json()
    moment = datetime.now(UTC)
    for made, left in ((soon, timedelta(days=3)), (old, -timedelta(minutes=1))):
        await db.execute(
            update(HungerApiToken)
            .where(HungerApiToken.id == made["token"]["id"])
            .values(expires_at=moment + left)
        )
    await db.execute(update(HungerApiRequest).values(collect_until=moment - timedelta(hours=1)))
    await db.commit()
    for _ in range(2):  # told once
        await tokens.upkeep(db)
    [mail] = await mailbox.deliver(db)
    assert "“Soon” expires on" in mail.subject
    mine = (await client.get(MINE)).json()
    assert mine["requests"][0]["status"] == "lapsed"
    states = {token["name"]: token["end_reason"] for token in mine["tokens"]}
    assert states == {"Soon": None, "Old": "It expired"}
    assert [token.token_id for token in server.made()] == [soon["token"]["token_id"]]
    assert (await client.post(f"{MINE}/requests/{request['id']}/token")).status_code == 409


@pytest.mark.asyncio
async def test_a_token_ended_on_the_console_is_noticed(client, db, server, tier) -> None:
    await _member(client, db)
    made = await _token(client, tier)
    del server.tokens[made["token"]["token_id"]]
    await tokens.upkeep(db)
    assert (await client.get(MINE)).json()["tokens"][0]["ended_at"] is None  # checked lately
    checked = datetime.now(UTC) - timedelta(hours=2)
    await db.execute(update(HungerApiIssuer).values(checked_at=checked))
    await db.commit()
    await tokens.upkeep(db)
    [token] = (await client.get(MINE)).json()["tokens"]
    assert token["end_reason"] == "It was ended on the server"


# Speeds, usage and retries, which take HungerBridge 5-beta.2 ------------------------------------


@pytest_asyncio.fixture
async def speedy(client, server, boss) -> dict[str, str]:
    """HungerAPI is open with two tiers of their own speed, and one issuer for both."""
    ids = {
        "slow": await _tier(client, "Slow", burst=5, rps=1),
        "fast": await _tier(client, "Fast", burst=30, rps=10),
    }
    added = await _connect(client, server, None, burst=60, rps=30, each=(40, 20))
    assert added.status_code == 201, added.text
    assert (await _save(client, enabled=True)).status_code == 200
    return ids


async def _check_again(db) -> None:
    checked = datetime.now(UTC) - timedelta(hours=2)
    await db.execute(update(HungerApiIssuer).values(checked_at=checked))
    await db.commit()
    await tokens.upkeep(db)


@pytest.mark.asyncio
async def test_one_issuer_for_every_speed(client, db, server, speedy, boss) -> None:
    alex = await _member(client, db)
    offer = (await client.get(f"{API}/hungerapi")).json()
    assert [(tier["name"], tier["burst"], tier["rps"]) for tier in offer["tiers"]] == [
        ("Slow", 5, 1),
        ("Fast", 30, 10),
    ]
    slow, fast = [(await _token(client, speedy[name]))["token"] for name in ("slow", "fast")]
    assert (slow["tier"], slow["burst"], slow["rps"]) == ("Slow", 5, 1)
    assert (fast["tier"], fast["burst"], fast["rps"]) == ("Fast", 30, 10)
    assert [(token.burst, token.rps) for token in server.made()] == [(5, 1), (30, 10)]

    # The tokens people have follow their tier.
    await sign_in(client, db, boss, sudo=True, app="admin")
    url = f"{ADMIN}/tiers/{speedy['slow']}"
    half = {"name": "Slow", "level": "auto", "burst": 8}
    assert (await client.put(url, json=half)).status_code == 422
    changed = await client.put(url, json=half | {"rps": 2})
    assert changed.status_code == 200, changed.text
    assert (server.made()[0].burst, server.made()[0].rps) == (8, 2)
    # Faster than the policy lets anyone be: nobody can ask for it, and the page says why.
    changed = (await client.put(url, json=half | {"burst": 99, "rps": 50})).json()
    assert "created-tokens" in changed["tiers"][0]["problem"]
    assert changed["tiers"][1]["problem"] is None
    await sign_in(client, db, alex)
    offer = (await client.get(f"{API}/hungerapi")).json()
    assert [tier["name"] for tier in offer["tiers"]] == ["Fast"]


@pytest.mark.asyncio
async def test_a_speed_changed_while_the_server_was_down(client, db, server, speedy, boss) -> None:
    await _member(client, db)
    await _token(client, speedy["slow"])
    await sign_in(client, db, boss, sudo=True, app="admin")
    server.down = True
    body = {"name": "Slow", "level": "auto", "burst": 8, "rps": 2}
    assert (await client.put(f"{ADMIN}/tiers/{speedy['slow']}", json=body)).status_code == 200
    server.down = False
    assert server.made()[0].rps == 1
    await tokens.upkeep(db)
    assert server.made()[0].rps == 2


@pytest.mark.asyncio
async def test_an_issuer_for_all_tiers_needs_limits_per_token(client, server, boss) -> None:
    await _tier(client, burst=5, rps=1)
    refused = await _connect(client, server, None)
    assert refused.status_code == 422 and "created-tokens" in refused.json()["message"]


@pytest.mark.asyncio
async def test_an_older_server_still_works(client, db, server, boss) -> None:
    server.old = True
    tier_id = await _tier(client)
    assert (await _connect(client, server, tier_id)).status_code == 201
    await _save(client, enabled=True)
    await _member(client, db)
    offer = (await client.get(f"{API}/hungerapi")).json()
    assert "server.status.basic" not in [scope["node"] for scope in offer["scopes"]]
    made = await _token(client, tier_id)
    assert made["token"]["rps"] == 5 and made["token"]["can_overlap"] is False
    url = f"{MINE}/tokens/{made['token']['id']}/secret"
    assert (await client.post(url, json={"keep_hours": 24})).status_code == 409
    assert (await client.post(url)).status_code == 200
    await _check_again(db)
    assert (await client.get(MINE)).json()["tokens"][0]["usage_at"] is None


@pytest.mark.asyncio
async def test_smaller_scopes(client, db, server, tier) -> None:
    await _member(client, db)
    offer = (await client.get(f"{API}/hungerapi")).json()
    assert "server.status.basic" in [scope["node"] for scope in offer["scopes"]]
    wish = _wish(tier, scopes=["server.status.basic", "server.status"])
    asked = (await client.post(f"{MINE}/requests", json=wish)).json()
    assert asked["scopes"] == ["server.status"]


@pytest.mark.asyncio
async def test_people_see_how_a_token_is_used(client, db, server, tier, boss) -> None:
    alex = await _member(client, db)
    assert (await _token(client, tier))["token"]["usage_at"] is None
    [made] = server.made()
    made.used, made.limited = 42, 3
    await _check_again(db)
    [token] = (await client.get(MINE)).json()["tokens"]
    assert (token["requests"], token["limited"]) == (42, 3)
    assert token["last_used_at"] and token["usage_at"]

    await sign_in(client, db, boss, sudo=True, app="admin")
    url = f"{ADMIN}/tokens?status=unused"
    assert (await client.get(url)).json()["total"] == 0
    long_ago = datetime.now(UTC) - timedelta(days=31)
    await db.execute(update(HungerApiToken).values(created_at=long_ago, last_used_at=long_ago))
    await db.commit()
    [row] = (await client.get(url)).json()["items"]
    assert row["requests"] == 42 and row["user"]["username"] == alex.username


@pytest.mark.asyncio
async def test_a_lost_answer_is_asked_for_again(client, db, server, tier, monkeypatch) -> None:
    monkeypatch.setattr(bridge, "RESEND_WAIT", 0)
    await _member(client, db)
    server.lose_answers = True
    made = await _token(client, tier)
    assert made["token_secret"] == server.made()[0].secret and len(server.made()) == 1


@pytest.mark.asyncio
async def test_the_old_secret_can_go_on_for_a_while(client, db, server, tier) -> None:
    await _member(client, db)
    made = await _token(client, tier)
    url = f"{MINE}/tokens/{made['token']['id']}/secret"
    fresh = (await client.post(url, json={"keep_hours": 24})).json()
    left = datetime.fromisoformat(fresh["old_secret_until"]) - datetime.now(UTC)
    assert timedelta(hours=23) < left <= timedelta(hours=24)
    assert server.made()[0].previous == made["token_secret"]
    # Not when it got out.
    fresh = (await client.post(url)).json()
    assert fresh["old_secret_until"] is None and server.made()[0].previous is None


@pytest.mark.asyncio
async def test_a_new_secret_for_an_issuer(client, db, server, tier, boss, monkeypatch) -> None:
    monkeypatch.setattr(bridge, "RESEND_WAIT", 0)
    await _member(client, db)
    await _token(client, tier)
    before = server.tokens["hungerapi"].secret
    await sign_in(client, db, boss, sudo=True, app="admin")
    url = f"{ADMIN}/issuers/{await db.scalar(select(HungerApiIssuer.id))}/secret"
    server.lose_answers = True
    assert (await client.post(url)).status_code == 200
    assert server.tokens["hungerapi"].secret != before
    assert server.made()[0].active  # its tokens go on
    server.tokens["hungerapi"].previous = None  # a day later
    await _check_again(db)
    assert (await client.get(ADMIN)).json()["open"] is True


# Players who hid themselves --------------------------------------------------------------------

ALEX = "5c3b9c1e-6c2f-4c3a-9d5e-1f2a3b4c5d6e"
SOMEONE = "11111111-1111-4111-8111-111111111111"


async def _player(client, db, **values) -> str:
    user = await _member(client, db)
    db.add(MinecraftPlayer(uuid=ALEX, name="Alex", name_lower="alex", user_id=user.id, **values))
    await db.commit()
    return f"{API}/users/me/minecraft/{ALEX}"


@pytest.mark.asyncio
async def test_hidden_players_stay_out_of_the_api(client, db, server, tier) -> None:
    url = await _player(client, db)
    server.hidden[SOMEONE] = "Someone"  # by hand, on the server
    assert (await client.patch(url, json={"hidden": True})).status_code == 200
    assert server.hidden == {SOMEONE: "Someone", ALEX: "Alex"}
    assert (await client.get(f"{API}/hungerapi/demo/players.list")).json()["body"]["players"] == []
    assert (await client.patch(url, json={"hidden": False})).status_code == 200
    assert server.hidden == {SOMEONE: "Someone"}


@pytest.mark.asyncio
async def test_hiding_works_without_the_server_and_arrives_later(client, db, server, tier) -> None:
    url = await _player(client, db)
    server.down = True
    assert (await client.patch(url, json={"hidden": True})).json()["hidden"] is True
    server.down = False
    assert server.hidden == {}
    await tokens.upkeep(db)
    assert server.hidden == {ALEX: "Alex"}
    server.hidden.clear()  # it lost its files
    await tokens.upkeep(db)
    assert server.hidden == {ALEX: "Alex"}
    server.down = True
    await client.patch(url, json={"hidden": False})
    server.down = False
    await tokens.upkeep(db)
    assert server.hidden == {}


@pytest.mark.asyncio
async def test_the_connection_says_whether_hiding_works(client, server, boss) -> None:
    tier_id = await _tier(client)
    token = server.issuer("plain", *SCOPES, *ISSUER_NODES)
    body = {"tier_id": tier_id, "token_id": "plain", "token_secret": token.secret}
    assert (await client.post(f"{ADMIN}/issuers", json=body)).json()["hides_players"] is False
    assert (await _connect(client, server, tier_id)).json()["hides_players"] is True


# Trying it -------------------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_anyone_can_try_what_needs_no_review(client, db, server, tier) -> None:
    client.cookies.clear()
    offer = (await client.get(f"{API}/hungerapi")).json()
    assert "players.list" in offer["demo"] and "events.read" not in offer["demo"]
    for _ in range(3):
        answer = await client.get(f"{API}/hungerapi/demo/players.list")
        assert answer.status_code == 200, answer.text
        assert answer.json()["path"] == "/players/list"
        assert answer.json()["body"]["players"] == ["Alex"]
    # Asked once, with a token that can do this and nothing else.
    assert [path for path, _ in server.requests].count("/players/list") == 1
    [made] = server.made()
    assert set(made.permissions) == set(offer["demo"]) and made.expiry
    assert (await client.get(f"{API}/hungerapi/demo/players.info")).status_code == 404


@pytest.mark.asyncio
async def test_trying_it_gets_over_a_lost_token(client, server, tier, monkeypatch) -> None:
    monkeypatch.setattr(demo, "KEPT", -1)
    url = f"{API}/hungerapi/demo/players.list"
    assert (await client.get(url)).status_code == 200
    server.made()[0].revoked = True
    assert (await client.get(url)).status_code == 200
    server.down = True
    assert (await client.get(url)).status_code == 503


@pytest.mark.asyncio
async def test_trying_it_can_be_switched_off(client, server, tier) -> None:
    assert (await _save(client, demo=False)).status_code == 200
    assert (await client.get(f"{API}/hungerapi")).json()["demo"] == []
    assert (await client.get(f"{API}/hungerapi/demo/players.list")).status_code == 404


# The connection ------------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_connecting_an_issuer(client, db, server, boss) -> None:
    tier_id = await _tier(client)
    token = server.issuer("hungerapi")
    wrong = {"tier_id": tier_id, "token_id": "hungerapi", "token_secret": "0" * 64}
    refused = await client.post(f"{ADMIN}/issuers", json=wrong)
    assert refused.status_code == 422 and "invalid_credentials" in refused.json()["message"]
    server.issuer("reader", "players.list")
    lacking = wrong | {"token_id": "reader", "token_secret": server.tokens["reader"].secret}
    refused = await client.post(f"{ADMIN}/issuers", json=lacking)
    assert refused.status_code == 422 and "tokens.create" in refused.json()["message"]
    assert await db.scalar(select(HungerApiIssuer.id)) is None

    # With the link from the console, whatever address it has.
    server.pickups["1b4e-55"] = token
    link = "http://127.0.0.1:1913/pickup/1b4e-55?passkey=abc123"
    body = {"tier_id": tier_id, "pickup_link": link}
    added = await client.post(f"{ADMIN}/issuers", json=body)
    assert added.status_code == 201, added.text
    [issuer] = added.json()["tiers"][0]["issuers"]
    assert issuer["warnings"] == [] and issuer["capacity"] == 100
    assert token.secret not in added.text
    row = await db.scalar(select(HungerApiIssuer))
    assert row is not None and token.secret not in row.encrypted_secret
    for link in ("https://x.y/", "https://x.y/pickup/../server/stop?passkey=abc123"):
        body = {"tier_id": tier_id, "pickup_link": link}
        assert (await client.post(f"{ADMIN}/issuers", json=body)).status_code == 422


@pytest.mark.asyncio
async def test_warnings_about_an_issuer(client, server, boss) -> None:
    tier_id = await _tier(client)
    later = int((datetime.now(UTC) + timedelta(days=10)).timestamp())
    token = server.issuer("weak", *ISSUER_NODES, "server.*", "server.run", expiry=later)
    body = {"tier_id": tier_id, "token_id": "weak", "token_secret": token.secret}
    added = (await client.post(f"{ADMIN}/issuers", json=body)).json()
    said = " ".join(added["tiers"][0]["issuers"][0]["warnings"])
    assert "server.run" in said and "players.list" in said and "expires on" in said


@pytest.mark.asyncio
async def test_removing_an_issuer_ends_its_tokens(client, db, server, tier, boss) -> None:
    await _member(client, db)
    await _token(client, tier)
    await sign_in(client, db, boss, sudo=True, app="admin")
    issuer = await db.scalar(select(HungerApiIssuer.id))
    assert (await client.delete(f"{ADMIN}/tiers/{tier}")).status_code == 409
    url = f"{ADMIN}/issuers/{issuer}"
    server.down = True
    refused = await client.delete(url)
    assert refused.status_code == 409 and refused.json()["code"] == "issuer_not_revoked"
    server.down = False
    assert (await client.delete(url)).json()["tiers"][0]["issuers"] == []
    assert all(token.revoked for token in server.tokens.values())
    token = await db.scalar(select(HungerApiToken).execution_options(populate_existing=True))
    assert token is not None and token.ended_at and token.removed_at and token.issuer_id is None
    assert (await client.delete(f"{ADMIN}/tiers/{tier}")).status_code == 200


@pytest.mark.asyncio
async def test_an_issuer_that_stops_working(client, db, server, tier, boss) -> None:
    server.tokens["hungerapi"].revoked = True
    issuer = await db.scalar(select(HungerApiIssuer.id))
    checked = (await client.post(f"{ADMIN}/issuers/{issuer}/check")).json()
    assert "doesn't accept it" in checked["tiers"][0]["issuers"][0]["problem"]
    assert (await client.get(f"{API}/hungerapi")).json()["open"] is False
    server.tokens["hungerapi"].revoked = False
    await tokens.upkeep(db)
    assert (await client.get(f"{API}/hungerapi")).json()["open"] is True


@pytest.mark.asyncio
async def test_moving_to_another_address(client, db, server, tier, boss) -> None:
    url = f"{ADMIN}/connection"
    body = {"api_url": "https://api.hungersmp.com", "bridge_url": "http://10.0.0.5:1913"}
    assert (await client.put(url, json=body)).json()["bridge_url"] == "http://10.0.0.5:1913"
    server.down = True
    body["bridge_url"] = "http://10.0.0.6:1913"
    assert (await client.put(url, json=body)).status_code == 422
    assert (await client.get(url)).json()["bridge_url"] == "http://10.0.0.5:1913"
    body["bridge_url"] = "http://evil.example"
    assert (await client.put(url, json=body)).status_code == 422


@pytest.mark.asyncio
async def test_settings_are_checked_and_audited(client, db, server, tier, boss) -> None:
    for wrong in (
        {"scopes": {"server.run": {"level": "auto"}}},
        {"lifetimes": []},
        {"lifetimes": [{"days": 30, "level": "auto"}] * 2},
        {"max_tokens": 0},
    ):
        assert (await _save(client, **wrong)).status_code == 422, wrong
    scopes = {"events.chat": {"level": "reason", "description": " All  chat "}}
    saved = await _save(
        client,
        scopes=scopes,
        lifetimes=[{"days": 0, "level": "reason"}, {"days": 7, "level": "auto"}],
    )
    body = saved.json()
    chat = next(scope for scope in body["scopes"] if scope["node"] == "events.chat")
    assert chat["level"] == "reason" and chat["description"] == "All chat"
    assert [item["days"] for item in body["lifetimes"]] == [7, 0]
    details = await db.scalar(
        select(AuditEvent.details)
        .where(AuditEvent.action == "hungerapi.settings_changed")
        .order_by(AuditEvent.created_at.desc())
    )
    assert details is not None and "events.chat: off -> reason" in details
    # A scope that isn't mentioned keeps its settings.
    again = (await _save(client, max_tokens=5)).json()
    assert next(s for s in again["scopes"] if s["node"] == "events.chat")["level"] == "reason"


@pytest.mark.asyncio
async def test_people_choose_what_they_hear(client, db, server, tier, boss) -> None:
    await set_up_email(db)
    boss.email_preferences = {"hungerapi": False}
    boss.notification_preferences = {"site": {"hungerapi": False}}
    await db.commit()
    await _member(client, db)
    await _pending(client, db, tier)
    assert await templates(db) == []
    assert await db.scalar(select(Notification.id)) is None
