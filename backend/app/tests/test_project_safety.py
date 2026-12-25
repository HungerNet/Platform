"""What people can't do to projects: other people's, the directory's and the server's."""

from __future__ import annotations

import pytest
from fastapi import HTTPException

from app.api.v1.endpoints.projects import get_project
from app.core.config import settings
from app.db.models import Project, ProjectMember, ProjectReport, Team, TeamMember
from app.services import project_service, throttle
from app.services.project_service import load_project, unique_slug
from app.services.project_stats import github_headers, github_repo, modrinth_slug
from app.tests.helpers import listed, make_user, png, sign_in

API = "/api/v1"


async def _project(db, owner, slug: str = "tool", **values) -> Project:
    defaults = {"title": slug.title(), "description": "A tool.", "state": "published"}
    project = Project(slug=slug, **(defaults | {"listing": "official"} | values))
    project.members = [ProjectMember(user_id=owner.id, role="owner")]
    db.add(project)
    await db.commit()
    return project


@pytest.mark.asyncio
async def test_only_the_owner_deletes_a_project_and_only_in_sudo_mode(client, db) -> None:
    owner, admin = await make_user(db, "owner"), await make_user(db, "admin")
    team = Team(slug="crew", name="Crew", members=[TeamMember(user_id=admin.id, role="admin")])
    db.add(team)
    await db.flush()
    project = await _project(db, owner, team_id=team.id)
    url = f"{API}/projects/{project.id}"

    await sign_in(client, db, admin, sudo=True, app="hungernet")
    detail = (await client.get(f"{url}/edit")).json()
    assert detail["viewer_role"] == "owner" and detail["can_delete"] is False
    assert (await client.delete(url)).status_code == 403

    await sign_in(client, db, owner, app="hungernet")
    assert (await client.get(f"{url}/edit")).json()["can_delete"] is True
    assert (await client.delete(url)).json()["code"] == "sudo_required"
    await sign_in(client, db, owner, sudo=True, app="hungernet")
    assert (await client.delete(url)).status_code == 204


@pytest.mark.asyncio
async def test_a_team_is_given_away_or_deleted_only_in_sudo_mode(client, db) -> None:
    owner = await make_user(db, "owner")
    db.add(Team(slug="crew", name="Crew", members=[TeamMember(user_id=owner.id, role="owner")]))
    await db.commit()
    await sign_in(client, db, owner, app="hungernet")
    url = f"{API}/teams/crew"
    assert (await client.delete(url)).json()["code"] == "sudo_required"
    handed = await client.post(f"{url}/owner", json={"username": "owner"})
    assert handed.json()["code"] == "sudo_required"


def _write(**values) -> dict:
    return {"title": "Tool", "description": "A tool.", "slug": "tool", "links": {}} | values


@pytest.mark.asyncio
async def test_moderators_hear_when_an_official_project_changes(client, db) -> None:
    editor = await make_user(db, "editor")
    project = await _project(db, editor, github_url="https://github.com/x/tool")
    url = f"{API}/projects/{project.id}"
    links = {"github": "https://github.com/x/tool"}
    await sign_in(client, db, editor, app="hungernet")

    async def queue() -> list[str]:
        rows = await db.scalars(
            ProjectReport.__table__.select().with_only_columns(ProjectReport.details)
        )
        return list(rows)

    async def save(**values) -> None:
        saved = await client.put(url, json=_write(links=links, **values))
        assert saved.status_code == 200, saved.text

    # Ordinary updates are nobody's business.
    await save(description="A better tool.", body="See https://github.com/x/tool/wiki.")
    release = {"version": "1.0", "download_url": "https://github.com/x/tool/releases/1.jar"}
    assert (await client.post(f"{url}/releases", json=release)).status_code == 201
    assert await queue() == []

    links["github"] = "https://github.com/y/other"
    await save(title="Other", body="Get it at https://evil.example/x")
    release = {"version": "1.1", "download_url": "https://evil.test/1.jar"}
    assert (await client.post(f"{url}/releases", json=release)).status_code == 201
    [details] = await queue()  # one entry, with everything
    assert "Title: Tool -> Other" in details
    assert "https://github.com/x/tool -> https://github.com/y/other" in details
    assert "evil.example" in details and "https://evil.test/1.jar" in details


