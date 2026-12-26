"""Minecraft: the mod's API, linking players, rankings, and player counts over time."""

from __future__ import annotations

import asyncio
import base64
import json
import re
import uuid
from datetime import UTC, date, datetime, timedelta

import pytest
import pytest_asyncio
from sqlalchemy import delete, select, update

from app.core.security import hash_token
from app.db.models import (
    AuditEvent,
    Identity,
    MinecraftDay,
    MinecraftLinkCode,
    MinecraftMilestone,
    MinecraftPlayer,
    MinecraftSample,
    MinecraftServer,
    MinecraftStats,
    MinecraftWin,
    Notification,
    User,
)
from app.services import maintenance
from app.services.account_deletion import delete_account, deletion_plan
from app.services.data_export import collect
from app.services.minecraft import milestones, monitor, ping, players, rankings, skins, winners
from app.tests.helpers import make_user, sign_in

API = "/api/v1"
TOKEN = players.new_server_token()
MOD = {"Authorization": f"Bearer {TOKEN}"}
NOW = datetime.now(UTC)
HOUR = 3600


def _uuid(name: str) -> str:
    return str(uuid.uuid5(uuid.NAMESPACE_DNS, name))


@pytest_asyncio.fixture
async def server(db) -> MinecraftServer:
    row = MinecraftServer(
        key="hungersmp",
        name="Hunger SMP",
        address="mc.hungersmp.com",
        website_url="https://hungersmp.com",
        token_hash=hash_token(TOKEN),
    )
    db.add(row)
    await db.commit()
    return row


def _player(name: str, **stats) -> dict:
    return {
        "uuid": _uuid(name),
        "name": name,
        "last_seen": NOW.isoformat(),
        "stats": {"play_seconds": HOUR, **stats},
    }


async def _report(client, *reported: dict, status: int = 200, **values) -> dict:
    body = {
        "online": 3,
        "max_players": 50,
        "platform": "Paper",
        "minecraft_version": "1.21.11",
        "mod_version": "1.0.0",
        "players": list(reported),
    }
    response = await client.post(f"{API}/minecraft/bridge/report", json=body | values, headers=MOD)
    assert response.status_code == status, response.text
    return response.json()


async def _code(client, name: str = "Steve") -> str:
    response = await client.post(
        f"{API}/minecraft/bridge/link-codes",
        json={"uuid": _uuid(name), "name": name},
        headers=MOD,
    )
    assert response.status_code == 200, response.text
    return response.json()["code"]


async def _link(client, name: str = "Steve", **options):
    return await client.post(
        f"{API}/users/me/minecraft", json={"code": await _code(client, name), **options}
    )


# The mod -------------------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_only_the_servers_mod_can_report(client, db, server) -> None:
    url = f"{API}/minecraft/bridge/report"
    body = {"online": 0, "max_players": 1, "players": []}
    user = await make_user(db, "admin", "*")
    await sign_in(client, db, user, sudo=True)
    assert (await client.post(url, json=body)).status_code == 401  # a person, not the server
    for token in ("hnmc_wrong", "", hash_token(TOKEN), TOKEN[:-1]):
        response = await client.post(url, json=body, headers={"Authorization": f"Bearer {token}"})
        assert response.status_code in (401, 403), token
    assert await _report(client) == {
        "server": "Hunger SMP",
        "accepted": 0,
        "milestones": [],
        "resend": [],
    }


@pytest.mark.asyncio
async def test_reports_update_the_status_and_players(client, db, server) -> None:
    status = (await client.get(f"{API}/minecraft/servers/hungersmp")).json()
    assert status["online"] is None and status["known_players"] == 0
    accepted = await _report(client, _player("Steve", deaths=3), _player("Alex", jumps=10))
    assert accepted["accepted"] == 2
    status = (await client.get(f"{API}/minecraft/servers/HungerSMP")).json()
    assert (status["online"], status["players"], status["max_players"]) == (True, 3, 50)
    assert status["known_players"] == 2 and status["minecraft_version"] == "1.21.11"

    # Totals replace, they don't add up; a rename keeps the player.
    renamed = _player("Steve", deaths=5) | {"name": "Steven"}
    await _report(client, renamed)
    page = (await client.get(f"{API}/minecraft/servers/hungersmp/players/steven")).json()
    assert page["uuid"] == _uuid("Steve")
    assert next(s for s in page["stats"] if s["key"] == "deaths")["value"] == 5
    old = await client.get(f"{API}/minecraft/servers/hungersmp/players/Steve")
    assert old.status_code == 404
    by_id = await client.get(f"{API}/minecraft/servers/hungersmp/players/{_uuid('Steve')}")
    assert by_id.json()["name"] == "Steven"

    # A server that stops reporting is no longer known to be up.
    await db.execute(update(MinecraftServer).values(reported_at=NOW - timedelta(minutes=10)))
    await db.commit()
    assert (await client.get(f"{API}/minecraft/servers/hungersmp")).json()["online"] is None


@pytest.mark.asyncio
async def test_a_clock_that_runs_ahead_cannot_put_players_in_the_future(client, db, server) -> None:
    ahead = _player("Steve") | {"last_seen": (NOW + timedelta(days=400)).isoformat()}
    await _report(client, ahead)
    [row] = (await db.scalars(select(MinecraftStats))).all()
    seen = row.last_seen if row.last_seen.tzinfo else row.last_seen.replace(tzinfo=UTC)
    assert seen <= datetime.now(UTC)


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "bad",
    [
        {"name": ""},
        {"name": "<script>"},
        {"name": "two words"},
        {"uuid": "not-a-uuid"},
        {"stats": {"deaths": -1}},
        {"stats": {"deaths": 2**70}},
        {"last_seen": None},
    ],
)
async def test_a_player_who_makes_no_sense_does_not_hold_up_the_others(
    client, db, server, bad: dict, caplog
) -> None:
    answer = await _report(client, _player("Alex"), _player("Steve") | bad, _player("Bea"))
    assert answer["accepted"] == 2
    names = set(await db.scalars(select(MinecraftPlayer.name)))
    assert names == {"Alex", "Bea"}
    [skipped] = [r.getMessage() for r in caplog.records if "Skipped a reported" in r.getMessage()]
    assert next(iter(bad)) in skipped


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "bad",
    [
        {"online": -1},
        {"players": "everyone"},
        {"players": [_player(f"Player{n}") for n in range(201)]},
    ],
)
async def test_nonsense_from_a_mod_is_refused(client, db, server, bad: dict) -> None:
    await _report(client, status=422, **bad)
    assert await db.scalar(select(MinecraftPlayer.uuid)) is None


@pytest.mark.asyncio
async def test_bedrock_players_are_recognized(client, db, server) -> None:
    bedrock = _player("x") | {"uuid": "00000000-0000-0000-0009-01f1a2b3c4d5", "name": ".Gamer"}
    await _report(client, bedrock)
    page = (await client.get(f"{API}/minecraft/servers/hungersmp/players/.gamer")).json()
    assert page["edition"] == "bedrock"


