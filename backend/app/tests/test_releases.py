"""Watching projects, being told about releases, and importing them from GitHub and Modrinth."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

import httpx
import pytest
from sqlalchemy import select, update

from app.core.config import settings
from app.db.models import (
    EmailMessage,
    Notification,
    Project,
    ProjectMember,
    ProjectRelease,
    ReleaseDigestItem,
)
from app.services import inbox, release_digest, release_import
from app.services.release_import import ImportFailed, SourceRelease
from app.tests.helpers import make_user, set_up_email, sign_in

API = "/api/v1"
NOW = datetime.now(UTC)


async def _project(db, owner, slug: str = "hungerlib", **values) -> Project:
    defaults = {
        "title": "HungerLib",
        "description": "A library.",
        "state": "published",
        "listing": "personal",
        "github_url": f"https://github.com/HungerNet/{slug}",
        "modrinth_url": f"https://modrinth.com/plugin/{slug}",
    }
    project = Project(slug=slug, **(defaults | values))
    project.members = [ProjectMember(user_id=owner.id, role="owner")]
    db.add(project)
    await db.commit()
    return project


def _release(version: str, *, at: datetime = NOW, source: str = "github", **values):
    fields = {
        "external_id": f"{source}:{version}",
        "version": version,
        "title": None,
        "notes": None,
        "channel": "release",
        "url": f"https://example.test/{version}",
        "published_at": at,
    }
    return SourceRelease(**(fields | values))


class Source:
    """Stands in for GitHub and Modrinth."""

    def __init__(self, monkeypatch: pytest.MonkeyPatch) -> None:
        self.releases: list[SourceRelease] = []
        self.error: str | None = None
        self.asked: list[tuple[str, str]] = []
        monkeypatch.setattr(release_import, "fetch", self.fetch)

    async def fetch(self, source: str, target: str) -> list[SourceRelease]:
        self.asked.append((source, target))
        if self.error:
            raise ImportFailed(self.error)
        return self.releases


@pytest.fixture
def source(monkeypatch: pytest.MonkeyPatch) -> Source:
    return Source(monkeypatch)


async def _versions(db, project: Project) -> list[str]:
    rows = await db.scalars(
        select(ProjectRelease.version)
        .where(ProjectRelease.project_id == project.id)
        .order_by(ProjectRelease.published_at.desc())
    )
    return list(rows)


async def _again(db, project: Project) -> None:
    """As if the next check were due."""
    await db.execute(
        update(Project)
        .where(Project.id == project.id)
        .values(releases_checked_at=NOW - timedelta(hours=1))
        .execution_options(synchronize_session=False)
    )
    await db.commit()


# Watching and the bell -----------------------------------------------------------------------


@pytest.mark.asyncio
async def test_watchers_hear_about_a_release(client, db) -> None:
    mailbox = await set_up_email(db)
    owner = await make_user(db, "owner")
    fan = await make_user(db, "fan")
    quiet = await make_user(db, "quiet", email_preferences={"releases": False})
    project = await _project(db, owner)
    for user in (fan, quiet, owner):
        await sign_in(client, db, user)
        url = f"{API}/projects/{project.id}/watch"
        assert (await client.get(url)).json()["watching"] is False
        assert (await client.put(url)).json()["watching"] is True
        assert (await client.put(url)).json()["watching"] is True  # twice is fine

    created = await client.post(
        f"{API}/projects/{project.id}/releases",
        json={"version": "2.0", "title": "The big one", "notes": "# Changes\n\n- **Faster**"},
    )
    assert created.status_code == 201, created.text
    assert (await client.get(f"{API}/notifications/unread")).json() == {"unread": 0}  # its author

    emails = await mailbox.deliver(db)
    assert [email.to_address for email in emails] == ["fan@example.test"]
    assert "HungerLib" in emails[0].subject and "2.0" in emails[0].subject
    assert "Faster" in emails[0].text and "**" not in emails[0].text

    for user in (quiet, fan):
        await sign_in(client, db, user)
        page = (await client.get(f"{API}/notifications")).json()
        assert page["unread"] == 1 and page["more"] is False
    [item] = page["items"]
    assert item["title"] == "HungerLib 2.0" and item["body"] == "The big one"
    page_url = f"https://hungernet.dev/user/owner/hungerlib/releases/{created.json()['id']}"
    assert item["url"] == page_url
    assert item["kind"] == "release" and item["read_at"] is None

    # Not after they stop watching.
    assert (await client.delete(f"{API}/projects/{project.id}/watch")).json()["watching"] is False
    await sign_in(client, db, owner)
    await client.post(f"{API}/projects/{project.id}/releases", json={"version": "2.1"})
    await sign_in(client, db, fan)
    assert (await client.get(f"{API}/notifications/unread")).json() == {"unread": 1}


@pytest.mark.asyncio
async def test_old_releases_and_hidden_projects_are_added_quietly(client, db) -> None:
    owner, fan = await make_user(db, "owner"), await make_user(db, "fan")
    project = await _project(db, owner)
    await sign_in(client, db, fan)
    await client.put(f"{API}/projects/{project.id}/watch")
    await sign_in(client, db, owner)
    url = f"{API}/projects/{project.id}/releases"
    last_year = (NOW - timedelta(days=365)).isoformat()
    old = await client.post(url, json={"version": "0.1", "published_at": last_year})
    assert old.status_code == 201
    await db.execute(update(Project).values(state="draft"))
    await db.commit()
    assert (await client.post(url, json={"version": "0.2"})).status_code == 201
    assert (await db.scalars(select(Notification))).all() == []

    await sign_in(client, db, fan)
    assert (await client.get(f"{API}/projects/{project.id}/watch")).status_code == 404
    # But you can always stop watching.
    assert (await client.delete(f"{API}/projects/{project.id}/watch")).status_code == 200


@pytest.mark.asyncio
async def test_reading_and_removing_notifications(client, db) -> None:
    alex, blake = await make_user(db, "alex"), await make_user(db, "blake")
    for number in range(5):
        inbox.add(db, alex, "minecraft", f"Number {number}")
        await db.flush()
        await db.execute(
            update(Notification)
            .where(Notification.title == f"Number {number}")
            .values(created_at=NOW + timedelta(seconds=number))
        )
    inbox.add(db, blake, "minecraft", "Not yours")
    await db.commit()
    await sign_in(client, db, alex)
    page = (await client.get(f"{API}/notifications", params={"limit": 3})).json()
    assert [i["title"] for i in page["items"]] == ["Number 4", "Number 3", "Number 2"]
    assert page["more"] is True and page["unread"] == 5
    before = page["items"][-1]["created_at"]
    rest = (await client.get(f"{API}/notifications", params={"before": before})).json()
    assert [i["title"] for i in rest["items"]] == ["Number 1", "Number 0"] and not rest["more"]

    first = page["items"][0]["id"]
    read = await client.post(f"{API}/notifications/read", json={"ids": [first]})
    assert read.json() == {"unread": 4}
    theirs = await db.scalar(select(Notification.id).where(Notification.user_id == blake.id))
    await client.post(f"{API}/notifications/read", json={"ids": [theirs]})
    assert (await client.delete(f"{API}/notifications/{theirs}")).status_code == 404
    assert (await client.delete(f"{API}/notifications/{first}")).status_code == 204
    assert (await client.post(f"{API}/notifications/read", json={})).json() == {"unread": 0}
    assert await inbox.unread_count(db, blake.id) == 1


@pytest.mark.asyncio
async def test_old_notifications_are_cleared_away(db) -> None:
    alex = await make_user(db, "alex")
    ages = {
        "new": (1, None),
        "read lately": (90, 5),
        "read long ago": (90, 70),
        "never read": (200, None),
    }
    for title, (created, read) in ages.items():
        db.add(
            Notification(
                user_id=alex.id,
                kind="release",
                title=title,
                created_at=NOW - timedelta(days=created),
                read_at=NOW - timedelta(days=read) if read else None,
            )
        )
    await db.commit()
    await inbox.purge(db)
    await db.commit()
    assert set(await db.scalars(select(Notification.title))) == {"new", "read lately"}


# Reading the sources -------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_reading_github(monkeypatch: pytest.MonkeyPatch) -> None:
    from pydantic import SecretStr

    monkeypatch.setattr(settings, "github_token", SecretStr("ghp_test"))

    def respond(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/repos/HungerNet/HungerLib/releases"
        assert request.headers["authorization"] == "Bearer ghp_test"
        entry = {"published_at": "2026-12-01T10:00:00Z", "draft": False, "prerelease": False}
        return httpx.Response(
            200,
            json=[
                entry | {"id": 3, "tag_name": "v3", "name": "", "draft": True},
                entry | {"id": 2, "tag_name": "v2-rc", "name": "RC", "prerelease": True},
                entry | {"id": 1, "tag_name": "v1", "name": "v1", "body": "First\r\n"},
            ],
        )

    async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
        candidate, first = await release_import.from_github(client, "HungerNet/HungerLib")
    assert (candidate.version, candidate.channel, candidate.title) == ("v2-rc", "beta", "RC")
    assert first.external_id == "github:1" and first.title is None and first.notes == "First"
    assert first.url == "https://github.com/HungerNet/HungerLib/releases/tag/v1"
    assert first.published_at == datetime(2026, 12, 1, 10, tzinfo=UTC)


@pytest.mark.asyncio
async def test_reading_modrinth() -> None:
    def respond(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/v2/project/hungerlib/version"
        assert "authorization" not in request.headers
        entry = {"date_published": "2026-12-01T10:00:00Z", "changelog": "", "name": "Name"}
        return httpx.Response(
            200,
            json=[
                entry | {"id": "aa", "version_number": "1.1", "version_type": "alpha"},
                entry | {"id": "bb", "version_number": "1.0", "status": "draft"},
            ],
        )

    async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
        [only] = await release_import.from_modrinth(client, "hungerlib")
    assert only.external_id == "modrinth:aa" and only.channel == "alpha" and only.notes is None


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("answer", "message"),
    [
        (httpx.Response(404), "no public project"),
        (httpx.Response(403), "limiting"),
        (httpx.Response(500), "error"),
        (httpx.Response(200, text="<html>"), "unexpected"),
        (httpx.Response(200, json={"message": "hi"}), "unexpected"),
        (httpx.ConnectError("down"), "didn't answer"),
    ],
)
async def test_a_source_that_fails_says_why(answer, message: str) -> None:
    def respond(request: httpx.Request) -> httpx.Response:
        if isinstance(answer, Exception):
            raise answer
        return answer

    async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
        with pytest.raises(ImportFailed, match=message):
            await release_import.from_github(client, "a/b")


# Importing -----------------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_imports_quietly_first_then_tells_watchers(client, db, sessions, source) -> None:
    owner, fan = await make_user(db, "owner"), await make_user(db, "fan")
    project = await _project(db, owner)
    before = project.updated_at
    await sign_in(client, db, fan)
    await client.put(f"{API}/projects/{project.id}/watch")
    await sign_in(client, db, owner)
    url = f"{API}/projects/{project.id}/releases"
    state = (await client.get(f"{url}/source")).json()
    assert state["source"] is None and set(state["available"]) == {"github", "modrinth"}

    source.releases = [_release("1.1"), _release("1.0", at=NOW - timedelta(days=30))]
    state = (await client.put(f"{url}/source", json={"source": "github"})).json()
    assert state["source"] == "github" and state["error"] is None and state["checked_at"]
    assert source.asked == [("github", "HungerNet/hungerlib")]
    assert await _versions(db, project) == ["1.1", "1.0"]
    listed = (await client.get(f"{url}/all")).json()
    assert {release["source"] for release in listed} == {"github"}
    assert (await db.scalars(select(Notification))).all() == []

    # Not due yet, then due: two new builds make one notification.
    source.releases = [_release("1.2+mc1.21"), _release("1.2+mc26"), *source.releases]
    assert await release_import.run_due(sessions) == 0
    await _again(db, project)
    assert await release_import.run_due(sessions) == 1
    assert len(await _versions(db, project)) == 4
    [told] = (await db.scalars(select(Notification))).all()
    assert told.user_id == fan.id and told.title.endswith("and 1 more")
    assert told.url.endswith("/hungerlib/releases")
    await _again(db, project)
    await release_import.run_due(sessions)
    assert len((await db.scalars(select(Notification))).all()) == 1  # nothing new

    row = await db.get(Project, project.id, populate_existing=True)
    assert (row.updated_at is None) == (before is None)  # checking isn't editing


@pytest.mark.asyncio
async def test_what_an_editor_did_wins(client, db, source) -> None:
    owner = await make_user(db, "owner")
    project = await _project(db, owner)
    await sign_in(client, db, owner)
    url = f"{API}/projects/{project.id}/releases"
    written = (await client.post(url, json={"version": "1.0", "notes": "By hand"})).json()
    source.releases = [_release(v, notes="Imported") for v in ("v1.0", "v1.1", "v1.2")]
    await client.put(f"{url}/source", json={"source": "github"})
    listed = {r["version"]: r for r in (await client.get(f"{url}/all")).json()}
    assert set(listed) == {"1.0", "v1.1", "v1.2"}  # 1.0 is v1.0, not another release
    assert listed["1.0"]["id"] == written["id"] and listed["1.0"]["notes"] == "By hand"

    edited = {"version": "v1.1", "notes": "Better words"}
    await client.put(f"{url}/{listed['v1.1']['id']}", json=edited)
    await client.delete(f"{url}/{listed['v1.2']['id']}")
    source.releases = [_release(v, notes="Changed") for v in ("v1.0", "v1.1", "v1.2", "v1.3")]
    checked = await client.post(f"{url}/import")
    assert checked.status_code == 200
    listed = {r["version"]: r["notes"] for r in (await client.get(f"{url}/all")).json()}
    assert listed == {"1.0": "By hand", "v1.1": "Better words", "v1.3": "Changed"}

    # Edited at the source: followed, until someone edits it here.
    source.releases[3] = _release("v1.3", notes="Fixed a typo")
    await client.post(f"{url}/import")
    listed = {r["version"]: r["notes"] for r in (await client.get(f"{url}/all")).json()}
    assert listed["v1.3"] == "Fixed a typo"


@pytest.mark.asyncio
async def test_switching_source_and_failures(client, db, source) -> None:
    owner = await make_user(db, "owner")
    project = await _project(db, owner)
    await sign_in(client, db, owner)
    url = f"{API}/projects/{project.id}/releases"
    assert (await client.post(f"{url}/import")).status_code == 409
    source.releases = [_release("1.0"), _release("1.1")]
    await client.put(f"{url}/source", json={"source": "github"})
    source.releases = [_release("1.1", source="modrinth")]
    await client.put(f"{url}/source", json={"source": "modrinth"})
    assert await _versions(db, project) == ["1.1"]

    source.error = "Modrinth didn't answer. It'll be tried again."
    failed = (await client.post(f"{url}/import")).json()
    assert failed["error"] == source.error
    assert await _versions(db, project) == ["1.1"]
    source.error = None
    assert (await client.post(f"{url}/import")).json()["error"] is None

    stopped = (await client.put(f"{url}/source", json={"source": None})).json()
    assert stopped["source"] is None and await _versions(db, project) == ["1.1"]


@pytest.mark.asyncio
async def test_only_editors_choose_the_source(client, db, source) -> None:
    owner, stranger = await make_user(db, "owner"), await make_user(db, "stranger")
    project = await _project(db, owner, modrinth_url=None)
    await sign_in(client, db, stranger)
    url = f"{API}/projects/{project.id}/releases"
    for response in (
        await client.get(f"{url}/source"),
        await client.put(f"{url}/source", json={"source": "github"}),
        await client.post(f"{url}/import"),
    ):
        assert response.status_code in (403, 404)
    await sign_in(client, db, owner)
    unlinked = await client.put(f"{url}/source", json={"source": "modrinth"})
    assert unlinked.status_code == 422 and source.asked == []
    assert (await client.put(f"{url}/source", json={"source": "gitlab"})).status_code == 422


@pytest.mark.asyncio
async def test_removing_the_link_is_reported_not_fatal(client, db, sessions, source) -> None:
    owner = await make_user(db, "owner")
    project = await _project(db, owner, release_source="github", github_url=None)
    other = await _project(db, owner, "other", release_source="github")
    archived = await _project(db, owner, "archived", release_source="github", state="archived")
    source.releases = [_release("1.0")]
    assert await release_import.run_due(sessions) == 2
    row = await db.get(Project, project.id, populate_existing=True)
    assert "no GitHub link" in row.release_import_error
    assert await _versions(db, other) == ["1.0"]
    assert await _versions(db, archived) == []


@pytest.mark.asyncio
async def test_release_emails_can_be_turned_off_from_the_email(client, db) -> None:
    await set_up_email(db)
    owner, fan = await make_user(db, "owner"), await make_user(db, "fan")
    project = await _project(db, owner)
    await sign_in(client, db, fan)
    await client.put(f"{API}/projects/{project.id}/watch")
    await sign_in(client, db, owner)
    await client.post(f"{API}/projects/{project.id}/releases", json={"version": "1.0"})
    message = await db.scalar(
        select(EmailMessage).where(EmailMessage.template == "project_release")
    )
    assert message.category == "releases"


async def _watching(client, db, project, *names: str, **choices) -> list:
    people = []
    for name in names:
        user = await make_user(db, name)
        await sign_in(client, db, user)
        url = f"{API}/projects/{project.id}/watch"
        assert (await client.put(url, json=choices or None)).status_code == 200
        people.append(user)
    return people


async def _titles(db, user) -> list[str]:
    rows = await db.scalars(
        select(Notification.title).where(Notification.user_id == user.id).order_by("created_at")
    )
    return list(rows)


@pytest.mark.asyncio
async def test_people_choose_which_versions_they_hear_about(client, db) -> None:
    mailbox = await set_up_email(db)
    owner = await make_user(db, "owner")
    project = await _project(db, owner)
    [everything] = await _watching(client, db, project, "everything")
    [calm] = await _watching(client, db, project, "calm")
    await client.put(
        f"{API}/users/me/notification-preferences", json={"release_versions": "stable"}
    )
    # One project can differ from the rest, both ways.
    [fan] = await _watching(client, db, project, "fan", versions="all", email="off")
    await client.put(
        f"{API}/users/me/notification-preferences", json={"release_versions": "stable"}
    )
    [mails] = await _watching(client, db, project, "mails", versions="stable")
    await client.put(f"{API}/users/me/notification-preferences", json={"site": {"releases": False}})

    await sign_in(client, db, owner)
    url = f"{API}/projects/{project.id}/releases"
    await client.post(url, json={"version": "2.0-beta", "channel": "beta"})
    first = await mailbox.deliver(db)
    assert [email.to_address for email in first] == ["everything@example.test"]
    assert "a beta" in first[0].text
    await client.post(url, json={"version": "2.0"})
    second = await mailbox.deliver(db)
    assert {email.to_address.split("@")[0] for email in second} == {"everything", "calm", "mails"}
    both = ["HungerLib 2.0-beta", "HungerLib 2.0"]
    assert await _titles(db, everything) == both and await _titles(db, fan) == both
    assert await _titles(db, calm) == ["HungerLib 2.0"]
    assert await _titles(db, mails) == []


@pytest.mark.asyncio
async def test_choices_for_one_project(client, db) -> None:
    owner = await make_user(db, "owner")
    project, hidden = await _project(db, owner), await _project(db, owner, "hidden")
    [fan] = await _watching(client, db, project, "fan")
    await client.put(f"{API}/projects/{hidden.id}/watch")
    url = f"{API}/projects/{project.id}/watch"
    defaults = {"default_email": "instant", "default_versions": "all"}
    chosen = {"watching": True, "email": "weekly", "versions": "stable", **defaults}
    assert (await client.put(url, json={"email": "weekly", "versions": "stable"})).json() == chosen
    # Pressing Watch again, in another tab say, keeps them.
    assert (await client.put(url)).json() == chosen
    assert (await client.put(url, json={"email": "hourly"})).status_code == 422
    await client.put(
        f"{API}/users/me/notification-preferences", json={"email": {"releases": False}}
    )
    assert (await client.get(url)).json()["default_email"] == "off"

    hidden.state = "draft"
    await db.commit()
    [listed] = (await client.get(f"{API}/users/me/watched-projects")).json()
    assert listed["project"]["slug"] == "hungerlib"
    assert (listed["email"], listed["versions"]) == ("weekly", "stable")


@pytest.mark.asyncio
async def test_summaries_go_out_when_their_time_comes(client, db, sessions) -> None:
    mailbox = await set_up_email(db)
    owner = await make_user(db, "owner")
    lib, other = await _project(db, owner), await _project(db, owner, "other", title="Other")
    [daily] = await _watching(client, db, lib, "daily", email="daily")
    await client.put(f"{API}/projects/{other.id}/watch", json={"email": "daily"})
    await _watching(client, db, lib, "weekly", email="weekly")
    [gone] = await _watching(client, db, lib, "gone", email="daily")
    [quit_] = await _watching(client, db, lib, "quitter", email="daily")

    await sign_in(client, db, owner)
    await client.post(f"{API}/projects/{lib.id}/releases", json={"version": "1.0", "title": "One"})
    beta = {"version": "1.1", "channel": "beta"}
    await client.post(f"{API}/projects/{lib.id}/releases", json=beta)
    only = (await client.post(f"{API}/projects/{other.id}/releases", json={"version": "7"})).json()
    assert await mailbox.deliver(db) == []  # nothing right away
    assert len(await _titles(db, daily)) == 3  # but the bell knows
    await sign_in(client, db, gone)
    await client.delete(f"{API}/projects/{lib.id}/watch")
    await sign_in(client, db, quit_)
    await client.put(
        f"{API}/users/me/notification-preferences", json={"email": {"releases": False}}
    )

    # A Wednesday: the summary of the day is due the next morning, the weekly one on Monday.
    wednesday = datetime(2026, 12, 23, 15, tzinfo=UTC)
    await db.execute(update(ReleaseDigestItem).values(created_at=wednesday))
    await db.commit()
    assert await release_digest.run_due(sessions, wednesday + timedelta(hours=3)) == 0
    thursday = datetime(2026, 12, 24, 8, 1, tzinfo=UTC)
    assert await release_digest.run_due(sessions, thursday) == 1
    assert await release_digest.run_due(sessions, thursday) == 0  # once
    [email] = await mailbox.deliver(db)
    assert email.to_address == "daily@example.test"
    assert email.subject in ("3 new releases: HungerLib, Other", "3 new releases: Other, HungerLib")
    assert "1.0: One" in email.text and "1.1 (beta)" in email.text
    assert f"/user/owner/other/releases/{only['id']}" in email.text
    assert "/user/owner/hungerlib/releases\n" in email.text
    assert "/unsubscribe#token=" in email.text

    monday = datetime(2026, 12, 28, 8, 1, tzinfo=UTC)
    assert await release_digest.run_due(sessions, monday) == 1
    [email] = await mailbox.deliver(db)
    assert email.to_address == "weekly@example.test" and "weekly" in email.text
    assert (await db.scalars(select(ReleaseDigestItem))).all() == []


def test_sending_times() -> None:
    at = release_digest.last_sending_time
    before, after = (datetime(2026, 12, 28, hour, 30, tzinfo=UTC) for hour in (7, 8))  # Monday
    assert at("daily", before) == datetime(2026, 12, 27, 8, tzinfo=UTC)
    assert at("daily", after) == datetime(2026, 12, 28, 8, tzinfo=UTC)
    assert at("weekly", before) == datetime(2026, 12, 21, 8, tzinfo=UTC)
    assert at("weekly", after) == datetime(2026, 12, 28, 8, tzinfo=UTC)


# Sitemap -------------------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_the_sitemap_lists_public_work_only(client, db) -> None:
    owner = await make_user(db, "owner")
    private = await make_user(db, "private", profile_visibility="private")
    await make_user(db, "nobody")  # an account without anything published
    shown = await _project(db, owner, "shown")
    official = await _project(db, owner, "official", listing="official")
    draft = await _project(db, owner, "draft", state="draft")
    await _project(db, owner, "unlisted", state="unlisted")
    await _project(db, owner, "removed", taken_down_at=NOW)
    hidden = await _project(db, private, "hidden")
    for number, (project, version) in enumerate(
        [
            (shown, "1.0+1.21"),
            (shown, "1.0 / Forge"),
            (official, "2.0"),
            (official, "2.0"),
            (draft, "3.0"),
            (hidden, "4.0"),
        ]
    ):
        at = NOW - timedelta(days=number)
        db.add(
            ProjectRelease(id=f"r{number}", project_id=project.id, version=version, published_at=at)
        )
    await db.commit()
    client.headers.pop("X-CSRF-Token", None)
    response = await client.get(f"{API}/public/sitemap")
    assert response.status_code == 200 and "max-age" in response.headers["cache-control"]
    assert {entry["path"] for entry in response.json()} == {
        "/user/owner",
        "/user/owner/shown",
        "/user/owner/shown/releases/1.0%2B1.21",
        "/user/owner/shown/releases/r1",
        "/project/official",
        "/project/official/releases/2.0",
        "/project/official/releases/r3",
    }


@pytest.mark.asyncio
async def test_switching_the_source_counts_as_checking_it(client, db, source) -> None:
    owner = await make_user(db, "owner")
    project = await _project(db, owner)
    await sign_in(client, db, owner)
    url = f"{API}/projects/{project.id}/releases"
    for name in ("github", "modrinth", "github", "modrinth", "github"):
        assert (await client.put(f"{url}/source", json={"source": name})).status_code == 200
    assert (await client.post(f"{url}/import")).status_code == 200
    asked = len(source.asked)
    assert (await client.put(f"{url}/source", json={"source": "modrinth"})).status_code == 429
    assert (await client.post(f"{url}/import")).status_code == 429
    assert (await client.put(f"{url}/source", json={"source": None})).status_code == 200
    assert len(source.asked) == asked