@pytest.mark.asyncio
async def test_who_may_list_directly_is_not_reviewed(client, db) -> None:
    trusted = await make_user(db, "trusted", "projects.official")
    project = await _project(db, trusted)
    personal = await _project(db, trusted, "mine2", listing="personal")
    await sign_in(client, db, trusted, app="hungernet")
    for item in (project, personal):
        saved = await client.put(f"{API}/projects/{item.id}", json=_write(title="New", slug=None))
        assert saved.status_code == 200, saved.text
    assert (await db.scalars(ProjectReport.__table__.select())).all() == []


@pytest.mark.asyncio
async def test_the_directory_comes_in_pages(client, db) -> None:
    owner = await make_user(db, "owner")
    for number in range(5):
        await _project(db, owner, f"tool-{number}", title="Tool", body="Long. " * 100)
    seen: list[str] = []
    for offset in (0, 2, 4):
        page = await client.get(f"{API}/projects", params={"limit": 2, "offset": offset})
        assert page.headers["x-total-count"] == "5"
        assert all(item["body"] is None for item in page.json())
        seen += [item["slug"] for item in page.json()]
    assert sorted(seen) == [f"tool-{number}" for number in range(5)]
    assert (await client.get(f"{API}/projects", params={"limit": 1000})).status_code == 422
    assert (await get_project("tool-1", None, db)).body


@pytest.mark.asyncio
async def test_searching_takes_the_text_literally(db) -> None:
    owner = await make_user(db, "owner")
    await _project(db, owner, "plain", title="Plain")
    await _project(db, owner, "sale", title="100% off_line")
    assert [item.slug for item in await listed(db, q="%")] == ["sale"]
    assert [item.slug for item in await listed(db, q="_")] == ["sale"]


@pytest.mark.asyncio
async def test_addresses_that_mean_something_else_are_not_given_out(db) -> None:
    owner = await make_user(db, "owner")
    project = await _project(db, owner)
    for taken in ("mine", "meta", "pins", project.id):
        assert await unique_slug(db, taken) == f"{taken}-2"
    # One from before that: the id still finds the right project.
    await _project(db, owner, project.id)
    assert (await load_project(db, project.id)).slug == "tool"


@pytest.mark.asyncio
async def test_pictures_count_towards_the_owner(client, db, tmp_path, monkeypatch) -> None:
    monkeypatch.setattr(settings, "avatar_storage_dir", tmp_path)
    owner, helper = await make_user(db, "owner"), await make_user(db, "helper")
    project = await _project(db, owner)
    project.members.append(ProjectMember(user_id=helper.id, role="maintainer"))
    await db.commit()
    await sign_in(client, db, helper, app="hungernet")
    url = f"{API}/projects/{project.id}/images"
    assert (await client.post(url, content=png())).status_code == 201
    monkeypatch.setattr(settings, "media_quota_mb", 0)
    full = await client.post(url, content=png())
    assert full.status_code == 413 and full.json()["code"] == "storage_full"
    monkeypatch.setattr(settings, "media_quota_mb", 500)

    async def never(*_args, **_kwargs) -> bool:
        return False

    monkeypatch.setattr(throttle, "allow", never)
    assert (await client.post(url, content=png())).status_code == 429


@pytest.mark.asyncio
async def test_how_many_projects_one_may_own(db, monkeypatch) -> None:
    monkeypatch.setattr(project_service, "MAX_OWNED_PROJECTS", 1)
    owner = await make_user(db, "owner")
    viewer = project_service.Viewer(owner.id, frozenset())
    await project_service.ensure_can_own_another(db, viewer)
    await _project(db, owner)
    with pytest.raises(HTTPException) as refused:
        await project_service.ensure_can_own_another(db, viewer)
    assert refused.value.status_code == 409


def test_links_only_name_repositories(monkeypatch) -> None:
    from pydantic import SecretStr

    assert github_repo("https://github.com/x/tool.git") == "x/tool"
    for url in ("https://github.com/../user", "https://github.com/x/..", "https://github.com/./x"):
        assert github_repo(url) is None, url
    assert modrinth_slug("https://modrinth.com/mod/..") is None
    monkeypatch.setattr(settings, "github_token", None)
    assert "Authorization" not in github_headers()
    monkeypatch.setattr(settings, "github_token", SecretStr("token"))
    assert github_headers()["Authorization"] == "Bearer token"
