from __future__ import annotations

import pytest
from fastapi import HTTPException
from sqlalchemy import select
from starlette.requests import Request

from app.api.v1.endpoints import teams
from app.api.v1.endpoints.admin.users import delete_user, user_deletion_plan
from app.api.v1.endpoints.projects import create_project, edit_project, invite_project_member
from app.api.v1.endpoints.users import account_deletion_plan, delete_own_account
from app.db.models import AuditEvent, EmailMessage, Project, Team, TeamMember, User
from app.schemas.project import ProjectMemberRequest
from app.schemas.team import TeamMemberRequest, TeamOwnerRequest, TeamWriteRequest
from app.schemas.user import AccountDeleteRequest
from app.tests.helpers import accept_invitations
from app.tests.test_projects import _people, _write


def _request() -> Request:
    return Request(
        {
            "type": "http",
            "method": "POST",
            "path": "/api/v1/users/me/delete",
            "headers": [(b"origin", b"https://account.hungernet.dev")],
        }
    )


@pytest.mark.asyncio
async def test_deleting_your_account_takes_owned_projects_and_solo_teams(db) -> None:
    _, trusted, newcomer, _ = await _people(db)
    mine = await create_project(_write("Mine"), trusted, db)
    theirs = await create_project(_write("Theirs"), newcomer, db)
    await invite_project_member(theirs.id, ProjectMemberRequest(username="trusted"), newcomer, db)
    await accept_invitations(db, trusted)
    await teams.create_team(TeamWriteRequest(name="Solo"), trusted, db)

    plan = await account_deletion_plan(trusted, db)
    assert [project.title for project in plan.projects] == ["Mine"]
    assert [team.slug for team in plan.teams] == ["solo"]
    assert plan.blocking_teams == []
    assert plan.blocked is False

    with pytest.raises(HTTPException) as error:
        await delete_own_account(AccountDeleteRequest(username="newcomer"), _request(), trusted, db)
    assert error.value.status_code == 422

    response = await delete_own_account(
        AccountDeleteRequest(username="@Trusted"), _request(), trusted, db
    )
    assert response.status_code == 204
    cookies = response.headers.getlist("set-cookie")
    assert any(cookie.startswith("hungernet_session=") for cookie in cookies)

    assert await db.scalar(select(User).where(User.username == "trusted")) is None
    assert await db.get(Project, mine.id) is None
    assert await db.scalar(select(Team).where(Team.slug == "solo")) is None
    # A project they only maintained stays with its owner.
    kept = await edit_project(theirs.id, newcomer, db)
    assert {person.username: person.role for person in kept.owners} == {"newcomer": "owner"}
    event = await db.scalar(select(AuditEvent).where(AuditEvent.action == "user.self_deleted"))
    assert event is not None and event.actor_user_id is None
    assert "trusted" not in (event.details or "")


@pytest.mark.asyncio
async def test_shared_teams_and_the_last_superuser_block_deletion(db) -> None:
    moderator, trusted, newcomer, _ = await _people(db)
    await teams.create_team(TeamWriteRequest(name="Crew"), trusted, db)
    await teams.invite_team_member("crew", TeamMemberRequest(username="newcomer"), trusted, db)
    await accept_invitations(db, newcomer)

    plan = await account_deletion_plan(trusted, db)
    assert [team.slug for team in plan.blocking_teams] == ["crew"]
    assert plan.blocking_teams[0].members == 2
    assert plan.blocked is True
    with pytest.raises(HTTPException) as error:
        await delete_own_account(AccountDeleteRequest(username="trusted"), _request(), trusted, db)
    assert error.value.status_code == 409
    assert "Crew" in error.value.detail

    # Once the team is handed on, nothing stands in the way.
    await teams.transfer_team("crew", TeamOwnerRequest(username="newcomer"), trusted, db)
    assert (await account_deletion_plan(trusted, db)).blocked is False

    plan = await account_deletion_plan(moderator, db)
    assert plan.last_superuser is True
    with pytest.raises(HTTPException) as error:
        await delete_own_account(
            AccountDeleteRequest(username="curator"), _request(), moderator, db
        )
    assert error.value.status_code == 409
    assert await db.scalar(select(User).where(User.username == "curator")) is not None


@pytest.mark.asyncio
async def test_an_admin_deleting_an_account_leaves_nothing_without_an_owner(db) -> None:
    moderator, trusted, newcomer, _ = await _people(db)
    admin = await db.get(User, moderator.id)
    mine = await create_project(_write("Mine"), trusted, db)
    theirs = await create_project(_write("Theirs"), newcomer, db)
    await invite_project_member(theirs.id, ProjectMemberRequest(username="trusted"), newcomer, db)
    await accept_invitations(db, trusted)
    await teams.create_team(TeamWriteRequest(name="Solo"), trusted, db)
    await teams.create_team(TeamWriteRequest(name="Crew"), trusted, db)
    await teams.invite_team_member("crew", TeamMemberRequest(username="newcomer"), trusted, db)
    await accept_invitations(db, newcomer)

    plan = await user_deletion_plan(trusted.id, db)
    assert [project.title for project in plan.projects] == ["Mine"]
    assert [team.slug for team in plan.teams] == ["solo"]
    assert [team.slug for team in plan.blocking_teams] == ["crew"]
    with pytest.raises(HTTPException) as error:
        await delete_user(trusted.id, admin, db)
    assert error.value.status_code == 409 and "Crew" in error.value.detail
    assert await db.get(Project, mine.id) is not None

    # Moderators can hand on a team they aren't in.
    await teams.transfer_team("crew", TeamOwnerRequest(username="newcomer"), moderator, db)
    await delete_user(trusted.id, admin, db)

    assert await db.scalar(select(User).where(User.username == "trusted")) is None
    assert await db.get(Project, mine.id) is None
    assert await db.scalar(select(Team).where(Team.slug == "solo")) is None
    crew = (await db.execute(select(TeamMember.user_id, TeamMember.role))).all()
    assert [tuple(member) for member in crew] == [(newcomer.id, "owner")]
    kept = await edit_project(theirs.id, newcomer, db)
    assert {person.username: person.role for person in kept.owners} == {"newcomer": "owner"}
    event = await db.scalar(select(AuditEvent).where(AuditEvent.action == "user.deleted"))
    assert event is not None and event.actor_user_id == moderator.id
    assert event.details == "Deleted @trusted, with 1 project(s) and 1 team(s)"
    # The goodbye note is for people who delete their own account.
    assert await db.scalar(select(EmailMessage.id)) is None
