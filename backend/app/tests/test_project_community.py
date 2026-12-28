from __future__ import annotations

from datetime import UTC, datetime, timedelta

import httpx
import pytest
from fastapi import HTTPException
from pydantic import ValidationError
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.endpoints import admin_projects, teams
from app.api.v1.endpoints import project_community as community
from app.api.v1.endpoints.admin_projects import (
    delete_project as admin_delete_project,
)
from app.api.v1.endpoints.admin_projects import (
    list_reports,
    moderate_project_listing,
    resolve_report,
    restore_project,
    take_down_project,
)
from app.api.v1.endpoints.projects import (
    change_project_listing,
    change_project_state,
    create_project,
    delete_project,
    directory_meta,
    edit_project,
    game_versions,
    get_project,
    my_projects,
    update_project,
)
from app.core.config import settings
from app.db.models import Project
from app.schemas.project import (
    IdOrderRequest,
    ImageCaptionRequest,
    PinsRequest,
    ProjectLinks,
    ProjectListingRequest,
    ProjectOrderRequest,
    ProjectStateRequest,
    ProjectTeamRequest,
    ReleaseWriteRequest,
    ReportRequest,
    ReportResolveRequest,
    TakedownRequest,
    TaxonomyWriteRequest,
)
from app.schemas.team import TeamMemberRequest, TeamOwnerRequest, TeamRoleRequest, TeamWriteRequest
from app.services import project_stats
from app.tests.helpers import accept_invitations, listed, png
from app.tests.test_projects import _people, _write

PNG = png()


class _Upload:
    """Stands in for a Starlette request with a raw image body."""

    def __init__(self, body: bytes) -> None:
        self.body = body

    async def stream(self):
        yield self.body


async def _published(db: AsyncSession, owner, title: str, **extra: object):
    project = await create_project(_write(title, **extra), owner, db)
    return await change_project_state(project.id, ProjectStateRequest(state="published"), owner, db)


@pytest.mark.asyncio
async def test_stars_count_and_list_by_person(db) -> None:
    _, trusted, newcomer, member = await _people(db)
    project = await _published(db, trusted, "Starry")
    draft = await create_project(_write("Hidden"), trusted, db)

    state = await community.add_star(project.id, member, db)
    assert state.starred and state.star_count == 1
    await community.add_star(project.id, member, db)  # idempotent
    await community.add_star(project.id, newcomer, db)
    assert (await community.get_star(project.id, member, db)).star_count == 2
    assert (await get_project("starry", None, db)).star_count == 2

    with pytest.raises(HTTPException):
        await community.add_star(draft.id, member, db)  # not public

    starred = await listed(db, starred_by="member")
    assert [p.slug for p in starred] == ["starry"]
    assert (await community.remove_star(project.id, member, db)).star_count == 1

    # Stars do not count as an update.
    row = await db.get(Project, project.id)
    assert row is not None
    before = row.updated_at
    await community.add_star(project.id, member, db)
    await db.refresh(row)
    assert row.updated_at == before


@pytest.mark.asyncio
async def test_pins_keep_order_and_only_your_projects(db) -> None:
    _, trusted, newcomer, _ = await _people(db)
    first = await _published(db, trusted, "First")
    second = await _published(db, trusted, "Second")
    theirs = await _published(db, newcomer, "Theirs")

    assert await community.set_pins(PinsRequest(project_ids=[second.id, first.id]), trusted, db)
    assert await community.my_pins(trusted, db) == [second.id, first.id]
    assert [p.slug for p in await listed(db, pinned_by="trusted")] == [
        "second",
        "first",
    ]

    with pytest.raises(HTTPException) as denied:
        await community.set_pins(PinsRequest(project_ids=[theirs.id]), trusted, db)
    assert denied.value.status_code == 403