# Linking -------------------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_link_a_player_with_a_code_from_the_game(client, db, server) -> None:
    await _report(client, _player("Steve"))
    alex = await make_user(db, "alex")
    await sign_in(client, db, alex)
    asked = await client.post(
        f"{API}/minecraft/bridge/link-codes",
        json={"uuid": _uuid("Steve"), "name": "Steve"},
        headers=MOD,
    )
    code = asked.json()["code"]
    assert re.fullmatch(r"[A-Z0-9]{4}-[A-Z0-9]{4}", code)
    assert asked.json()["url"] == f"https://account.hungernet.dev/minecraft#code={code}"
    row = await db.scalar(select(MinecraftLinkCode))
    assert code not in row.code_hash and code.replace("-", "") not in row.code_hash

    state_url = f"{API}/minecraft/bridge/players/{_uuid('Steve')}"
    assert (await client.get(state_url, headers=MOD)).json()["linked_to"] is None
    # However it's typed.
    typed = f" {code.lower().replace('-', ' ')} "
    preview = await client.post(f"{API}/users/me/minecraft/check", json={"code": typed})
    assert preview.status_code == 200, preview.text
    assert preview.json()["name"] == "Steve" and preview.json()["server"] == "Hunger SMP"
    linked = await client.post(f"{API}/users/me/minecraft", json={"code": code})
    assert linked.status_code == 201 and linked.json()["name"] == "Steve"
    state = (await client.get(state_url, headers=MOD)).json()
    assert state["linked_to"]["username"] == "alex"

    # The code is spent.
    again = await client.post(f"{API}/users/me/minecraft", json={"code": code})
    assert again.status_code == 404
    profile = (await client.get(f"{API}/public/users/alex")).json()
    [shown] = profile["minecraft"]
    assert shown["name"] == "Steve" and shown["play_seconds"] == HOUR
    assert shown["url"] == "https://hungersmp.com/player/Steve"
    page = (await client.get(f"{API}/minecraft/servers/hungersmp/players/Steve")).json()
    assert page["profile"]["username"] == "alex"


@pytest.mark.asyncio
async def test_codes_expire_and_a_new_one_replaces_the_old(client, db, server) -> None:
    await sign_in(client, db, await make_user(db, "alex"))
    first, second = await _code(client), await _code(client)
    url = f"{API}/users/me/minecraft/check"
    assert (await client.post(url, json={"code": first})).status_code == 404
    assert (await client.post(url, json={"code": second})).status_code == 200
    await db.execute(update(MinecraftLinkCode).values(expires_at=NOW - timedelta(seconds=1)))
    await db.commit()
    assert (await client.post(url, json={"code": second})).status_code == 404


@pytest.mark.asyncio
async def test_guessing_codes_locks_you_out(client, db, server) -> None:
    await sign_in(client, db, await make_user(db, "alex"))
    code = await _code(client)
    url = f"{API}/users/me/minecraft/check"
    statuses = []
    for _ in range(30):
        statuses.append((await client.post(url, json={"code": "BCDF-GHJK"})).status_code)
        if statuses[-1] == 429:
            break
    assert statuses[-1] == 429 and len(statuses) <= 20
    assert (await client.post(url, json={"code": code})).status_code == 429  # even the right one


@pytest.mark.asyncio
async def test_asking_for_codes_is_limited(client, db, server) -> None:
    for _ in range(5):
        await _code(client)
    response = await client.post(
        f"{API}/minecraft/bridge/link-codes",
        json={"uuid": _uuid("Steve"), "name": "Steve"},
        headers=MOD,
    )
    assert response.status_code == 429
    await _code(client, "Alex")  # others can still link


@pytest.mark.asyncio
async def test_moving_a_player_tells_the_one_who_loses_it(client, db, server) -> None:
    alex, blake = await make_user(db, "alex"), await make_user(db, "blake")
    await sign_in(client, db, alex)
    assert (await _link(client)).status_code == 201
    await sign_in(client, db, blake)
    code = await _code(client)
    preview = await client.post(f"{API}/users/me/minecraft/check", json={"code": code})
    assert preview.json()["moves"] is True
    await client.post(f"{API}/users/me/minecraft", json={"code": code})
    assert len((await client.get(f"{API}/users/me/minecraft")).json()) == 1
    [told] = (await db.scalars(select(Notification))).all()
    assert told.user_id == alex.id and "Steve" in told.title
    await sign_in(client, db, alex)
    assert (await client.get(f"{API}/users/me/minecraft")).json() == []


@pytest.mark.asyncio
async def test_five_players_at_most(client, db, server) -> None:
    await sign_in(client, db, await make_user(db, "alex"))
    for number in range(5):
        assert (await _link(client, f"Player{number}")).status_code == 201
    assert (await _link(client, "Player5")).status_code == 409
    assert (await _link(client, "Player0")).status_code == 201  # linked already


@pytest.mark.asyncio
async def test_your_choices_about_what_is_shown(client, db, server) -> None:
    await _report(client, _player("Steve"), _player("Other"))
    alex = await make_user(db, "alex")
    await sign_in(client, db, alex)
    await _link(client, show_on_profile=False)
    page_url = f"{API}/minecraft/servers/hungersmp/players/Steve"
    assert (await client.get(page_url)).json()["profile"] is None
    assert (await client.get(f"{API}/public/users/alex")).json()["minecraft"] == []
    mine = f"{API}/users/me/minecraft/{_uuid('Steve')}"
    shown = await client.patch(mine, json={"show_on_profile": True})
    assert shown.json()["show_on_profile"] is True
    assert (await client.get(page_url)).json()["profile"]["username"] == "alex"

    # Hidden: gone from everywhere, and later reports about them are ignored.
    assert (await client.patch(mine, json={"hidden": True})).json()["hidden"] is True
    assert (await client.get(page_url)).status_code == 404
    assert (await _report(client, _player("Steve")))["accepted"] == 0
    assert (await client.get(f"{API}/public/users/alex")).json()["minecraft"] == []
    board = (await client.get(f"{API}/minecraft/servers/hungersmp/leaderboards/playtime")).json()
    assert [entry["player"]["name"] for entry in board["entries"]] == ["Other"]
    await client.patch(mine, json={"hidden": False})
    # Nothing about them changed, so the server is asked to send them again.
    assert (await _report(client))["resend"] == [_uuid("Steve")]
    again = await _report(client, _player("Steve"))
    assert again["accepted"] == 1 and again["resend"] == []

    # Someone else's player isn't yours to change.
    await sign_in(client, db, await make_user(db, "blake"))
    assert (await client.patch(mine, json={"hidden": True})).status_code == 404
    assert (await client.delete(mine)).status_code == 404
    await sign_in(client, db, alex)
    assert (await client.delete(mine)).status_code == 204
    assert (await client.get(page_url)).json()["profile"] is None
    actions = set(await db.scalars(select(AuditEvent.action)))
    assert {"minecraft.linked", "minecraft.unlinked"} <= actions


