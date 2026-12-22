"""Minecraft: the mod's API, linking players, rankings, and player counts over time."""

from __future__ import annotations

import asyncio
import base64
import json
import re
import uuid
from datetime import UTC, datetime, timedelta

import pytest
import pytest_asyncio
from sqlalchemy import select, update

from app.core.security import hash_token
from app.db.models import (
    AuditEvent,
    MinecraftLinkCode,
    MinecraftPlayer,
    MinecraftSample,
    MinecraftServer,
    MinecraftStats,
    Notification,
)
from app.services import maintenance
from app.services.account_deletion import delete_account, deletion_plan
from app.services.data_export import collect
from app.services.minecraft import monitor, ping, players, skins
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
    assert await _report(client) == {"server": "Hunger SMP", "accepted": 0}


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
    ],
)
async def test_nonsense_from_a_mod_is_refused(client, db, server, bad: dict) -> None:
    await _report(client, _player("Steve") | bad, status=422)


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
    assert shown["url"] == "https://hungersmp.com/players/Steve"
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
    assert (await _report(client, _player("Steve")))["accepted"] == 1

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
async def test_details_are_kept_small(client, db, server) -> None:
    mined = {f"minecraft:block_{n}": n for n in range(1, 30)}
    await _report(client, _player("Steve", jumps=7, top_mined=mined), status=422)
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
    await players.issue_code(db, server, player)
    await db.execute(update(MinecraftLinkCode).values(expires_at=NOW - timedelta(days=2)))
    await db.commit()
    await maintenance.purge(sessions)
    assert len((await db.scalars(select(MinecraftSample))).all()) == 1
    assert (await db.scalars(select(MinecraftLinkCode))).all() == []


# Admin ---------------------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_managing_servers(client, db) -> None:
    helper = await make_user(db, "helper", "admin.access")
    await sign_in(client, db, helper, sudo=True)
    url = f"{API}/admin/minecraft/servers"
    assert (await client.get(url)).status_code == 403
    admin = await make_user(db, "admin", "admin.access", "admin.minecraft.manage")
    await sign_in(client, db, admin, sudo=True)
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
    assert (await client.delete(f"{url}/{server_id}")).status_code == 204
    assert (await client.get(url)).json() == []

    await sign_in(client, db, admin)
    assert (await client.post(url, json=body)).json()["code"] == "sudo_required"