@pytest.mark.asyncio
async def test_gallery_upload_caption_order_delete(db, tmp_path, monkeypatch) -> None:
    monkeypatch.setattr(settings, "avatar_storage_dir", str(tmp_path))
    moderator, trusted, _, member = await _people(db)
    project = await create_project(_write("Gallery"), trusted, db)

    one = await community.upload_image(project.id, _Upload(PNG), "  Title screen ", trusted, db)
    two = await community.upload_image(project.id, _Upload(PNG), None, trusted, db)
    assert [image.caption for image in two.gallery] == ["Title screen", None]
    first, second = (image.id for image in two.gallery)

    with pytest.raises(HTTPException):
        await community.upload_image(project.id, _Upload(PNG), None, member, db)

    reordered = await community.order_images(
        project.id, IdOrderRequest(ids=[second, first]), trusted, db
    )
    assert [image.id for image in reordered.gallery] == [second, first]
    captioned = await community.caption_image(
        project.id, second, ImageCaptionRequest(caption="Menu"), trusted, db
    )
    assert captioned.gallery[0].caption == "Menu"
    stored = list((tmp_path / "projects").iterdir())
    assert len(stored) == 2

    left = await community.delete_gallery_image(project.id, second, trusted, db)
    assert [image.id for image in left.gallery] == [first]
    assert len(list((tmp_path / "projects").iterdir())) == 1
    assert one.gallery  # the first response already had the image

    await delete_project(project.id, trusted, db)
    assert list((tmp_path / "projects").iterdir()) == []

    # The same when staff deletes it.
    other = await create_project(_write("Other gallery"), trusted, db)
    await community.upload_image(other.id, _Upload(PNG), None, trusted, db)
    assert len(list((tmp_path / "projects").iterdir())) == 1
    await admin_delete_project(other.id, moderator, db)
    assert list((tmp_path / "projects").iterdir()) == []


@pytest.mark.asyncio
async def test_releases_of_a_project(db) -> None:
    _, trusted, _, member = await _people(db)
    project = await create_project(_write("Versioned"), trusted, db)
    older = await community.create_release(
        project.id,
        ReleaseWriteRequest(
            version="1.0.0",
            notes="First!",
            published_at=datetime.now(UTC) - timedelta(days=2),
        ),
        trusted,
        db,
    )
    newer = await community.create_release(
        project.id,
        ReleaseWriteRequest(
            version="1.1.0-beta",
            channel="beta",
            download_url="https://example.com/1.1.jar",
        ),
        trusted,
        db,
    )
    assert newer.channel == "beta"

    # Drafts' releases are private; editors still see them.
    with pytest.raises(HTTPException):
        await community.public_releases("versioned", db)
    with pytest.raises(HTTPException):
        await community.public_release("versioned", "1.0.0", db)
    assert [r.version for r in await community.editor_releases(project.id, trusted, db)] == [
        "1.1.0-beta",
        "1.0.0",
    ]
    with pytest.raises(HTTPException):
        await community.create_release(project.id, ReleaseWriteRequest(version="x"), member, db)

    await change_project_state(project.id, ProjectStateRequest(state="published"), trusted, db)
    edited = await community.update_release(
        project.id, older.id, ReleaseWriteRequest(version="1.0.1", notes="Fixed"), trusted, db
    )
    assert edited.version == "1.0.1" and edited.published_at == older.published_at
    await community.delete_release(project.id, newer.id, trusted, db)
    assert [r.version for r in await community.public_releases("versioned", db)] == ["1.0.1"]

    # One of them, by version (the newest, if several share it) or by id.
    again = await community.create_release(
        project.id, ReleaseWriteRequest(version="1.0.1", title="For Fabric"), trusted, db
    )
    assert (await community.public_release("versioned", "1.0.1", db)).id == again.id
    assert (await community.public_release("versioned", older.id, db)).notes == "Fixed"
    with pytest.raises(HTTPException) as missing:
        await community.public_release("versioned", "9", db)
    assert missing.value.status_code == 404

    with pytest.raises(ValueError):
        ReleaseWriteRequest(version="2", channel="nightly")