@pytest.mark.asyncio
async def test_hiding_and_unlinking_in_game(client, db, server) -> None:
    await _report(client, _player("Steve"))
    await sign_in(client, db, await make_user(db, "alex"))
    await _link(client)
    bridge = f"{API}/minecraft/bridge/players/{_uuid('Steve')}"
    hidden = await client.put(
        f"{bridge}/privacy", json={"name": "Steve", "hidden": True}, headers=MOD
    )
    assert hidden.json()["hidden"] is True and hidden.json()["linked_to"]["username"] == "alex"
    assert (await db.scalars(select(MinecraftStats))).all() == []
    unlinked = await client.delete(f"{bridge}/link", headers=MOD)
    assert unlinked.json() == {"hidden": True, "linked_to": None}
    assert (await client.delete(f"{bridge}/link", headers=MOD)).status_code == 404
    # Players nobody has met can hide before they are ever listed.
    stranger = f"{API}/minecraft/bridge/players/{_uuid('New')}"
    assert (await client.get(stranger, headers=MOD)).json()["hidden"] is False
    await client.put(f"{stranger}/privacy", json={"name": "New", "hidden": True}, headers=MOD)
    assert (await _report(client, _player("New")))["accepted"] == 0


@pytest.mark.asyncio
async def test_private_profiles_and_deleted_accounts_leave_no_trace(client, db, server) -> None:
    await _report(client, _player("Steve"))
    alex = await make_user(db, "alex", profile_visibility="private")
    await sign_in(client, db, alex)
    await _link(client)
    page_url = f"{API}/minecraft/servers/hungersmp/players/Steve"
    assert (await client.get(page_url)).json()["profile"] is None
    await delete_account(db, alex, await deletion_plan(db, alex))
    await db.commit()
    player = await db.get(MinecraftPlayer, _uuid("Steve"), populate_existing=True)
    assert player.user_id is None and player.linked_at is None
    assert (await client.get(page_url)).status_code == 200


@pytest.mark.asyncio
async def test_downloaded_data_includes_what_your_players_did(client, db, server) -> None:
    await _report(client, _player("Steve", deaths=7), _player("Alex", deaths=1))
    steve = await make_user(db, "steve")
    await sign_in(client, db, steve)
    await _link(client)
    documents, _files = await collect(db, steve)
    [player] = documents["minecraft"]
    [totals] = player["statistics"]
    assert (player["name"], totals["server"], totals["deaths"]) == ("Steve", "Hunger SMP", 7)
    assert not {"server_id", "player_uuid"} & totals.keys()
    assert player["statistics_by_day"] == player["milestones"] == player["wins"] == []
    # What they do from now on, by day, and what it got them.
    await _report(client, _player("Steve", play_seconds=11 * HOUR, deaths=10))
    [player] = (await collect(db, steve))[0]["minecraft"]
    [day] = player["statistics_by_day"]
    assert (day["day"], day["deaths"], day["play_seconds"]) == (NOW.date(), 3, 10 * HOUR)
    assert {(m["board"], m["value"]) for m in player["milestones"]} == {
        ("playtime", 10 * HOUR),
        ("deaths", 10),
    }


# Rankings ------------------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_leaderboards_and_ranks(client, db, server) -> None:
    kills = {"Ann": 30, "Bob": 20, "Cat": 20, "Dan": 10, "Eve": 0}
    await _report(client, *(_player(name, player_kills=n) for name, n in kills.items()))
    url = f"{API}/minecraft/servers/hungersmp"
    board = (await client.get(f"{url}/leaderboards/player-kills")).json()
    assert board["total"] == 4  # nobody is ranked for having none
    ranks = {entry["player"]["name"]: entry["rank"] for entry in board["entries"]}
    assert ranks == {"Ann": 1, "Bob": 2, "Cat": 2, "Dan": 4}
    # The same places on the second page.
    paged = (
        await client.get(f"{url}/leaderboards/player-kills", params={"limit": 2, "offset": 2})
    ).json()
    assert [entry["rank"] for entry in paged["entries"]] == [2, 4]

    page = (await client.get(f"{url}/players/Cat")).json()
    stats = {stat["key"]: stat for stat in page["stats"]}
    assert stats["player-kills"]["rank"] == 2 and stats["deaths"]["rank"] is None
    assert page["ranked_players"] == 5 and page["server"] == "Hunger SMP"
    assert (await client.get(f"{url}/leaderboards/money")).status_code == 404
    assert (await client.get(f"{API}/minecraft/servers/other")).status_code == 404

    found = (await client.get(f"{url}/players", params={"q": "b"})).json()
    assert [player["name"] for player in found] == ["Bob"]
    assert (await client.get(f"{url}/players", params={"q": "%"})).json() == []


@pytest.mark.asyncio
async def test_a_player_is_found_by_their_hungernet_account(client, db, server) -> None:
    await _report(client, _player("Steve"), _player("Zed", play_seconds=9 * HOUR), _player("Alex"))
    url = f"{API}/minecraft/servers/hungersmp"

    async def player_of(username: str) -> str | None:
        response = await client.get(f"{url}/users/{username}")
        return response.json()["name"] if response.status_code == 200 else None

    async def search(q: str) -> list[str]:
        return [p["name"] for p in (await client.get(f"{url}/players", params={"q": q})).json()]

    # Without a linked player, the name itself counts.
    assert await player_of("alex") == "Alex" and await player_of("nobody") is None
    alex = await make_user(db, "alex")
    await sign_in(client, db, alex)
    assert (await _link(client, "Steve")).status_code == 201
    assert (await _link(client, "Zed")).status_code == 201

    # Their own player, though somebody else plays as "Alex". Of several, the one played most.
    assert await player_of("alex") == "Zed" and await player_of("ALEX") == "Zed"
    assert await player_of("steve") == "Steve"
    assert set(await search("al")) == {"Alex", "Steve", "Zed"}
    assert set(await search("@alex")) == {"Alex", "Steve", "Zed"} and await search("z") == ["Zed"]

    # Only as far as they show it.
    shown = f"{API}/users/me/minecraft/{_uuid('Zed')}"
    assert (await client.patch(shown, json={"show_on_profile": False})).status_code == 200
    assert await player_of("alex") == "Steve"
    assert set(await search("al")) == {"Alex", "Steve"}
    alex.profile_visibility = "private"
    await db.commit()
    assert await player_of("alex") == "Alex" and await search("al") == ["Alex"]
    assert (await client.get(f"{API}/minecraft/servers/other/users/alex")).status_code == 404


def _seen(name: str, at: datetime, **stats) -> dict:
    return _player(name, **stats) | {"last_seen": at.isoformat()}


async def _board(client, board: str = "playtime", **params) -> dict:
    url = f"{API}/minecraft/servers/hungersmp/leaderboards/{board}"
    response = await client.get(url, params=params)
    assert response.status_code == 200, response.text
    return response.json()


def _values(board: dict) -> dict[str, int]:
    return {entry["player"]["name"]: entry["value"] for entry in board["entries"]}


def test_boards_of_a_group_are_together() -> None:
    groups = [board.group for board in rankings.BOARDS.values()]
    changes = [name for name, before in zip(groups, ["", *groups], strict=False) if name != before]
    assert all(groups) and len(changes) == len(set(changes))


