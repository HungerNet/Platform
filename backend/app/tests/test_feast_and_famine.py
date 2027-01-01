"""Feast & Famine: what a server sends, and what its site, the admin app and the bot get."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest
import pytest_asyncio
from sqlalchemy import select, update

from app.core.security import hash_token
from app.db.models import FeastAndFamineEvent, FeastAndFamineReport, MinecraftServer
from app.services.minecraft import players
from app.tests.helpers import make_user, sign_in

API = "/api/v1"
ADMIN = f"{API}/admin/minecraft/servers"
BRIDGE = f"{API}/minecraft/bridge/feast-and-famine"
BOT = f"{API}/minecraft/bot/feast-and-famine"
PUBLIC = f"{API}/minecraft/servers/hungersmp/feast-and-famine"

RANGE = {"min": 240, "typical": 360, "max": 540}


def _snapshot(**changes) -> dict:
    """The shape of the mod's ``WorldSnapshot``."""
    return {
        "format": 1,
        "mod_version": "1.0-dev.10",
        "minecraft_version": "26.4",
        "platform": "paper",
        "states": [{"id": "balance", "name": "Balance"}, {"id": "blight", "name": "Blight"}],
        "timings": {
            "states": [
                {
                    "id": "balance",
                    "average_seconds": 10800,
                    "reconsiders": {"min": 900, "typical": 1200, "max": 1500},
                    "tiers": [
                        {"name": "Settled", "from_seconds": 0},
                        {"name": "Restless", "from_seconds": 3840},
                    ],
                },
                {"id": "blight", "average_seconds": None, "reconsiders": None, "tiers": []},
            ],
            "blights_per_day": 1,
            "warning": {"min": 45, "typical": 60, "max": 90},
            "champion": {"appears_after": RANGE, "warning_seconds": 120},
            "surge": {
                "states": ["blight"],
                "quiet_seconds": 300,
                "duration": RANGE,
                "cooldown_seconds": 1200,
            },
            "endless_night": True,
        },
        "drops": {
            "states": [
                {
                    "id": "blight",
                    "rare_multiplier": 2.5,
                    "bonus_chance": 0.03,
                    "blighted": 0.12,
                    "illusioners": 0.02,
                }
            ],
            "surge": {"rare_multiplier": 1.4, "bonus_multiplier": 1.5, "blighted_multiplier": 2},
            "blighted_bonus_multiplier": 4,
            "pool": [
                {
                    "item": {
                        "id": "minecraft:book",
                        "min": 1,
                        "max": 1,
                        "name": None,
                        "enchantments": {},
                        "min_levels": 15,
                        "max_levels": 25,
                        "worn": False,
                        "reach": 0,
                    },
                    "weight": 10,
                    "from_state": "famine_2",
                }
            ],
            "golden_apple_chance": 0.1,
            "champion_chance": 0.75,
            "champions": [
                {
                    "id": "starved",
                    "name": "The Starved",
                    "color": "red",
                    "weight": 1,
                    "weapons": [
                        {
                            "id": "minecraft:iron_sword",
                            "name": "Famine's Fang",
                            "enchantments": {"sharpness": 6},
                            "weight": 1,
                            "locked": True,
                            "merges": {"sharpness": 7},
                            "lightning": False,
                        }
                    ],
                    "weapon_chance": 0.5,
                }
            ],
            "hunt": {
                "max_champions": 3,
                "kills": 12,
                "kills_per_player": 6,
                "stronger": 0.25,
                "weapon_chance": 0.5,
                "more_rolls": 2,
            },
            "champion_rolls": 4,
            "champion_pool": [],
            "bounties": [
                {
                    "id": "unbroken",
                    "name": "Unbroken",
                    "description": "",
                    "rewards": [],
                    "rotates": True,
                }
            ],
            "bounty_rotation": 3,
            "special_food": {"name": "Grave Bread", "chance": 0.12, "relief_seconds": 180},
            "farming": {"window_seconds": 600, "full_kills": 25, "no_kills": 60},
        },
        "creatures": {
            "blighted": {
                "scale": 1.1,
                "follow_range": 64,
                "mobs": [
                    {
                        "id": "minecraft:witch",
                        "health": 1.5,
                        "damage": 1.4,
                        "speed": 1.1,
                        "traits": ["swift", "bulwark"],
                    }
                ],
            },
            "champions": [
                {
                    "id": "starved",
                    "name": "The Starved",
                    "color": "red",
                    "mob": "minecraft:zombie",
                    "health": 80,
                    "health_per_player": 0.3,
                    "damage": 7,
                    "ranged_damage": 7,
                    "speed": 1.15,
                    "knockback_resistance": 0.5,
                    "scale": 1,
                    "follow_range": 64,
                    "totems": 1,
                    "abilities": [
                        {
                            "type": "pull",
                            "settings": {"range": 12, "burst": False, "effect": "minecraft:hunger"},
                        }
                    ],
                    "phases": [{"below": 0.5, "abilities": []}],
                }
            ],
        },
        "world": {
            "state": "balance",
            "tier": "Settled",
            "age_seconds": 120,
            "change_coming": False,
            "surge": False,
            "champions": [],
            "paused": False,
        },
    } | changes