@pytest.mark.asyncio
async def test_reports_takedown_and_restore(db) -> None:
    moderator, trusted, newcomer, member = await _people(db)
    project = await _published(db, trusted, "Sketchy")
    await change_project_listing(project.id, ProjectListingRequest(listing="official"), trusted, db)

    with pytest.raises(HTTPException) as own:
        await community.report_project(project.id, ReportRequest(reason="spam"), trusted, db)
    assert own.value.status_code == 422
    await community.report_project(
        project.id, ReportRequest(reason="malware", details="Ships a miner"), member, db
    )
    with pytest.raises(HTTPException) as twice:
        await community.report_project(project.id, ReportRequest(reason="spam"), member, db)
    assert twice.value.status_code == 409
    await community.report_project(project.id, ReportRequest(reason="spam"), newcomer, db)

    queue = await list_reports("open", None, moderator, db)
    assert {(r.reporter, r.reason) for r in queue} == {("member", "malware"), ("newcomer", "spam")}
    dismissed = await resolve_report(
        next(r.id for r in queue if r.reporter == "newcomer"),
        ReportResolveRequest(status="dismissed", note="Not spam"),
        moderator,
        db,
    )
    assert dismissed.status == "dismissed"

    down = await take_down_project(
        project.id, TakedownRequest(reason="Contains malware"), moderator, db
    )
    assert down.takedown_reason == "Contains malware" and down.taken_down_at is not None
    assert await list_reports("open", None, moderator, db) == []
    # Gone everywhere public, still visible to its owner.
    with pytest.raises(HTTPException):
        await get_project("sketchy", None, db)
    assert await listed(db) == []
    assert await listed(db, owner="trusted") == []
    assert (await directory_meta(db)).total == 0
    assert (await edit_project(project.id, trusted, db)).takedown_reason == "Contains malware"
    with pytest.raises(HTTPException):
        await community.add_star(project.id, member, db)

    await restore_project(project.id, moderator, db)
    assert (await get_project("sketchy", None, db)).slug == "sketchy"


@pytest.mark.asyncio
async def test_declined_listing_carries_a_note_until_requested_again(db) -> None:
    moderator, _, newcomer, _ = await _people(db)
    project = await _published(db, newcomer, "Hopeful")
    await change_project_listing(
        project.id, ProjectListingRequest(listing="official"), newcomer, db
    )
    declined = await moderate_project_listing(
        project.id,
        ProjectListingRequest(listing="personal", note="Add screenshots and a description"),
        moderator,
        db,
    )
    assert declined.listing == "personal"
    seen = await edit_project(project.id, newcomer, db)
    assert seen.listing_note == "Add screenshots and a description"
    # The public never sees moderator notes.
    assert "listing_note" not in (await get_project("hopeful", None, db)).model_dump()

    again = await change_project_listing(
        project.id, ProjectListingRequest(listing="official"), newcomer, db
    )
    assert again.listing == "requested" and again.listing_note is None


@pytest.mark.asyncio
async def test_live_stats_are_cached_and_keep_old_numbers_on_failure(db, monkeypatch) -> None:
    _, trusted, _, _ = await _people(db)
    project = await create_project(
        _write(
            "Linked",
            links=ProjectLinks(
                github="https://github.com/HungerNet/Vigil",
                modrinth="https://modrinth.com/mod/vigil/versions",
            ),
        ),
        trusted,
        db,
    )
    await change_project_state(project.id, ProjectStateRequest(state="published"), trusted, db)
    calls: list[str] = []

    async def github(_client, repo):
        calls.append(repo)
        return {"url": f"https://github.com/{repo}", "stars": 42, "forks": 3}

    async def modrinth(_client, slug):
        calls.append(slug)
        return {"url": f"https://modrinth.com/project/{slug}", "downloads": 1000}

    monkeypatch.setattr(project_stats, "fetch_github", github)
    monkeypatch.setattr(project_stats, "fetch_modrinth", modrinth)
    edited = await db.scalar(select(Project.updated_at).where(Project.id == project.id))
    stats = await community.project_stats("linked", db)
    assert stats.github and stats.github.stars == 42
    # Looking at a project isn't editing it.
    assert await db.scalar(select(Project.updated_at).where(Project.id == project.id)) == edited
    assert stats.modrinth and stats.modrinth.downloads == 1000
    assert calls == ["HungerNet/Vigil", "vigil"]

    await community.project_stats("linked", db)
    assert len(calls) == 2  # cached

    async def broken(_client, _value):
        raise project_stats.httpx.ConnectError("down")

    monkeypatch.setattr(project_stats, "fetch_github", broken)
    row = await db.get(Project, project.id)
    assert row is not None
    row.stats_fetched_at = datetime.now(UTC) - timedelta(hours=2)
    await db.commit()
    stale = await community.project_stats("linked", db)
    assert stale.github and stale.github.stars == 42  # previous numbers kept

    assert project_stats.github_repo("https://github.com/a/b.git") == "a/b"
    assert project_stats.modrinth_slug("https://modrinth.com/plugin/x?tab=1") == "x"
    assert project_stats.github_repo("https://example.com/a/b") is None