@pytest.mark.asyncio
async def test_the_first_few_of_every_board(client, db, server) -> None:
    url = f"{API}/minecraft/servers/hungersmp/leaderboards"
    names = ("Ann", "Bea", "Cat", "Dan")
    await _report(client, *(_player(n, deaths=7, xp_centilevels=4000) for n in names))
    await _report(client, _player("Ann", deaths=9, xp_centilevels=5000), _player("Hid", deaths=99))
    await db.execute(
        update(MinecraftPlayer).where(MinecraftPlayer.name == "Hid").values(hidden=True)
    )
    await db.commit()
    ever = (await client.get(url)).json()
    assert ever["period"] is None
    assert [item["board"]["key"] for item in ever["boards"]] == list(rankings.BOARDS)
    # Each says what the board itself says, also when more people tie than fit.
    for item in ever["boards"]:
        alone = await _board(client, item["board"]["key"], limit=3)
        assert item == {"board": alone["board"], "entries": alone["entries"]}
    deaths = next(item for item in ever["boards"] if item["board"]["key"] == "deaths")
    assert [entry["rank"] for entry in deaths["entries"]] == [1, 2, 2]

    week = (await client.get(url, params={"period": "week"})).json()
    found = {item["board"]["key"]: _values(item) for item in week["boards"]}
    assert week["period"]["kind"] == "week"
    assert found["deaths"] == {"Ann": 2} and found["playtime"] == {}
    assert found["xp"]["Ann"] == 5000  # right now is right now
    assert (await client.get(url, params={"period": "year"})).status_code == 422
    assert (await client.get(f"{API}/minecraft/servers/nope/leaderboards")).status_code == 404


def test_weeks_start_on_monday_and_months_on_the_first() -> None:
    week = rankings.period("week", date(2026, 12, 27))  # a Sunday
    assert (week.start, week.end) == (date(2026, 12, 21), date(2026, 12, 27))
    assert (week.before, week.after) == (date(2026, 12, 20), date(2026, 12, 28))
    assert rankings.period("week", week.after).start == week.after
    month = rankings.period("month", date(2028, 2, 10))
    assert (month.start, month.end) == (date(2028, 2, 1), date(2028, 2, 29))
    assert rankings.period("month", date(2026, 12, 31)).after == date(2027, 1, 1)


@pytest.mark.asyncio
async def test_weekly_and_monthly_leaderboards_count_what_was_added(client, db, server) -> None:
    last_week = NOW - timedelta(days=7)
    # Years on the server before the platform knew them: in the totals, not in any week.
    veteran = _seen("Vet", last_week, play_seconds=900 * HOUR, deaths=50)
    await _report(client, veteran | {"first_seen": (NOW - timedelta(days=700)).isoformat()})
    await _report(client, _seen("Ann", last_week, play_seconds=100 * HOUR))
    for period in ("week", "month"):
        assert (await _board(client, period=period))["entries"] == []

    await _report(client, _seen("Ann", last_week, play_seconds=105 * HOUR))
    await _report(client, _seen("Vet", last_week, play_seconds=902 * HOUR, deaths=51))
    await _report(client, _player("Vet", play_seconds=903 * HOUR, deaths=51))
    # Reported twice, as after a lost answer: it counts once.
    await _report(client, _player("Vet", play_seconds=903 * HOUR, deaths=51))

    now = await _board(client, period="week")
    assert _values(now) == {"Vet": HOUR} and now["total"] == 1
    this_week = rankings.period("week", NOW.date())
    assert now["period"]["start"] == this_week.start.isoformat()
    assert now["period"]["next"] is None
    before = await _board(client, period="week", date=now["period"]["previous"])
    assert _values(before) == {"Ann": 5 * HOUR, "Vet": 2 * HOUR}
    assert [entry["rank"] for entry in before["entries"]] == [1, 2]
    assert before["period"]["next"] == this_week.start.isoformat()
    assert before["period"]["previous"] is None  # nothing was counted by day before that
    assert _values(await _board(client, "deaths", period="week")) == {}
    # All time doesn't care when it was, and has no dates.
    ever = await _board(client)
    assert _values(ever) == {"Vet": 903 * HOUR, "Ann": 105 * HOUR} and ever["period"] is None

    page = (await client.get(f"{API}/minecraft/servers/hungersmp/players/Vet")).json()
    playtime = next(stat for stat in page["stats"] if stat["key"] == "playtime")
    assert (playtime["value"], playtime["this_week"]) == (903 * HOUR, HOUR)


@pytest.mark.asyncio
async def test_ties_share_a_place_in_a_week_too(client, db, server) -> None:
    names = ("Ann", "Bob", "Cat")
    await _report(client, *(_player(name) for name in names))
    kills = {"Ann": 3, "Bob": 3, "Cat": 1}
    await _report(client, *(_player(name, mob_kills=n) for name, n in kills.items()))
    board = await _board(client, "mob-kills", period="month")
    assert sorted(entry["rank"] for entry in board["entries"]) == [1, 1, 3]
    second = await _board(client, "mob-kills", period="month", limit=1, offset=1)
    assert second["entries"][0]["rank"] == 1 and second["total"] == 3


@pytest.mark.asyncio
async def test_a_new_player_counts_from_the_first_minute(client, db, server) -> None:
    joined = {"first_seen": (NOW - timedelta(minutes=20)).isoformat()}
    await _report(client, _player("New", play_seconds=1100, blocks_mined=40) | joined)
    assert _values(await _board(client, "blocks-mined", period="week")) == {"New": 40}
    # Files copied to a new machine look new; hours played there can't be from today.
    await _report(client, _player("Moved", play_seconds=500 * HOUR, blocks_mined=9000) | joined)
    assert "Moved" not in _values(await _board(client, "blocks-mined", period="week"))


@pytest.mark.asyncio
async def test_what_cannot_be_dated_only_counts_toward_the_totals(client, db, server) -> None:
    await _report(client, _player("Steve", play_seconds=10 * HOUR))
    # The mod was gone for a month.
    await _report(client, _player("Steve", play_seconds=60 * HOUR, deaths=900))
    assert (await _board(client, period="week"))["entries"] == []
    # The world started over, then went on.
    await _report(client, _player("Steve", play_seconds=HOUR, deaths=0))
    assert (await _board(client, period="week"))["entries"] == []
    await _report(client, _player("Steve", play_seconds=3 * HOUR, deaths=2))
    assert _values(await _board(client, period="week")) == {"Steve": 2 * HOUR}
    assert _values(await _board(client, "deaths", period="week")) == {"Steve": 2}


@pytest.mark.asyncio
async def test_odd_dates_are_handled(client, db, server) -> None:
    url = f"{API}/minecraft/servers/hungersmp/leaderboards/playtime"
    ahead = await _board(client, period="month", date="2999-01-01")
    assert ahead["period"]["start"] == rankings.period("month", rankings.today()).start.isoformat()
    for params in (
        {"period": "week", "date": "0001-01-01"},
        {"period": "week", "date": "yesterday"},
        {"period": "year"},
    ):
        assert (await client.get(url, params=params)).status_code == 422, params


# Milestones ----------------------------------------------------------------------------------