@pytest_asyncio.fixture
async def server(db) -> MinecraftServer:
    row = MinecraftServer(key="hungersmp", name="Hunger SMP")
    db.add(row)
    await db.commit()
    return row


@pytest_asyncio.fixture
async def token(db, server) -> str:
    """Hunger SMP Link's, which sends this too."""
    value = players.new_server_token()
    server.token_hash = hash_token(value)
    await db.commit()
    return value


@pytest_asyncio.fixture
async def bot_token(db, server) -> str:
    value = players.new_bot_token()
    server.bot_token_hash = hash_token(value)
    await db.commit()
    return value


async def _send(client, token: str, status: int = 200, **changes) -> dict:
    response = await client.post(
        BRIDGE, json=_snapshot(**changes), headers={"Authorization": f"Bearer {token}"}
    )
    assert response.status_code == status, response.text
    return response.json()


@pytest.mark.asyncio
async def test_a_server_without_the_mod_shows_nothing(client, server) -> None:
    shown = (await client.get(PUBLIC)).json()
    assert shown["installed"] is False and shown["live"] is False
    assert shown["timings"] is shown["drops"] is shown["world"] is None
    missing = await client.get(f"{API}/minecraft/servers/other/feast-and-famine")
    assert missing.status_code == 404


@pytest.mark.asyncio
async def test_the_site_shows_what_the_server_sent_last(client, token) -> None:
    assert await _send(client, token) == {"server": "Hunger SMP"}
    response = await client.get(PUBLIC)
    assert response.headers["cache-control"] == "public, max-age=15"
    shown, sent = response.json(), _snapshot()
    assert shown["live"] is True and shown["mod_version"] == "1.0-dev.10"
    assert shown["timings"] == sent["timings"]
    assert shown["world"] == sent["world"]
    assert shown["creatures"] == sent["creatures"]
    pull = shown["creatures"]["champions"][0]["abilities"][0]
    assert pull["settings"]["burst"] is False
    assert shown["drops"]["pool"] == sent["drops"]["pool"]
    weapon = shown["drops"]["champions"][0]["weapons"][0]
    assert weapon["name"] == "Famine's Fang"
    assert weapon["locked"] is True and weapon["merges"] == {"sharpness": 7}
    assert "platform" not in shown

    # A reload: the new values replace the old ones, and a part that isn't shared anymore is gone.
    changed = _snapshot()["drops"] | {"golden_apple_chance": 0.25}
    await _send(client, token, drops=changed, timings=None)
    shown = (await client.get(PUBLIC)).json()
    assert shown["drops"]["golden_apple_chance"] == 0.25 and shown["timings"] is None


@pytest.mark.asyncio
async def test_a_server_that_went_quiet_keeps_its_configuration_but_not_its_state(
    client, db, token
) -> None:
    await _send(client, token)
    earlier = datetime.now(UTC) - timedelta(minutes=10)
    await db.execute(update(FeastAndFamineReport).values(reported_at=earlier))
    await db.commit()
    shown = (await client.get(PUBLIC)).json()
    assert shown["installed"] is True and shown["live"] is False and shown["world"] is None
    assert shown["timings"]["blights_per_day"] == 1


@pytest.mark.asyncio
async def test_only_the_server_can_send(client, token, bot_token) -> None:
    for wrong in (players.new_server_token(), "", "hnff_earlier", token[:-1], bot_token):
        headers = {"Authorization": f"Bearer {wrong}"}
        for path, body in ((BRIDGE, _snapshot()), (f"{BRIDGE}/events", {"events": []})):
            assert (await client.post(path, json=body, headers=headers)).status_code == 401, wrong
    assert (await client.get(BOT, headers={"Authorization": f"Bearer {token}"})).status_code == 401


@pytest.mark.asyncio
async def test_what_does_not_fit_is_refused(client, token) -> None:
    for changes in (
        {"format": 2},
        {"world": {"state": "winter"}},
        {"drops": {"golden_apple_chance": 1.5}},
        {"creatures": {"blighted": {"mobs": [{"id": "x"}]}}},
        {"drops": {"pool": [{"item": {"id": "<b>"}, "weight": 1, "from_state": "blight"}]}},
        {"timings": {"warning": {"min": -1, "typical": 1, "max": 1}}},
    ):
        await _send(client, token, status=422, **changes)
    # What it doesn't know is left out; a long name is cut, not refused.
    world = _snapshot()["world"] | {"next_state": "blight", "champions": ["x" * 400]}
    await _send(client, token, world=world, secret="1")
    shown = await client.get(PUBLIC)
    assert "next_state" not in shown.text and "secret" not in shown.text
    assert len(shown.json()["world"]["champions"][0]) == 120
    # Older mods don't say whether the server is paused.
    assert shown.json()["world"]["paused"] is False
    await _send(client, token, world=world | {"paused": True})
    assert (await client.get(PUBLIC)).json()["world"]["paused"] is True


