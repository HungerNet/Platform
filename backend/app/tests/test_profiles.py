from __future__ import annotations

import pytest
from fastapi import HTTPException
from pydantic import ValidationError
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.endpoints import public, teams
from app.api.v1.endpoints.admin_user_reports import list_user_reports, resolve_user_report
from app.api.v1.endpoints.project_community import add_star, create_release
from app.api.v1.endpoints.projects import change_project_listing, list_projects
from app.db.models import Project, User
from app.schemas.project import (
    ProjectListingRequest,
    ReleaseWriteRequest,
    ReportResolveRequest,
)
from app.schemas.public import UserReportRequest
from app.schemas.team import TeamMemberRequest, TeamWriteRequest
from app.schemas.user import UserUpdateRequest
from app.services import badges
from app.tests.helpers import accept_invitations
from app.tests.test_project_community import _published
from app.tests.test_projects import _people


async def _set(db: AsyncSession, username: str, **values: object) -> None:
    await db.execute(update(User).where(User.username == username).values(**values))
    await db.commit()
    db.expire_all()


def test_profile_fields_validate() -> None:
    payload = UserUpdateRequest(
        profile_links=[
            {"kind": "github", "url": " https://github.com/someone "},
            {"kind": "website", "url": "https://example.com", "label": "  "},
        ],
        profile_readme="  # Hi  ",
        accent_color="#AABBCC",
    )
    assert payload.profile_links is not None
    assert payload.profile_links[0].url == "https://github.com/someone"
    assert payload.profile_links[1].label is None
    assert payload.profile_readme == "# Hi"
    assert payload.accent_color == "#aabbcc"
    assert UserUpdateRequest(accent_color=None).accent_color is None

    for bad in (
        {"profile_links": [{"kind": "myspace", "url": "https://example.com"}]},
        {"profile_links": [{"kind": "website", "url": "javascript:alert(1)"}]},
        {"profile_links": [{"kind": "website", "url": "https://x.dev"}] * 9},
        {"profile_links": None},
        {"accent_color": "red"},
        {"show_starred": None},
    ):
        with pytest.raises(ValidationError):
            UserUpdateRequest(**bad)


@pytest.mark.asyncio
async def test_profile_badges_stats_and_privacy(db) -> None:
    _, trusted, _, member = await _people(db)
    project = await _published(db, trusted, "Official thing")
    await change_project_listing(project.id, ProjectListingRequest(listing="official"), trusted, db)
    await add_star(project.id, member, db)
    await db.execute(
        update(Project)
        .where(Project.id == project.id)
        .values(stats={"modrinth": {"downloads": 1234}})
    )
    await public.follow("trusted", member, db)
    await _set(
        db,
        "trusted",
        profile_links=[{"kind": "github", "url": "https://github.com/trusted"}],
        profile_readme="Hello",
        accent_color="#123456",
    )

    profile = await public.public_profile("Trusted", db)
    assert [badge.key for badge in profile.badges] == ["official_creator", "early_member"]
    assert profile.stats.projects == 1
    assert profile.stats.stars == 1
    assert profile.stats.downloads == 1234
    assert profile.stats.followers == 1
    assert profile.links[0].kind == "github" and profile.readme == "Hello"
    assert profile.accent_color == "#123456" and profile.joined_at is not None
    assert profile.presence is not None

    curator = await public.public_profile("curator", db)
    assert "staff" in [badge.key for badge in curator.badges]

    # Hiding presence, stars and teams.
    await teams.create_team(TeamWriteRequest(name="Crew"), member, db)
    assert [p.slug for p in await list_projects(starred_by="member", db=db)] == ["official-thing"]
    assert [t.slug for t in await teams.list_teams(member="member", db=db)] == ["crew"]
    await _set(db, "member", show_starred=False, show_teams=False, show_presence=False)
    hidden = await public.public_profile("member", db)
    assert hidden.presence is None and hidden.custom_status is None
    assert not hidden.show_starred and not hidden.show_teams
    assert await list_projects(starred_by="member", db=db) == []
    assert await teams.list_teams(member="member", db=db) == []
    kinds = {item.kind for item in await public.profile_activity("member", 20, db)}
    assert "starred" not in kinds and "joined_team" not in kinds

    await _set(db, "member", profile_visibility="private")
    with pytest.raises(HTTPException) as missing:
        await public.public_profile("member", db)
    assert missing.value.status_code == 404


@pytest.mark.asyncio
async def test_follow_and_feed(db) -> None:
    _, trusted, newcomer, member = await _people(db)

    state = await public.follow("trusted", member, db)
    assert state.following and state.followers == 1
    assert (await public.follow("trusted", member, db)).followers == 1  # idempotent
    await public.follow("trusted", newcomer, db)
    assert (await public.get_follow("trusted", member, db)).followers == 2
    with pytest.raises(HTTPException) as own:
        await public.follow("member", member, db)
    assert own.value.status_code == 422

    followers = await public.profile_followers("trusted", db)
    assert {person.username for person in followers} == {"member", "newcomer"}
    assert [p.username for p in await public.profile_following("member", db)] == ["trusted"]

    project = await _published(db, trusted, "Feed thing")
    await create_release(project.id, ReleaseWriteRequest(version="1.0.0"), trusted, db)
    await teams.create_team(TeamWriteRequest(name="Makers"), trusted, db)
    await teams.invite_team_member("makers", TeamMemberRequest(username="newcomer"), trusted, db)
    await accept_invitations(db, newcomer)
    await add_star(project.id, trusted, db)

    feed = await public.following_feed(30, member, db)
    kinds = [item.kind for item in feed]
    assert {"published", "release", "joined_team", "starred"} <= set(kinds)
    assert all(item.actor.username == "trusted" for item in feed)
    assert [item.at for item in feed] == sorted((item.at for item in feed), reverse=True)
    release = next(item for item in feed if item.kind == "release")
    assert release.version == "1.0.0" and release.project and release.project.slug == "feed-thing"

    unfollowed = await public.unfollow("trusted", member, db)
    assert not unfollowed.following and unfollowed.followers == 1
    assert await public.following_feed(30, member, db) == []


@pytest.mark.asyncio
async def test_profile_reports(db) -> None:
    moderator, trusted, _, member = await _people(db)
    request = UserReportRequest(reason="impersonation", details="  Pretends to be staff ")

    with pytest.raises(HTTPException) as own:
        await public.report_profile("member", request, member, db)
    assert own.value.status_code == 422

    await public.report_profile("trusted", request, member, db)
    with pytest.raises(HTTPException) as again:
        await public.report_profile("trusted", request, member, db)
    assert again.value.status_code == 409

    reports = await list_user_reports("open", None, moderator, db)
    assert len(reports) == 1
    report = reports[0]
    assert report.user.username == "trusted" and report.reporter == "member"
    assert report.details == "Pretends to be staff"

    done = await resolve_user_report(
        report.id, ReportResolveRequest(status="dismissed", note="Not them"), moderator, db
    )
    assert done.status == "dismissed" and done.resolution_note == "Not them"
    assert await list_user_reports("open", None, moderator, db) == []
    assert len(await list_user_reports("all", trusted.id, moderator, db)) == 1


@pytest.mark.asyncio
async def test_early_member_badge_is_limited(db, monkeypatch) -> None:
    monkeypatch.setattr(badges, "EARLY_MEMBERS", 1)
    await _people(db)
    first = await public.public_profile("curator", db)
    later = await public.public_profile("member", db)
    assert "early_member" in [badge.key for badge in first.badges]
    assert "early_member" not in [badge.key for badge in later.badges]