def test_milestones_go_up_and_read_well() -> None:
    assert milestones.MILESTONES.keys() == rankings.TOTALS.keys()
    for steps in milestones.MILESTONES.values():
        assert [m.value for m in steps] == sorted({m.value for m in steps})
    titles = {m.title for steps in milestones.MILESTONES.values() for m in steps}
    assert {"100 hours played", "1,000 mob kills", "100 km travelled", "10 deaths"} <= titles


@pytest.mark.asyncio
async def test_reaching_a_milestone_is_announced_once(client, db, server) -> None:
    # Reached before anyone was counting: not news.
    first = await _report(client, _player("Steve", play_seconds=99 * HOUR, mob_kills=150))
    assert first["milestones"] == []
    steve = await make_user(db, "steve")
    await sign_in(client, db, steve)
    await _link(client)

    passed = _player("Steve", play_seconds=100 * HOUR, mob_kills=5500)
    news = (await _report(client, passed))["milestones"]
    page_url = "https://hungersmp.com/player/Steve"
    assert news == [
        {"uuid": _uuid("Steve"), "name": "Steve", "title": title, "url": page_url}
        for title in ("100 hours played", "5,000 mob kills")  # only the highest of each kind
    ]
    assert (await _report(client, passed))["milestones"] == []
    inbox = list(await db.scalars(select(Notification).order_by(Notification.title)))
    assert [item.title for item in inbox] == [
        "Steve reached 100 hours played",
        "Steve reached 5,000 mob kills",
    ]
    assert inbox[0].url == page_url and inbox[0].user_id == steve.id

    page = (await client.get(f"{API}/minecraft/servers/hungersmp/players/Steve")).json()
    have = {m["title"]: m["reached_at"] for m in page["milestones"] if m["reached"]}
    assert have["50 hours played"] is None and have["100 mob kills"] is None
    assert have["100 hours played"] and have["1,000 mob kills"]
    assert "250 hours played" not in have and len(page["milestones"]) == sum(
        len(steps) for steps in milestones.MILESTONES.values()
    )
    recent = (await client.get(f"{API}/minecraft/servers/hungersmp/milestones")).json()
    assert {item["title"] for item in recent} == {
        "100 hours played",
        "1,000 mob kills",
        "5,000 mob kills",
    }
    profile = (await client.get(f"{API}/public/users/steve")).json()
    assert profile["minecraft"][0]["milestones"] == ["100 hours played", "5,000 mob kills"]

    # A new world: they're kept, and passing them again is not news.
    await _report(client, _player("Steve", play_seconds=95 * HOUR))
    assert (await _report(client, _player("Steve", play_seconds=101 * HOUR)))["milestones"] == []
    page = (await client.get(f"{API}/minecraft/servers/hungersmp/players/Steve")).json()
    assert next(m for m in page["milestones"] if m["title"] == "5,000 mob kills")["reached"]


@pytest.mark.asyncio
async def test_totals_from_before_milestones_existed_still_count(client, db, server) -> None:
    await _report(client, _player("Steve", play_seconds=60 * HOUR))
    await db.execute(delete(MinecraftMilestone))
    await db.commit()
    url = f"{API}/minecraft/servers/hungersmp/players/Steve"
    have = [m["title"] for m in (await client.get(url)).json()["milestones"] if m["reached"]]
    assert have == ["10 hours played", "50 hours played"]
    assert (await _report(client, _player("Steve", play_seconds=61 * HOUR)))["milestones"] == []


@pytest.mark.asyncio
async def test_a_total_the_mod_starts_to_send_is_from_the_past(client, db, server) -> None:
    async def trades(period: str) -> dict:
        return _values(await _board(client, "villager-trades", period=period))

    url = f"{API}/minecraft/servers/hungersmp/players/Steve"
    # A mod from before 1.2.0 doesn't know.
    await _report(client, _player("Steve"))
    stats = {stat["key"]: stat for stat in (await client.get(url)).json()["stats"]}
    assert stats["villager-trades"]["value"] == 0 and stats["villager-trades"]["rank"] is None
    assert await trades("all") == {}

    # After the update: years of trading, none of it from today.
    first = await _report(client, _player("Steve", villager_trades=4990))
    assert first["milestones"] == []
    assert await trades("all") == {"Steve": 4990} and await trades("week") == {}

    news = await _report(client, _player("Steve", villager_trades=5002))
    assert [m["title"] for m in news["milestones"]] == ["5,000 villager trades"]
    assert await trades("week") == {"Steve": 12}

    # Back to the old mod: what is known stays.
    await _report(client, _player("Steve"))
    assert await trades("all") == {"Steve": 5002}

    # Somebody who just joined has no past.
    joined = {"first_seen": (NOW - timedelta(minutes=20)).isoformat()}
    await _report(client, _player("New", play_seconds=1100, villager_trades=7) | joined)
    assert await trades("week") == {"Steve": 12, "New": 7}


@pytest.mark.asyncio
async def test_current_xp_ranks_the_levels_players_have_now(client, db, server) -> None:
    base = f"{API}/minecraft/servers/hungersmp"

    async def xp_of(name: str) -> dict | None:
        stats = (await client.get(f"{base}/players/{name}")).json()["stats"]
        return next((stat for stat in stats if stat["key"] == "xp"), None)

    # A mod from before 1.3.0 doesn't know.
    await _report(client, _player("Steve"))
    assert await xp_of("Steve") is None
    assert (await _board(client, "xp"))["entries"] == []

    levels = {"Steve": 3461, "Alex": 12_005, "Exactly": 3000, "Almost": 2999, "None": 0}
    await _report(client, *(_player(name, xp_centilevels=xp) for name, xp in levels.items()))
    board = await _board(client, "xp")
    assert board["board"] == {
        "key": "xp",
        "label": "Current XP",
        "unit": "levels",
        "group": "Activity",
        "current": True,
        "minimum": 3000,
    }
    assert _values(board) == {"Alex": 12_005, "Steve": 3461, "Exactly": 3000}
    assert board["total"] == 3 and [e["rank"] for e in board["entries"]] == [1, 2, 3]
    steve, almost = await xp_of("Steve"), await xp_of("Almost")
    assert (steve["value"], steve["rank"], steve["this_week"]) == (3461, 2, 0)
    assert (almost["value"], almost["rank"]) == (2999, None)

    # Gaining levels counts toward no week, and there is none to ask for.
    more = await _report(client, _player("Steve", play_seconds=2 * HOUR, xp_centilevels=13_000))
    assert more["milestones"] == []
    week = await _board(client, "xp", period="week", date="2026-12-01")
    assert week["period"] is None and next(iter(_values(week))) == "Steve"
    await winners.settle(db, NOW + timedelta(days=40))
    assert set(await db.scalars(select(MinecraftWin.board))) == {"playtime"}

    # They died.
    await _report(client, _player("Steve", play_seconds=2 * HOUR, xp_centilevels=0))
    assert _values(await _board(client, "xp")) == {"Alex": 12_005, "Exactly": 3000}