@pytest.mark.asyncio
async def test_stars_elsewhere_count_for_official_projects(db, sessions, monkeypatch) -> None:
    _, trusted, _, member = await _people(db)
    links = ProjectLinks(
        github="https://github.com/HungerNet/Vigil", modrinth="https://modrinth.com/mod/vigil"
    )
    linked = await _published(db, trusted, "Linked", links=links)
    plain = await _published(db, trusted, "Plain")
    for project in (linked, plain):
        await change_project_listing(
            project.id, ProjectListingRequest(listing="official"), trusted, db
        )
    personal = await _published(db, trusted, "Personal", links=links)
    await community.add_star(plain.id, member, db)

    async def github(_client, repo):
        return {"url": f"https://github.com/{repo}", "stars": 40}

    async def modrinth(_client, slug):
        return {"url": f"https://modrinth.com/project/{slug}", "followers": 2}

    monkeypatch.setattr(project_stats, "fetch_github", github)
    monkeypatch.setattr(project_stats, "fetch_modrinth", modrinth)
    # Only the official one with links, and not again right away.
    assert await project_stats.run_due(sessions) == 1
    assert await project_stats.run_due(sessions) == 0
    db.expire_all()

    assert (await get_project("linked", None, db)).star_count == 42
    assert [p.slug for p in await listed(db, sort="stars")] == ["linked", "plain"]
    assert (await community.add_star(linked.id, member, db)).star_count == 43
    assert (await community.remove_star(linked.id, member, db)).star_count == 42

    # Nobody checked where a personal project links to.
    await community.project_stats("personal", db)
    assert (await get_project("personal", None, db)).star_count == 0
    assert (await community.get_star(personal.id, member, db)).star_count == 0

    # Another repository's stars don't stay.
    other = ProjectLinks(github="https://github.com/HungerNet/Other")
    await update_project(linked.id, _write("Linked", links=other), trusted, db)
    assert (await get_project("linked", None, db)).star_count == 0
    await community.project_stats("linked", db)
    assert (await get_project("linked", None, db)).star_count == 40


@pytest.mark.asyncio
async def test_minecraft_versions_to_choose_from(db, monkeypatch) -> None:
    from app.services import minecraft_versions

    monkeypatch.setattr(minecraft_versions, "_versions", [])
    monkeypatch.setattr(minecraft_versions, "_ask_again_at", None)
    manifest = {
        "versions": [
            {"id": "26w50a", "type": "snapshot"},
            {"id": "26.4.1", "type": "release"},
            {"id": "1.0", "type": "release"},
            {"id": "b1.7.3", "type": "old_beta"},
        ]
    }
    status, asked = 503, []

    def answer(request: httpx.Request) -> httpx.Response:
        asked.append(request.url)
        return httpx.Response(status, json=manifest)

    client = httpx.AsyncClient
    monkeypatch.setattr(
        minecraft_versions.httpx,
        "AsyncClient",
        lambda **options: client(transport=httpx.MockTransport(answer), **options),
    )
    _, trusted, _, _ = await _people(db)
    await _published(db, trusted, "Known", game_versions=["1.8.9"])
    # An outage: what projects here have, without asking for every visitor.
    assert await game_versions(db) == ["1.8.9"]
    assert await game_versions(db) == ["1.8.9"]
    assert len(asked) == 1
    status = 200
    monkeypatch.setattr(minecraft_versions, "_ask_again_at", None)
    assert await game_versions(db) == ["26.4.1", "1.0"]


@pytest.mark.asyncio
async def test_moderators_arrange_the_directory(db) -> None:
    _, trusted, _, moderator = await _people(db)
    ids = {}
    # Each is newer than the one before.
    for day, title in enumerate(("Alpha", "Beta", "Gamma", "Own"), start=1):
        project = await _published(db, trusted, title)
        if title != "Own":
            await change_project_listing(
                project.id, ProjectListingRequest(listing="official"), trusted, db
            )
        await db.execute(
            update(Project)
            .where(Project.id == project.id)
            .values(updated_at=datetime(2026, 1, day, tzinfo=UTC))
        )
        ids[project.slug] = project.id
    await db.commit()

    async def slugs(**filters) -> list[str]:
        return [p.slug for p in await listed(db, **filters)]

    assert await slugs() == ["gamma", "beta", "alpha"]

    async def arrange(*names: str) -> list[str]:
        order = ProjectOrderRequest(project_ids=[ids[name] for name in names])
        return [p.slug for p in await admin_projects.order_directory(order, moderator, db)]

    # What nobody placed (it's new, say) comes last.
    assert await arrange("alpha", "gamma") == ["alpha", "gamma", "beta"]
    assert await slugs() == ["alpha", "gamma", "beta"]
    assert await slugs(limit=1, offset=1) == ["gamma"]
    # Only where nothing else was asked for, and only in the directory. Nothing was updated.
    assert await slugs(sort="updated") == ["gamma", "beta", "alpha"]
    assert await slugs(owner="trusted") == ["own", "gamma", "beta", "alpha"]
    assert await arrange("beta") == ["beta", "gamma", "alpha"]
    assert await arrange() == ["gamma", "beta", "alpha"]


