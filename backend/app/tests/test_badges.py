"""Badges: the earned ones, and those made in Admin and given to people."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import select

from app.db.models import AuditEvent, Badge, Notification, UserBadge, UserPermission
from app.services import badges
from app.tests.helpers import make_user, sign_in

API = "/api/v1"
ADMIN = f"{API}/admin/badges"
BUG_HUNTER = {
    "label": "Bug hunter",
    "description": "Found a bug that mattered.",
    "color": "#FF5A12",
    "icon": "bug",
}


async def _admin(client, db):
    admin = await make_user(db, "admin", "admin.access", "admin.badges.manage")
    await sign_in(client, db, admin, sudo=True, app="admin")
    return admin


async def _shown(client, username: str) -> list[str]:
    profile = (await client.get(f"{API}/public/users/{username}")).json()
    return [badge["key"] for badge in profile["badges"]]


@pytest.mark.asyncio
async def test_making_a_badge(client, db) -> None:
    helper = await make_user(db, "helper", "admin.access", "admin.users.update")
    await sign_in(client, db, helper, sudo=True, app="admin")
    assert (await client.get(ADMIN)).status_code == 403
    assert (await client.post(ADMIN, json=BUG_HUNTER)).status_code == 403

    await _admin(client, db)
    made = await client.post(ADMIN, json=BUG_HUNTER | {"label": "  Bug   hunter "})
    assert made.status_code == 201, made.text
    assert made.json() == {
        "key": "bug-hunter",
        "label": "Bug hunter",
        "description": "Found a bug that mattered.",
        "color": "#ff5a12",
        "icon": "bug",
        "automatic": False,
        "holders": 0,
        "original": None,
    }
    # One name, one badge; the earned ones' names are taken too.
    for label in ("bug HUNTER", "HungerNet Staff"):
        assert (await client.post(ADMIN, json=BUG_HUNTER | {"label": label})).status_code == 409
    for bad in ({"label": " "}, {"description": " "}, {"color": "red"}, {"icon": "skull"}):
        assert (await client.post(ADMIN, json=BUG_HUNTER | bad)).status_code == 422

    # The key stays when the name changes, so it isn't free for another badge.
    renamed = BUG_HUNTER | {"label": "Exterminator", "color": "#00aa55", "icon": "crown"}
    changed = await client.put(f"{ADMIN}/bug-hunter", json=renamed)
    assert changed.json()["key"] == "bug-hunter" and changed.json()["label"] == "Exterminator"
    assert (await client.post(ADMIN, json=BUG_HUNTER)).json()["key"] == "bug-hunter-2"
    assert (await client.post(ADMIN, json=BUG_HUNTER | {"label": "虫"})).json()["key"] == "badge"

    listed = (await client.get(ADMIN)).json()
    assert [(badge["key"], badge["automatic"]) for badge in listed] == [
        ("bug-hunter-2", False),
        ("bug-hunter", False),
        ("badge", False),
        ("staff", True),
        ("official_creator", True),
        ("early_member", True),
    ]
    assert (await client.delete(f"{ADMIN}/early_member")).status_code == 409
    assert (await client.delete(f"{ADMIN}/nothing")).status_code == 404


@pytest.mark.asyncio
async def test_changing_an_automatic_badge(client, db) -> None:
    await _admin(client, db)
    original = {
        "label": "HungerNet staff",
        "description": "Helps run HungerNet.",
        "color": None,
        "icon": "shield",
    }
    listed = (await client.get(ADMIN)).json()
    assert listed[0] == original | {
        "key": "staff",
        "automatic": True,
        "holders": 1,
        "original": original | {"key": "staff"},
    }

    crew = {"label": "Crew", "description": "Runs it all.", "color": "#FF5A12", "icon": "crown"}
    changed = (await client.put(f"{ADMIN}/staff", json=crew)).json()
    crew["color"] = "#ff5a12"
    assert changed == listed[0] | crew
    # Everywhere it's shown, for the same people, and still once in the list.
    assert (await client.get(ADMIN)).json() == [changed, *listed[1:]]
    profile = (await client.get(f"{API}/public/users/admin")).json()
    assert profile["badges"][0] == crew | {"key": "staff"}
    details = (await client.get(f"{API}/public/badges/staff")).json()
    assert details["label"] == "Crew" and details["automatic"] is True and details["total"] == 1

    # It keeps its own name on the next change, and nobody else can have it.
    crew |= {"icon": "gem"}
    assert (await client.put(f"{ADMIN}/staff", json=crew)).json()["icon"] == "gem"
    assert (await client.post(ADMIN, json=BUG_HUNTER | {"label": "crew"})).status_code == 409
    taken = original | {"label": "Early Member"}
    assert (await client.put(f"{ADMIN}/staff", json=taken)).status_code == 409
    # Who has it stays up to HungerNet.
    people = {"user_ids": ["anyone"]}
    assert (await client.post(f"{ADMIN}/staff/holders", json=people)).status_code == 409
    assert (await client.delete(f"{ADMIN}/staff")).status_code == 409

    # Back to the original, it follows the code again.
    assert (await client.put(f"{ADMIN}/staff", json=original)).json() == listed[0]
    assert await db.scalar(select(Badge.key)) is None
    log = await db.scalars(select(AuditEvent.details).where(AuditEvent.action == "badge.updated"))
    assert list(log) == ["Crew", "Crew", "HungerNet staff"]


@pytest.mark.asyncio
async def test_giving_and_taking_a_badge(client, db) -> None:
    alex = await make_user(db, "alex")
    bea = await make_user(db, "bea", profile_visibility="private")
    await make_user(db, "alexandra", display_name="100% real")
    await make_user(db, "gone", is_active=False)
    await _admin(client, db)
    await client.post(ADMIN, json=BUG_HUNTER)
    holders = f"{ADMIN}/bug-hunter/holders"

    async def found(q: str) -> list[str]:
        people = (await client.get(f"{ADMIN}/bug-hunter/candidates", params={"q": q})).json()
        assert all("email" not in person for person in people)
        return [person["username"] for person in people]

    assert await found("alex") == ["alex", "alexandra"]
    assert await found("@Bea") == ["bea"]
    assert await found("100%") == ["alexandra"] and await found("%") == ["alexandra"]
    assert await found("gone") == [] and await found("@") == []

    both = {"user_ids": [alex.id, bea.id]}
    assert (await client.post(holders, json=both)).json() == {"given": 2}
    assert (await client.post(holders, json=both)).json() == {"given": 0}
    unknown = {"user_ids": [alex.id, "nobody"]}
    assert (await client.post(holders, json=unknown)).status_code == 404
    assert (await client.post(holders, json={"user_ids": []})).status_code == 422
    assert (
        await client.post(f"{ADMIN}/staff/holders", json={"user_ids": [alex.id]})
    ).status_code == 409
    assert await found("alex") == ["alexandra"]

    news = (await db.scalars(select(Notification))).all()
    assert {note.user_id for note in news} == {alex.id, bea.id} and len(news) == 2
    assert news[0].kind == "badge" and news[0].title == "You got a badge: Bug hunter"
    assert await _shown(client, "alex") == ["early_member", "bug-hunter"]

    # Admin sees everyone; the public list leaves out private profiles.
    page = (await client.get(holders)).json()
    assert page["total"] == 2 and {p["username"] for p in page["items"]} == {"alex", "bea"}
    assert all(person["given_at"] for person in page["items"])
    details = (await client.get(f"{API}/public/badges/bug-hunter")).json()
    assert details["total"] == 1 and details["automatic"] is False
    assert details["holders"] == [{"username": "alex", "display_name": "Alex", "avatar_url": None}]
    assert details["description"] == BUG_HUNTER["description"] and details["color"] == "#ff5a12"

    assert (await client.delete(f"{holders}/{alex.id}")).status_code == 204
    assert (await client.delete(f"{holders}/{alex.id}")).status_code == 204
    assert await _shown(client, "alex") == ["early_member"]

    assert (await client.delete(f"{ADMIN}/bug-hunter")).status_code == 204
    assert (await client.get(f"{API}/public/badges/bug-hunter")).status_code == 404
    assert await db.scalar(select(UserBadge.user_id)) is None
    log = (await db.execute(select(AuditEvent.action, AuditEvent.details))).all()
    assert [tuple(entry) for entry in log if entry.action.startswith("badge.")] == [
        ("badge.created", "Bug hunter"),
        ("badge.given", "Bug hunter: @alex, @bea"),
        ("badge.taken", "Bug hunter: @alex"),
        ("badge.deleted", "Bug hunter"),
    ]


@pytest.mark.asyncio
async def test_the_staff_badge_follows_the_permissions(client, db) -> None:
    now = datetime.now(UTC)
    await make_user(db, "boss", "*")
    await make_user(db, "helper", "admin.access")
    await make_user(db, "creator", "projects.submit")
    for name, expires_at in (
        ("lasting", None),
        ("current", now + timedelta(days=1)),
        ("expired", now - timedelta(days=1)),
    ):
        user = await make_user(db, name)
        db.add(UserPermission(user_id=user.id, permission="admin.access", expires_at=expires_at))
    await make_user(db, "former", "admin.access", is_active=False)
    await db.commit()

    staff = (await client.get(f"{API}/public/badges/staff")).json()
    assert staff["automatic"] is True and staff["color"] is None
    names = [person["username"] for person in staff["holders"]]
    assert names == ["boss", "helper", "lasting", "current"] and staff["total"] == 4
    # The list and the badge on a profile come from the same rule.
    for name in ("boss", "helper", "creator", "lasting", "current", "expired"):
        assert ("staff" in await _shown(client, name)) == (name in names)


@pytest.mark.asyncio
async def test_early_members_are_the_first_accounts(client, db, monkeypatch) -> None:
    monkeypatch.setattr(badges, "EARLY_MEMBERS", 3)
    started = datetime(2026, 1, 1, tzinfo=UTC)
    # Private accounts count as early, though the list doesn't show them.
    for n, name in enumerate(("one", "two", "three", "four")):
        hidden = {"profile_visibility": "private"} if name == "two" else {}
        await make_user(db, name, created_at=started + timedelta(days=n), **hidden)
    url = f"{API}/public/badges/early_member"
    early = (await client.get(url)).json()
    assert [p["username"] for p in early["holders"]] == ["one", "three"] and early["total"] == 2
    page = (await client.get(url, params={"offset": 1, "limit": 1})).json()
    assert [p["username"] for p in page["holders"]] == ["three"] and page["total"] == 2
    assert await _shown(client, "four") == []