@pytest.mark.asyncio
async def test_hiding_erases_days_and_milestones(client, db, server) -> None:
    await _report(client, _player("Steve"))
    await _report(client, _player("Steve", play_seconds=11 * HOUR))
    assert _values(await _board(client, period="week")) == {"Steve": 10 * HOUR}
    url = f"{API}/minecraft/bridge/players/{_uuid('Steve')}/privacy"
    await client.put(url, json={"name": "Steve", "hidden": True}, headers=MOD)
    for model in (MinecraftStats, MinecraftDay, MinecraftMilestone):
        assert (await db.scalars(select(model))).all() == [], model
    assert (await client.get(f"{API}/minecraft/servers/hungersmp/milestones")).json() == []


@pytest.mark.asyncio
async def test_what_is_left_of_a_hidden_player_is_never_shown(client, db, server) -> None:
    await _report(client, _player("Steve"), _player("Other"))
    await _report(client, _player("Steve", play_seconds=11 * HOUR))
    db.add(
        MinecraftWin(
            server_id=server.id,
            player_uuid=_uuid("Steve"),
            board="playtime",
            kind="week",
            start=date(2026, 11, 30),
            value=HOUR,
        )
    )
    await db.execute(update(MinecraftPlayer).values(hidden=True, shown_at=None))
    await db.commit()
    base = f"{API}/minecraft/servers/hungersmp"
    assert (await _board(client))["entries"] == []
    assert (await _board(client, period="week"))["entries"] == []
    assert (await client.get(f"{base}/players", params={"q": "Steve"})).json() == []
    assert (await client.get(f"{base}/milestones")).json() == []
    assert await _winners(client) == []
    assert (await client.get(f"{base}/players/Steve")).status_code == 404


# Past winners --------------------------------------------------------------------------------

MONDAY = date(2026, 11, 30)


def _at(day: date, hour: int = 12) -> datetime:
    return datetime(day.year, day.month, day.day, hour, tzinfo=UTC)


async def _played(db, server, day: date, **hours: int) -> None:
    for name, amount in hours.items():
        player = await players.remember_player(db, _uuid(name), name)
        db.add(
            MinecraftDay(
                server_id=server.id, day=day, player_uuid=player.uuid, play_seconds=amount * HOUR
            )
        )
        if await db.get(MinecraftStats, (server.id, player.uuid)) is None:
            db.add(
                MinecraftStats(
                    server_id=server.id,
                    player_uuid=player.uuid,
                    play_seconds=100 * HOUR,
                    first_seen=_at(day),
                    last_seen=_at(day),
                )
            )
    await db.commit()