@pytest.mark.asyncio
async def test_what_projects_work_with(db, monkeypatch) -> None:
    _, trusted, _, moderator = await _people(db)
    modrinth_versions = [
        {"loaders": ["fabric"], "game_versions": ["1.20.1", "1.9"], "version_number": "2"},
        {"loaders": ["paper", "iris"], "game_versions": ["1.21.4", "25w14a"]},
    ]

    def answer(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/version"):
            return httpx.Response(200 if modrinth_versions else 503, json=modrinth_versions)
        return httpx.Response(200, json={"slug": "linked", "downloads": 1, "followers": 0})

    client = httpx.AsyncClient
    monkeypatch.setattr(
        project_stats.httpx,
        "AsyncClient",
        lambda **options: client(transport=httpx.MockTransport(answer), **options),
    )
    links = ProjectLinks(modrinth="https://modrinth.com/mod/linked")
    linked = await _published(db, trusted, "Linked", links=links)
    chosen = await _published(
        db, trusted, "Chosen", loaders=["quilt", "fabric"], game_versions=["1.21.4", "26.1"]
    )
    await _published(db, trusted, "Neither")
    await _published(db, trusted, "Personal", loaders=["forge"], game_versions=["1.8.9"])
    for project in (linked, chosen):
        await change_project_listing(
            project.id, ProjectListingRequest(listing="official"), trusted, db
        )
    await community.project_stats("linked", db)

    async def slugs(**filters) -> list[str]:
        return [p.slug for p in await listed(db, sort="title", **filters)]

    assert await slugs(loader="fabric") == ["chosen", "linked"]
    assert await slugs(game_version="1.21.4") == ["chosen", "linked"]
    # Linked has Fabric, and 1.21.4, but not Fabric for 1.21.4.
    assert await slugs(loader="fabric", game_version="1.21.4") == ["chosen"]
    assert await slugs(loader="paper", game_version="1.21.4") == ["linked"]
    assert await slugs(loader="forge") == []
    assert await slugs(loader="forge", owner="trusted") == ["personal"]

    meta = await directory_meta(db)
    assert {item.key: item.count for item in meta.loaders if item.count} == {
        "fabric": 2,
        "quilt": 1,
        "paper": 1,
    }
    # Newest first by number, and no snapshots.
    assert meta.game_versions == ["26.1", "1.21.4", "1.20.1", "1.9"]

    page = (await get_project("linked", None, db)).compatibility
    assert page is not None
    assert [loader.name for loader in page.loaders] == ["Fabric", "Paper"]
    assert page.game_versions == ["1.21.4", "1.20.1", "1.9"]
    assert (await get_project("neither", None, db)).compatibility is None

    # Modrinth gave no versions this time: keep them.
    kept, modrinth_versions[:] = list(modrinth_versions), []
    await db.execute(update(Project).values(stats_fetched_at=None))
    await community.project_stats("linked", db)
    assert await slugs(loader="paper") == ["linked"]
    modrinth_versions[:] = kept

    # An older site doesn't send them; an empty list clears them. A link that is gone takes its
    # versions along.
    await update_project(chosen.id, _write("Chosen"), trusted, db)
    assert await slugs(loader="quilt") == ["chosen"]
    saved = await update_project(
        chosen.id, _write("Chosen", loaders=[], game_versions=[]), trusted, db
    )
    assert saved.loaders == [] and saved.compatibility is None
    await update_project(linked.id, _write("Linked"), trusted, db)
    assert await slugs(loader="fabric") == []

    # Lists have the loaders for the cards; the versions would make them long.
    await update_project(chosen.id, _write("Chosen", loaders=["quilt"]), trusted, db)
    card = next(p for p in await listed(db, owner="trusted") if p.slug == "chosen")
    assert card.compatibility.loaders[0].name == "Quilt"

    # Loaders aren't tags.
    for name in ("Fabric", "data pack", "neoforge"):
        with pytest.raises(HTTPException) as refused:
            await admin_projects.create_taxonomy(
                "tags", TaxonomyWriteRequest(name=name), moderator, db
            )
        assert refused.value.status_code == 422

    for wrong in ({"loaders": ["minecraft"]}, {"game_versions": ["latest"]}):
        with pytest.raises(ValidationError):
            _write("Wrong", **wrong)


@pytest.mark.asyncio
async def test_teams_share_projects(db) -> None:
    moderator, trusted, newcomer, member = await _people(db)
    team = await teams.create_team(TeamWriteRequest(name="Hunger Devs"), trusted, db)
    assert team.slug == "hunger-devs" and team.viewer_role == "owner"
    with pytest.raises(HTTPException):
        await teams.create_team(TeamWriteRequest(name="Hunger Devs"), newcomer, db)

    await teams.invite_team_member(
        "hunger-devs", TeamMemberRequest(username="newcomer"), trusted, db
    )
    await accept_invitations(db, newcomer)
    with pytest.raises(HTTPException):
        # Members cannot add people.
        await teams.invite_team_member(
            "hunger-devs", TeamMemberRequest(username="member"), newcomer, db
        )

    project = await _published(db, trusted, "Team Thing")
    with pytest.raises(HTTPException):
        await update_project(project.id, _write("Team Thing v2"), newcomer, db)

    moved = await community.set_project_team(
        project.id, ProjectTeamRequest(team="hunger-devs"), trusted, db
    )
    assert moved.team and moved.team.slug == "hunger-devs"
    assert moved.creator == "Hunger Devs"
    # Team members edit team projects and see them in "My projects".
    await update_project(project.id, _write("Team Thing v2"), newcomer, db)
    assert [p.slug for p in await my_projects(newcomer, db)] == ["team-thing"]
    assert [p.slug for p in await listed(db, team="hunger-devs")] == ["team-thing"]
    # ... but only admins act as owners.
    with pytest.raises(HTTPException):
        await change_project_listing(
            project.id, ProjectListingRequest(listing="personal"), newcomer, db
        )
    await teams.change_team_role(
        "hunger-devs", "newcomer", TeamRoleRequest(role="admin"), trusted, db
    )
    await change_project_listing(
        project.id, ProjectListingRequest(listing="personal"), newcomer, db
    )

    # Someone outside the team cannot move a project into it.
    theirs = await _published(db, member, "Outsider")
    with pytest.raises(HTTPException):
        await community.set_project_team(
            theirs.id, ProjectTeamRequest(team="hunger-devs"), member, db
        )

    assert [t.slug for t in await teams.list_teams("newcomer", db)] == ["hunger-devs"]
    transferred = await teams.transfer_team(
        "hunger-devs", TeamOwnerRequest(username="newcomer"), trusted, db
    )
    assert {p.username: p.role for p in transferred.members} == {
        "newcomer": "owner",
        "trusted": "admin",
    }
    with pytest.raises(HTTPException):
        await teams.remove_team_member("hunger-devs", "newcomer", newcomer, db)
    await teams.remove_team_member("hunger-devs", "trusted", trusted, db)  # leave

    await teams.delete_team("hunger-devs", newcomer, db)
    left = await edit_project(project.id, trusted, db)
    assert left.team is None and left.viewer_role == "owner"
    assert moderator  # moderators are covered by can_moderate


@pytest.mark.asyncio
async def test_report_with_a_live_user_row(db) -> None:
    """Endpoints receive ORM users in production. Loading a project refreshes its members'
    rows, so a member reporting their own project must get a clean 422, not a crash."""
    from sqlalchemy import select
    from sqlalchemy.orm import selectinload

    from app.api.v1.endpoints.projects import invite_project_member
    from app.db.models import Role, User
    from app.schemas.project import ProjectMemberRequest

    _, trusted, _, viewer = await _people(db)
    project = await _published(db, trusted, "Live Row")
    await invite_project_member(project.id, ProjectMemberRequest(username="member"), trusted, db)
    await accept_invitations(db, viewer)
    member = await db.scalar(
        select(User)
        .where(User.username == "member")
        .options(
            selectinload(User.roles).selectinload(Role.permissions),
            selectinload(User.permissions),
        )
    )
    assert member is not None
    with pytest.raises(HTTPException) as own:
        await community.report_project(project.id, ReportRequest(reason="other"), member, db)
    assert own.value.status_code == 422