@pytest.mark.asyncio
async def test_a_server_that_lost_the_mod_shows_nothing_again(client, db, token) -> None:
    async def report(**more) -> None:
        response = await client.post(
            f"{API}/minecraft/bridge/report",
            json={"online": 0, "max_players": 1, **more},
            headers={"Authorization": f"Bearer {token}"},
        )
        assert response.status_code == 200, response.text

    await _send(client, token)
    for still_there in ({}, {"feast_and_famine": True}):
        await report(**still_there)
        assert (await client.get(PUBLIC)).json()["installed"] is True
    await report(feast_and_famine=False)
    assert (await client.get(PUBLIC)).json()["installed"] is False
    assert await db.scalar(select(FeastAndFamineReport)) is None


@pytest.mark.asyncio
async def test_the_admin_app_shows_it(client, db, server, token) -> None:
    admin = await make_user(db, "admin", "admin.access", "admin.minecraft.manage")
    await sign_in(client, db, admin, app="admin")
    assert (await client.get(ADMIN)).json()[0]["feast_and_famine"] is None
    await _send(client, token)
    found = (await client.get(ADMIN)).json()[0]["feast_and_famine"]
    assert found["live"] is True and found["mod_version"] == "1.0-dev.10"


def _event(number: int, **more) -> dict:
    return {"event": "faf_state_changed", "event_id": f"e{number}", "world": {"n": number}, **more}


async def _news(client, token: str, *events, status: int = 200) -> None:
    response = await client.post(
        f"{BRIDGE}/events",
        json={"events": list(events)},
        headers={"Authorization": f"Bearer {token}"},
    )
    assert response.status_code == status, response.text


@pytest.mark.asyncio
async def test_the_bot_gets_the_world_and_every_piece_of_news_once(
    client, db, token, bot_token
) -> None:
    async def ask(**params) -> dict:
        response = await client.get(
            BOT, params=params, headers={"Authorization": f"Bearer {bot_token}"}
        )
        assert response.status_code == 200, response.text
        return response.json()

    empty = await ask()
    assert empty == {
        "installed": False,
        "live": False,
        "states": [],
        "world": None,
        "last": 0,
        "events": [],
    }

    await _send(client, token)
    await _news(client, token, _event(1), _event(2))
    # A bot that is new here starts with what happens next.
    first = await ask()
    assert first["installed"] is first["live"] is True and first["events"] == []
    assert first["world"]["state"] == "balance"
    assert first["states"][0] == {"id": "balance", "name": "Balance"}

    # The server didn't get the answer and sends the second one again.
    await _news(client, token, _event(2), _event(3), _event(4), _event(4))
    news = await ask(after=first["last"])
    assert [event["data"]["event_id"] for event in news["events"]] == ["e3", "e4"]
    assert news["events"][0]["data"] == _event(3)
    assert news["events"][0]["at"].endswith(("Z", "+00:00"))
    assert await ask(after=news["last"]) == news | {"events": []}

    # Another server's news is its own.
    other = MinecraftServer(
        key="other",
        name="Other",
        token_hash=hash_token("hnmc_other"),
        bot_token_hash=hash_token("hnmb_other"),
    )
    db.add(other)
    await db.commit()
    await _news(client, "hnmc_other", _event(3))
    assert (await ask(after=news["last"]))["events"] == []

    # News is kept for a day, and what was asked for after that is never a repeat.
    await db.execute(
        update(FeastAndFamineEvent).values(created_at=datetime.now(UTC) - timedelta(days=2))
    )
    await db.commit()
    await _news(client, token, _event(5))
    assert len(list(await db.scalars(select(FeastAndFamineEvent)))) == 1
    late = await ask(after=news["last"])
    assert [event["data"]["event_id"] for event in late["events"]] == ["e5"]


@pytest.mark.asyncio
async def test_news_that_does_not_fit_is_refused(client, token) -> None:
    for event in ({"event": "x"}, {"event": "x", "event_id": ""}, _event(1, text="x" * 20_000)):
        await _news(client, token, event, status=422)
    await _news(client, token, *map(_event, range(51)), status=422)


@pytest.mark.asyncio
async def test_a_bot_far_behind_catches_up_in_order(client, token, bot_token) -> None:
    await _news(client, token, *map(_event, range(50)))
    await _news(client, token, *map(_event, range(50, 80)))
    after, seen = 0, []
    for _ in range(3):
        answer = (
            await client.get(
                BOT, params={"after": after}, headers={"Authorization": f"Bearer {bot_token}"}
            )
        ).json()
        after = answer["last"]
        seen += [event["data"]["world"]["n"] for event in answer["events"]]
    assert seen == list(range(80))


@pytest.mark.asyncio
async def test_deleting_a_server(client, db, server, token) -> None:
    await _send(client, token)
    await _news(client, token, _event(1))
    admin = await make_user(db, "admin", "admin.access", "admin.minecraft.manage")
    await sign_in(client, db, admin, sudo=True, app="admin")
    assert (await client.delete(f"{ADMIN}/{server.id}")).status_code == 204
    assert await db.scalar(select(FeastAndFamineReport)) is None
    assert await db.scalar(select(FeastAndFamineEvent)) is None
