"""Feast & Famine's link: what a server's mod sends, and what its site and the admin app show."""

from __future__ import annotations

import json
from datetime import UTC, datetime, timedelta

import pytest
import pytest_asyncio
from sqlalchemy import select, update

from app.db.models import AuditEvent, FeastAndFamineLink, MinecraftServer
from app.services.minecraft import players
from app.tests.helpers import make_user, sign_in

API = "/api/v1"
ADMIN = f"{API}/admin/minecraft/servers"
BRIDGE = f"{API}/minecraft/bridge/feast-and-famine"
PUBLIC = f"{API}/minecraft/servers/hungersmp/feast-and-famine"

RANGE = {"min": 240, "typical": 360, "max": 540}


def _snapshot(**changes) -> dict:
    """The shape of the mod's ``LinkSnapshot``."""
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
            "champion_rolls": 4,
            "champion_pool": [],
            "bounties": [],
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
async def token(client, db, server) -> str:
    admin = await make_user(db, "admin", "admin.access", "admin.minecraft.manage")
    await sign_in(client, db, admin, sudo=True, app="admin")
    response = await client.post(f"{ADMIN}/{server.id}/feast-and-famine")
    assert response.status_code == 200, response.text
    return response.json()["token"]


async def _send(client, token: str, status: int = 200, **changes) -> dict:
    response = await client.post(
        BRIDGE, json=_snapshot(**changes), headers={"Authorization": f"Bearer {token}"}
    )
    assert response.status_code == status, response.text
    return response.json()


@pytest.mark.asyncio
async def test_a_server_that_is_not_linked_shows_nothing(client, server) -> None:
    shown = (await client.get(PUBLIC)).json()
    assert shown["linked"] is False and shown["live"] is False
    assert shown["timings"] is shown["drops"] is shown["world"] is None
    missing = await client.get(f"{API}/minecraft/servers/other/feast-and-famine")
    assert missing.status_code == 404


@pytest.mark.asyncio
async def test_the_site_shows_what_the_server_sent_last(client, token) -> None:
    waiting = (await client.get(PUBLIC)).json()
    assert waiting["linked"] is True and waiting["live"] is False and waiting["drops"] is None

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
    await db.execute(update(FeastAndFamineLink).values(reported_at=earlier))
    await db.commit()
    shown = (await client.get(PUBLIC)).json()
    assert shown["linked"] is True and shown["live"] is False and shown["world"] is None
    assert shown["timings"]["blights_per_day"] == 1


@pytest.mark.asyncio
async def test_only_the_linked_mod_can_send(client, db, server, token) -> None:
    other = players.new_server_token()
    for wrong in (other, "", "hnff_wrong", token[:-1]):
        response = await client.post(
            BRIDGE, json=_snapshot(), headers={"Authorization": f"Bearer {wrong}"}
        )
        assert response.status_code == 401, wrong
    assert (await client.post(BRIDGE, json=_snapshot())).status_code == 401  # a signed-in admin
    # And it can do nothing else.
    report = await client.post(
        f"{API}/minecraft/bridge/report",
        json={"online": 0, "max_players": 1},
        headers={"Authorization": f"Bearer {token}"},
    )
    assert report.status_code == 401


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
async def test_admins_link_replace_and_unlink(client, db, server, token) -> None:
    await _send(client, token)
    [listed] = (await client.get(ADMIN)).json()
    link = listed["feast_and_famine"]
    assert link["live"] is True and link["platform"] == "paper"
    assert link["shares"] == ["timings", "drops", "creatures", "world"]
    assert token not in json.dumps(listed)

    url = f"{ADMIN}/{server.id}/feast-and-famine"
    new = (await client.post(url)).json()["token"]
    await _send(client, token, status=401)
    await _send(client, new)
    # The site keeps what it had while a token is replaced.
    assert (await client.get(PUBLIC)).json()["drops"] is not None

    assert (await client.delete(url)).status_code == 204
    assert (await client.delete(url)).status_code == 204
    await _send(client, new, status=401)
    assert (await client.get(PUBLIC)).json()["linked"] is False
    assert (await client.get(ADMIN)).json()[0]["feast_and_famine"] is None
    actions = [action for action in await db.scalars(select(AuditEvent.action))]
    assert actions.count("minecraft.feast_and_famine_linked") == 2
    assert actions.count("minecraft.feast_and_famine_unlinked") == 1


@pytest.mark.asyncio
async def test_linking_needs_the_permission_and_sudo_mode(client, db, server) -> None:
    url = f"{ADMIN}/{server.id}/feast-and-famine"
    helper = await make_user(db, "helper", "admin.access")
    await sign_in(client, db, helper, sudo=True, app="admin")
    assert (await client.post(url)).status_code == 403
    admin = await make_user(db, "admin", "admin.access", "admin.minecraft.manage")
    await sign_in(client, db, admin, app="admin")
    assert (await client.post(url)).json()["code"] == "sudo_required"
    assert await db.scalar(select(FeastAndFamineLink)) is None


@pytest.mark.asyncio
async def test_deleting_a_linked_server(client, db, server, token) -> None:
    await _send(client, token)
    assert (await client.delete(f"{ADMIN}/{server.id}")).status_code == 204
    assert await db.scalar(select(FeastAndFamineLink)) is None
