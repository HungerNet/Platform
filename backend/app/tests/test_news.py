"""News other than releases: who hears about what, on the site and by email."""

from __future__ import annotations

import pytest
from sqlalchemy import select

from app.db.models import Badge, Notification, Project, ProjectMember, User
from app.services import inbox, topics
from app.services.email.templates import TEMPLATES
from app.tests.helpers import make_user, set_up_email, sign_in

API = "/api/v1"


async def _project(db, owner, **values) -> Project:
    project = Project(
        slug="hungerlib", **{"title": "HungerLib", "description": "A library.", **values}
    )
    project.members = [ProjectMember(user_id=owner.id, role="owner")]
    db.add(project)
    await db.commit()
    return project


async def _titles(db, user) -> list[str]:
    rows = await db.scalars(
        select(Notification.title).where(Notification.user_id == user.id).order_by("created_at")
    )
    return list(rows)


def test_every_topic_has_an_email_and_every_kind_a_topic() -> None:
    written = {template.topic for template in TEMPLATES.values()} - {None}
    assert written == set(topics.EMAIL_TOPICS)
    assert set(topics.KIND_TOPICS.values()) == set(topics.SITE_TOPICS)
    # Security notices and messages from staff can't be turned off.
    always = {"security", "account", "system", "test"}
    assert all(t.topic is None for t in TEMPLATES.values() if t.category in always)
    assert all(t.topic for t in TEMPLATES.values() if t.category not in always)


@pytest.mark.asyncio
async def test_followers_and_new_projects(client, db) -> None:
    mailbox = await set_up_email(db)
    maker = await make_user(db, "maker", email_preferences={"followers": True})
    fan = await make_user(db, "fan", email_preferences={"followed_projects": True})
    ghost = await make_user(db, "ghost", profile_visibility="private")
    project = await _project(db, maker, state="draft")
    follow = f"{API}/public/users/maker/follow"
    for user in (ghost, fan):
        await sign_in(client, db, user)
        for _ in range(2):  # again right away: nobody hears about it twice
            assert (await client.put(follow)).status_code == 200
            await client.delete(follow)
        await client.put(follow)
    assert await _titles(db, maker) == ["Fan follows you"]
    [email] = await mailbox.deliver(db)
    assert email.to_address == "maker@example.test" and email.subject == "Fan follows you"

    await sign_in(client, db, maker)
    state = f"{API}/projects/{project.id}/state"
    for value in ("published", "draft", "published"):  # news once
        assert (await client.post(state, json={"state": value})).status_code == 200
    assert await _titles(db, fan) == ["Maker published HungerLib"]
    assert await _titles(db, ghost) == ["Maker published HungerLib"]
    [email] = await mailbox.deliver(db)  # only who asked for these emails
    assert email.to_address == "fan@example.test" and "A library." in email.text


@pytest.mark.asyncio
async def test_owners_hear_what_a_moderator_decided(client, db) -> None:
    mailbox = await set_up_email(db)
    owner = await make_user(db, "owner", notification_preferences={"site": {"listing": False}})
    staff = await make_user(db, "staff", "*")
    project = await _project(db, owner, state="published", listing="requested")
    await sign_in(client, db, staff, sudo=True, app="admin")
    url = f"{API}/admin/projects/{project.id}"
    subjects = []
    for listing, note in (("personal", "Add a description."), ("official", None)):
        done = await client.post(f"{url}/listing", json={"listing": listing, "note": note})
        assert done.status_code == 200, done.text
        [email] = await mailbox.deliver(db)
        subjects.append(email.subject)
        assert (note or "added") in email.text
    assert subjects == ["HungerLib wasn't added to the directory", "HungerLib is in the directory"]
    assert await _titles(db, owner) == []  # turned off for the bell

    # Takedowns are always told, once.
    for reason in ("Not yours", "Really not yours"):
        body = {"reason": reason, "resolve_reports": True}
        assert (await client.post(f"{url}/takedown", json=body)).status_code == 200
    await client.delete(f"{url}/takedown")
    down, back = await mailbox.deliver(db)
    assert down.subject == "HungerLib was taken down" and "Not yours" in down.text
    assert back.subject == "HungerLib is back" and "List-Unsubscribe" not in back.headers
    assert await _titles(db, owner) == ["HungerLib was taken down", "HungerLib is back"]


@pytest.mark.asyncio
async def test_a_badge_can_come_by_email(client, db) -> None:
    mailbox = await set_up_email(db)
    staff = await make_user(db, "staff", "*")
    keen = await make_user(db, "keen", email_preferences={"badges": True})
    calm = await make_user(db, "calm", notification_preferences={"site": {"badges": False}})
    db.add(Badge(key="tester", label="Tester", description="Tries things first.", icon="star"))
    await db.commit()
    await sign_in(client, db, staff, sudo=True, app="admin")
    people = {"user_ids": [keen.id, calm.id]}
    given = await client.post(f"{API}/admin/badges/tester/holders", json=people)
    assert given.status_code == 200, given.text
    [email] = await mailbox.deliver(db)
    assert email.to_address == "keen@example.test" and "Tries things first." in email.text
    assert await _titles(db, keen) == ["You got a badge: Tester"]
    assert await _titles(db, calm) == []


@pytest.mark.asyncio
async def test_a_players_news_come_in_one_email(db) -> None:
    from app.db.models import MinecraftPlayer

    mailbox = await set_up_email(db)
    user: User = await make_user(db, "alex", email_preferences={"minecraft": True})
    player = MinecraftPlayer(uuid="u" * 32, name="AlexPlays", user_id=user.id)
    titles = ["AlexPlays reached 100 hours", "AlexPlays reached 50 wins"]
    await inbox.announce_player(db, player, titles, body="On Hunger SMP.", url=None)
    await db.commit()
    [email] = await mailbox.deliver(db)
    assert email.subject == "AlexPlays reached 100 hours and 1 more" and titles[1] in email.text
    assert sorted(await _titles(db, user)) == titles