async def _winners(client, board: str = "playtime", **params) -> list[tuple[str, str, int]]:
    url = f"{API}/minecraft/servers/hungersmp/winners/{board}"
    response = await client.get(url, params=params)
    assert response.status_code == 200, response.text
    return [(row["start"], row["player"]["name"], row["value"] // HOUR) for row in response.json()]


async def _titles(client, username: str) -> list[str]:
    [shown] = (await client.get(f"{API}/public/users/{username}")).json()["minecraft"]
    return shown["titles"]


@pytest.mark.asyncio
async def test_a_week_is_won_once_it_is_over(client, db, server) -> None:
    ann = await make_user(db, "ann")
    await sign_in(client, db, ann)
    await _link(client, "Ann")
    await db.execute(delete(Notification))
    await _played(db, server, MONDAY, Ann=3, Bob=5)
    await _played(db, server, MONDAY + timedelta(days=6), Ann=3)
    monday_after = MONDAY + timedelta(days=7)
    # Not on the last day, nor in the night after it: late reports still come in.
    for now in (_at(MONDAY + timedelta(days=6), 23), _at(monday_after, 5)):
        await winners.settle(db, now)
        assert await _winners(client) == []
    for _ in range(2):
        await winners.settle(db, _at(monday_after, 6))
        assert await _winners(client) == [("2026-11-30", "Ann", 6)]
    [told] = await db.scalars(select(Notification))
    assert (told.user_id, told.title) == (ann.id, "Ann won the week")
    assert told.body == "First on Hunger SMP, November 30 to December 6: Time played."
    assert told.url == "https://hungersmp.com/player/Ann"
    # Days that are missing (the API was off) don't lose a week, and an empty one has no winner.
    await _played(db, server, MONDAY + timedelta(days=21), Bob=2)
    await winners.settle(db, _at(MONDAY + timedelta(days=36)))
    assert await _winners(client) == [("2026-12-21", "Bob", 2), ("2026-11-30", "Ann", 6)]
    assert await _winners(client, limit=1) == [("2026-12-21", "Bob", 2)]
    assert await _winners(client, period="month") == [
        ("2026-12-01", "Ann", 3),
        ("2026-11-01", "Bob", 5),
    ]
    assert await _winners(client, "deaths") == []


@pytest.mark.asyncio
async def test_a_tie_has_several_winners(client, db, server) -> None:
    await _played(db, server, MONDAY, Bob=4, Ann=4, Cat=3)
    await winners.settle(db, _at(MONDAY + timedelta(days=8)))
    assert await _winners(client) == [("2026-11-30", "Ann", 4), ("2026-11-30", "Bob", 4)]


@pytest.mark.asyncio
async def test_wins_are_on_the_player_page_and_profile(client, db, server) -> None:
    ann = await make_user(db, "ann")
    await sign_in(client, db, ann)
    await _link(client, "Ann")
    for week in range(5):
        await _played(db, server, MONDAY + timedelta(days=7 * week), Ann=3, Bob=1)
    await winners.settle(db, _at(date(2027, 1, 4)))
    page = (await client.get(f"{API}/minecraft/servers/hungersmp/players/Ann")).json()
    assert page["wins"] == [
        {
            "board": "playtime",
            "label": "Time played",
            "weeks": 5,
            "months": 2,
            "kind": "week",
            "start": "2026-12-28",
            "end": "2027-01-03",
        }
    ]
    assert (await client.get(f"{API}/minecraft/servers/hungersmp/players/Bob")).json()["wins"] == []
    assert await _titles(client, "ann") == ["week", "month"]
    [player] = (await collect(db, ann))[0]["minecraft"]
    assert len(player["wins"]) == 7 and player["wins"][0]["value"] == 3 * HOUR


@pytest.mark.asyncio
async def test_a_title_lasts_until_the_next_winner(client, db, server) -> None:
    for name in ("Ann", "Bob"):
        user = await make_user(db, name.lower())
        player = await players.remember_player(db, _uuid(name), name)
        player.user_id, player.linked_at = user.id, _at(MONDAY)
    second = MONDAY + timedelta(days=7)
    await _played(db, server, MONDAY, Ann=5, Bob=1)
    await _played(db, server, second, Ann=1, Bob=5)
    assert await _titles(client, "ann") == []
    await winners.settle(db, _at(second, 6))
    # November 30 is part of that week, and all of November that was counted.
    assert await _titles(client, "ann") == ["week", "month"]
    # Theirs until the next week has a winner, not just until it's over.
    await winners.settle(db, _at(second + timedelta(days=7), 5))
    assert await _titles(client, "ann") == ["week", "month"]
    await winners.settle(db, _at(second + timedelta(days=7), 6))
    assert (await _titles(client, "ann"), await _titles(client, "bob")) == (["month"], ["week"])
    # Nobody played in the third week, so nobody has that title.
    await winners.settle(db, _at(second + timedelta(days=14), 6))
    assert (await _titles(client, "ann"), await _titles(client, "bob")) == (["month"], [])


@pytest.mark.asyncio
async def test_hiding_erases_wins_and_passes_them_to_nobody(client, db, server) -> None:
    await _played(db, server, MONDAY, Steve=9, Bob=1)
    await winners.settle(db, _at(MONDAY + timedelta(days=8)))
    url = f"{API}/minecraft/bridge/players/{_uuid('Steve')}/privacy"
    await client.put(url, json={"name": "Steve", "hidden": True}, headers=MOD)
    await winners.settle(db, _at(MONDAY + timedelta(days=9)))
    assert (await db.scalars(select(MinecraftWin))).all() == []


@pytest.mark.asyncio
async def test_details_are_kept_small(client, db, server) -> None:
    mined = {f"minecraft:block_{n}": n for n in range(1, 30)}
    assert (await _report(client, _player("Steve", jumps=7, top_mined=mined)))["accepted"] == 0
    few = {"minecraft:stone": 500, "minecraft:dirt": 20}
    await _report(client, _player("Steve", jumps=7, top_mined=few))
    page = (await client.get(f"{API}/minecraft/servers/hungersmp/players/Steve")).json()
    assert page["jumps"] == 7
    assert "minecraft:stone" in json.dumps(page["top_mined"])


# Player counts -------------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_history_and_uptime(client, db, server) -> None:
    minute = monitor.current_minute() // 60 * 60 - 60  # the hour before this one
    counts = [0, 4, 8, None, 6, 6]  # None: down
    for position, count in enumerate(counts):
        db.add(
            MinecraftSample(
                server_id=server.id,
                minute=minute + position * 5,
                online=count is not None,
                players=count or 0,
                max_players=50,
            )
        )
    await db.commit()
    url = f"{API}/minecraft/servers/hungersmp/history"
    week = (await client.get(url, params={"range": "7d"})).json()
    assert week["bucket_minutes"] == 60 and len(week["points"]) == 1
    [point] = week["points"]
    assert point["average"] == 4.8 and point["peak"] == 8
    assert point["uptime"] == round(5 / 6, 4) and week["uptime"] == pytest.approx(5 / 6)
    assert week["peak"] == 8 and week["average"] == 4.8
    assert datetime.fromisoformat(week["peak_at"]) == monitor.at_minute(minute + 10)
    day = (await client.get(url, params={"range": "24h"})).json()
    assert len(day["points"]) == 3
    assert (await client.get(url, params={"range": "2w"})).status_code == 422


@pytest.mark.asyncio
async def test_no_history_yet(client, db, server) -> None:
    empty = (await client.get(f"{API}/minecraft/servers/hungersmp/history")).json()
    assert empty["points"] == [] and empty["uptime"] is None and empty["peak"] is None


async def _fake_server(status: dict | bytes):
    """A Minecraft server that only answers the server list."""
    seen: list[bytes] = []

    async def answer(reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
        length = await ping._read_varint(reader)
        seen.append(await reader.readexactly(length))
        if isinstance(status, bytes):
            writer.write(status)
        else:
            body = json.dumps(status).encode()
            writer.write(ping._packet(b"\x00", ping._varint(len(body)), body))
        await writer.drain()
        writer.close()

    running = await asyncio.start_server(answer, "127.0.0.1", 0)
    return running, running.sockets[0].getsockname()[1], seen


@pytest.mark.asyncio
async def test_ping_reads_the_server_list_entry() -> None:
    entry = {"version": {"name": "Paper 1.21.11"}, "players": {"online": 7, "max": 60}}
    running, port, seen = await _fake_server(entry)
    async with running:
        status = await ping.ping(f"127.0.0.1:{port}")
    assert (status.players, status.max_players, status.version) == (7, 60, "Paper 1.21.11")
    assert b"127.0.0.1" in seen[0] and seen[0].endswith(port.to_bytes(2, "big") + b"\x01")


@pytest.mark.asyncio
@pytest.mark.parametrize("reply", [b"", b"HTTP/1.1 400 Bad Request\r\n\r\n", b"\xff" * 20])
async def test_ping_survives_other_programs(reply: bytes) -> None:
    running, port, _ = await _fake_server(reply)
    async with running:
        with pytest.raises(ping.PingError):
            await ping.ping(f"127.0.0.1:{port}")


@pytest.mark.asyncio
async def test_sampling_prefers_the_mod_and_records_outages(
    client, db, server, sessions, monkeypatch: pytest.MonkeyPatch
) -> None:
    await _report(client, online=12)
    db.add(MinecraftServer(key="other", name="Other", address="127.0.0.1:1"))
    db.add(MinecraftServer(key="paused", name="Paused", address="127.0.0.1:1", monitored=False))
    await db.commit()

    async def no_wait(_seconds: float) -> None:
        return None

    monkeypatch.setattr(monitor.asyncio, "sleep", no_wait)
    assert await monitor.sample_all(sessions) == 2
    await monitor.sample_all(sessions)  # the same five minutes: kept once
    rows = {
        key: (online, count)
        for key, online, count in await db.execute(
            select(MinecraftServer.key, MinecraftSample.online, MinecraftSample.players).join(
                MinecraftSample, MinecraftSample.server_id == MinecraftServer.id
            )
        )
    }
    assert rows == {"hungersmp": (True, 12), "other": (False, 0)}
    status = (await client.get(f"{API}/minecraft/servers/other")).json()
    assert status["online"] is False


def test_addresses() -> None:
    assert ping.split_address("mc.example.com") == ("mc.example.com", None)
    assert ping.split_address("mc.example.com:25570") == ("mc.example.com", 25570)
    assert ping._varint(-1) == b"\xff\xff\xff\xff\x0f"


def test_skins_come_from_mojang_only() -> None:
    def profile(url: str) -> dict:
        value = json.dumps({"textures": {"SKIN": {"url": url}}}).encode()
        return {"properties": [{"name": "textures", "value": base64.b64encode(value).decode()}]}

    skin = "a" * 64
    assert skins.skin_of(profile(f"http://textures.minecraft.net/texture/{skin}")) == skin
    assert skins.skin_of(profile(f"https://evil.example/texture/{skin}")) is None
    assert skins.skin_of({"properties": []}) is None and skins.skin_of(None) is None


@pytest.mark.asyncio
async def test_maintenance_clears_what_is_old(db, server, sessions) -> None:
    day = monitor.MINUTES_PER_DAY
    for minute in (monitor.current_minute(), monitor.current_minute() - 401 * day):
        db.add(MinecraftSample(server_id=server.id, minute=minute, online=True, players=1))
    player = await players.remember_player(db, _uuid("Steve"), "Steve")
    for age in (0, 401):
        on = rankings.today() - timedelta(days=age)
        db.add(MinecraftDay(server_id=server.id, day=on, player_uuid=player.uuid, deaths=1))
    await players.issue_code(db, server, player)
    await db.execute(update(MinecraftLinkCode).values(expires_at=NOW - timedelta(days=2)))
    await db.commit()
    await maintenance.purge(sessions)
    assert len((await db.scalars(select(MinecraftSample))).all()) == 1
    assert (await db.scalars(select(MinecraftLinkCode))).all() == []
    assert [row.day for row in await db.scalars(select(MinecraftDay))] == [rankings.today()]


# The Discord bot -----------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_the_bot_gets_the_discord_accounts_of_linked_players(client, db, server) -> None:
    token = players.new_bot_token()
    server.bot_token_hash = hash_token(token)
    await db.commit()
    url = f"{API}/minecraft/bot/links"
    bot = {"Authorization": f"Bearer {token}"}
    status_url = f"{API}/minecraft/servers/hungersmp"
    assert (await client.get(status_url)).json()["discord_role"] is False

    async def linked() -> list[str]:
        response = await client.get(url, headers=bot)
        assert response.status_code == 200, response.text
        assert response.json().keys() == {"server", "discord_ids"}
        return response.json()["discord_ids"]

    for name, discord in (("ann", "111"), ("bob", "222"), ("cat", None)):
        user = await make_user(db, name)
        if discord:
            db.add(Identity(user_id=user.id, provider="discord", provider_subject=discord))
            db.add(Identity(user_id=user.id, provider="github", provider_subject=f"9{discord}"))
        await db.commit()
        await sign_in(client, db, user)
        if name != "bob":  # Bob connected Discord but has no player
            await _link(client, name)
    assert await linked() == ["111"]
    assert (await client.get(status_url)).json()["discord_role"] is True

    # Two players are still one person, and a suspended account loses the role.
    ann = await db.scalar(select(User).where(User.username == "ann"))
    await sign_in(client, db, ann)
    await _link(client, "Second")
    assert await linked() == ["111"]
    ann.is_active = False
    await db.commit()
    assert await linked() == []

    # The mod's token isn't the bot's, and the other way around.
    assert (await client.get(url, headers=MOD)).status_code == 401
    assert (await client.get(url)).status_code == 401
    report = {"online": 0, "max_players": 1, "players": []}
    refused = await client.post(f"{API}/minecraft/bridge/report", json=report, headers=bot)
    assert refused.status_code == 401


@pytest.mark.asyncio
async def test_the_bot_reads_leaderboards_of_its_server(client, db, server) -> None:
    token = players.new_bot_token()
    server.bot_token_hash = hash_token(token)
    db.add(MinecraftServer(key="other", name="Other"))
    await db.commit()
    await _report(client, _player("Steve"), _player("Ann_B", play_seconds=2 * HOUR))
    await _report(client, _player("Steve", play_seconds=4 * HOUR))
    url = f"{API}/minecraft/bot/leaderboards/playtime"
    bot = {"Authorization": f"Bearer {token}"}
    top = (await client.get(url, headers=bot)).json()
    assert (top["server"], top["total"], top["period"]) == ("Hunger SMP", 2, None)
    assert top["url"] == "https://hungersmp.com/leaderboards?board=playtime&period=all"
    assert top["entries"] == [
        {
            "rank": 1,
            "name": "Steve",
            "value": 4 * HOUR,
            "url": "https://hungersmp.com/player/Steve",
        },
        {
            "rank": 2,
            "name": "Ann_B",
            "value": 2 * HOUR,
            "url": "https://hungersmp.com/player/Ann_B",
        },
    ]
    week = (await client.get(url, params={"period": "week", "limit": 1}, headers=bot)).json()
    assert [entry["value"] for entry in week["entries"]] == [3 * HOUR]
    assert week["period"]["kind"] == "week" and week["total"] == 1
    # Reading them doesn't mean that the bot gives the role.
    status = (await client.get(f"{API}/minecraft/servers/hungersmp")).json()
    assert status["discord_role"] is False
    for headers in ({}, MOD):
        assert (await client.get(url, headers=headers)).status_code == 401
    nothing = await client.get(f"{API}/minecraft/bot/leaderboards/nothing", headers=bot)
    assert nothing.status_code == 404


# Admin ---------------------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_managing_servers(client, db) -> None:
    helper = await make_user(db, "helper", "admin.access")
    await sign_in(client, db, helper, sudo=True, app="admin")
    url = f"{API}/admin/minecraft/servers"
    assert (await client.get(url)).status_code == 403
    admin = await make_user(db, "admin", "admin.access", "admin.minecraft.manage")
    await sign_in(client, db, admin, sudo=True, app="admin")
    body = {"key": "creative", "name": "Creative", "address": "play.example.com:25570"}
    created = await client.post(url, json=body)
    assert created.status_code == 201, created.text
    server_id = created.json()["id"]
    assert created.json()["has_token"] is False
    assert (await client.post(url, json=body)).status_code == 409
    for address in ("http://x", "a b", "host:port", "-x"):
        assert (
            await client.put(f"{url}/{server_id}", json={"name": "C", "address": address})
        ).status_code == 422
    changed = await client.put(
        f"{url}/{server_id}", json={"name": "Build", "address": " ", "monitored": False}
    )
    assert changed.json()["name"] == "Build" and changed.json()["address"] is None

    first = (await client.post(f"{url}/{server_id}/token")).json()["token"]
    second = (await client.post(f"{url}/{server_id}/token")).json()["token"]
    report = {"online": 0, "max_players": 1, "players": []}
    bridge = f"{API}/minecraft/bridge/report"

    async def works(token: str) -> bool:
        headers = {"Authorization": f"Bearer {token}"}
        return (await client.post(bridge, json=report, headers=headers)).status_code == 200

    assert not await works(first) and await works(second)
    [listed] = (await client.get(url)).json()
    assert listed["has_token"] is True and second not in json.dumps(listed)
    assert (await client.delete(f"{url}/{server_id}/token")).status_code == 204
    assert not await works(second)

    # The Discord bot's token is separate.
    links = f"{API}/minecraft/bot/links"
    old = (await client.post(f"{url}/{server_id}/bot-token")).json()["token"]
    new = (await client.post(f"{url}/{server_id}/bot-token")).json()["token"]
    assert (await client.get(links, headers={"Authorization": f"Bearer {old}"})).status_code == 401
    assert (await client.get(links, headers={"Authorization": f"Bearer {new}"})).status_code == 200
    [listed] = (await client.get(url)).json()
    assert listed["has_bot_token"] is True and listed["bot_seen_at"] is not None
    assert new not in json.dumps(listed)
    assert (await client.delete(f"{url}/{server_id}/bot-token")).status_code == 204
    assert (await client.get(links, headers={"Authorization": f"Bearer {new}"})).status_code == 401
    [listed] = (await client.get(url)).json()
    assert listed["has_bot_token"] is False and listed["bot_seen_at"] is None

    assert (await client.delete(f"{url}/{server_id}")).status_code == 204
    assert (await client.get(url)).json() == []

    await sign_in(client, db, admin, app="admin")
    assert (await client.post(url, json=body)).json()["code"] == "sudo_required"
