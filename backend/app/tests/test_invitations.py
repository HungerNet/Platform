"""Nobody is put in a team or on a project without accepting, and asking people is limited."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest
from fastapi import HTTPException
from sqlalchemy import select, update

from app.api.v1.endpoints import invitations as endpoints
from app.api.v1.endpoints import project_transfers, projects, teams
from app.api.v1.endpoints.projects import create_project, edit_project
from app.db.models import AuditEvent, EmailMessage, Invitation, Notification, User
from app.schemas.project import ProjectMemberRequest, ProjectTransferRequest
from app.schemas.team import TeamMemberRequest, TeamWriteRequest
from app.services import invitations
from app.tests.helpers import make_user, set_up_email, sign_in, templates
from app.tests.test_admin_authorization import _actor
from app.tests.test_projects import _people, _write

API = "/api/v1"


async def _refused(awaitable) -> int:
    with pytest.raises(HTTPException) as error:
        await awaitable
    return error.value.status_code


async def _person(db, username: str, *nodes: str, **values) -> User:
    """As a request has them: loading a team or project doesn't refresh them."""
    user = await _actor(db, (await make_user(db, username, *nodes, **values)).id)
    db.expunge(user)
    return user


async def _team(db, owner, name: str = "Crew") -> None:
    await teams.create_team(TeamWriteRequest(name=name), owner, db)


def _invite(db, by, username: str, team: str = "crew", role: str = "member"):
    return teams.invite_team_member(team, TeamMemberRequest(username=username, role=role), by, db)


@pytest.mark.asyncio
async def test_a_team_grows_when_the_invitation_is_accepted(db) -> None:
    _, trusted, newcomer, member = await _people(db)
    await _team(db, trusted)
    team = await _invite(db, trusted, "Newcomer", role="admin")
    assert [person.username for person in team.members] == ["trusted"]
    assert [(person.username, person.role) for person in team.invitations] == [
        ("newcomer", "admin")
    ]
    # Only those who can invite see who is invited.
    assert (await teams.get_team("crew", db)).invitations == []
    assert await teams.list_teams("newcomer", db) == []

    [invitation] = await endpoints.list_invitations(newcomer, db)
    assert invitation.team.slug == "crew" and invitation.project is None
    assert (invitation.role, invitation.invited_by.username) == ("admin", "trusted")
    assert await endpoints.list_invitations(member, db) == []
    assert await _refused(endpoints.accept_invitation(invitation.id, member, db)) == 404
    assert await _refused(endpoints.decline_invitation(invitation.id, member, db)) == 404

    await endpoints.accept_invitation(invitation.id, newcomer, db)
    [team] = await teams.my_teams(trusted, db)
    assert {person.username: person.role for person in team.members} == {
        "trusted": "owner",
        "newcomer": "admin",
    }
    assert team.invitations == [] and await endpoints.list_invitations(newcomer, db) == []
    assert await _refused(endpoints.accept_invitation(invitation.id, newcomer, db)) == 404
    titles = list(await db.scalars(select(Notification.title)))
    assert sorted(titles) == ["Newcomer joined Crew", "Trusted invited you to Crew"]
    actions = list(await db.scalars(select(AuditEvent.action)))
    assert {"team.member_invited", "team.member_added"} <= set(actions)


@pytest.mark.asyncio
async def test_maintainers_join_by_accepting_too(db) -> None:
    _, trusted, newcomer, member = await _people(db)
    project = await create_project(_write("Lumen"), trusted, db)
    request = ProjectMemberRequest(username="newcomer")
    detail = await projects.invite_project_member(project.id, request, trusted, db)
    assert [person.username for person in detail.owners] == ["trusted"]
    assert [person.username for person in detail.invitations] == ["newcomer"]
    assert await _refused(edit_project(project.id, newcomer, db)) == 403
    public = await projects.invite_project_member(
        project.id, ProjectMemberRequest(username="member"), trusted, db
    )
    assert len(public.invitations) == 2

    [invitation] = await endpoints.list_invitations(newcomer, db)
    assert invitation.project.title == "Lumen" and invitation.role == "maintainer"
    await endpoints.accept_invitation(invitation.id, newcomer, db)
    seen = await edit_project(project.id, newcomer, db)
    assert {person.username for person in seen.owners} == {"trusted", "newcomer"}
    assert seen.invitations == []  # for the owner only

    [invitation] = await endpoints.list_invitations(member, db)
    await endpoints.decline_invitation(invitation.id, member, db)
    assert (await edit_project(project.id, trusted, db)).invitations == []
    assert await _refused(edit_project(project.id, member, db)) == 403


@pytest.mark.asyncio
async def test_invitations_can_be_withdrawn_and_lapse(db) -> None:
    _, trusted, newcomer, member = await _people(db)
    await _team(db, trusted)
    await _invite(db, trusted, "newcomer", role="admin")
    [invitation] = await endpoints.list_invitations(newcomer, db)
    await endpoints.accept_invitation(invitation.id, newcomer, db)

    # An admin invites and withdraws members, and leaves the owner's admins alone.
    assert await _refused(_invite(db, newcomer, "member", role="admin")) == 403
    await _invite(db, trusted, "member", role="admin")
    withdraw = teams.withdraw_team_invitation
    assert await _refused(withdraw("crew", "member", newcomer, db)) == 403
    assert await _refused(withdraw("crew", "member", member, db)) == 403
    assert (await withdraw("crew", "Member", trusted, db)).invitations == []
    assert await _refused(withdraw("crew", "member", trusted, db)) == 404
    assert await endpoints.list_invitations(member, db) == []

    await _invite(db, newcomer, "member")
    assert await _refused(_invite(db, newcomer, "member")) == 409
    await db.execute(update(Invitation).values(expires_at=datetime.now(UTC) - timedelta(hours=1)))
    await db.commit()
    [lapsed] = await db.scalars(select(Invitation.id))
    assert await endpoints.list_invitations(member, db) == []
    assert (await teams.my_teams(trusted, db))[0].invitations == []
    # Inviting again renews it.
    await _invite(db, newcomer, "member")
    [renewed] = await endpoints.list_invitations(member, db)
    assert renewed.id == lapsed
    await db.execute(update(Invitation).values(expires_at=datetime.now(UTC) - timedelta(hours=1)))
    await db.commit()
    assert await _refused(endpoints.accept_invitation(renewed.id, member, db)) == 410
    assert len((await teams.get_team("crew", db)).members) == 2


@pytest.mark.asyncio
async def test_a_team_that_filled_up_cannot_be_joined(db, monkeypatch) -> None:
    _, trusted, newcomer, _ = await _people(db)
    await _team(db, trusted)
    await _invite(db, trusted, "newcomer")
    monkeypatch.setattr(endpoints, "MAX_TEAM_MEMBERS", 1)
    [invitation] = await endpoints.list_invitations(newcomer, db)
    assert await _refused(endpoints.accept_invitation(invitation.id, newcomer, db)) == 409


@pytest.mark.asyncio
async def test_invitations_over_http(client, db) -> None:
    owner = await _person(db, "owner", "projects.submit")
    alex = await make_user(db, "alex")
    await _team(db, owner)
    await sign_in(client, db, owner)
    added = await client.post(f"{API}/teams/crew/members", json={"username": "alex"})
    assert added.status_code == 200, added.text
    assert added.json()["invitations"][0]["username"] == "alex"
    assert (await client.delete(f"{API}/teams/crew/invitations/alex")).json()["invitations"] == []
    await client.post(f"{API}/teams/crew/members", json={"username": "alex"})
    project = await client.post(f"{API}/projects", json={"title": "Lumen", "description": "Light."})
    url = f"{API}/projects/{project.json()['id']}"
    invited = await client.post(f"{url}/members", json={"username": "alex"})
    assert invited.json()["invitations"][0]["username"] == "alex"
    assert (await client.delete(f"{url}/invitations/alex")).json()["invitations"] == []

    await sign_in(client, db, alex)
    [invitation] = (await client.get(f"{API}/invitations")).json()
    assert invitation["team"] == {"slug": "crew", "name": "Crew"}
    accepted = await client.post(f"{API}/invitations/{invitation['id']}/accept")
    assert accepted.status_code == 200 and accepted.json()["team"]["slug"] == "crew"
    client.headers.pop("X-CSRF-Token")
    assert (await client.post(f"{API}/invitations/x/decline")).status_code == 403


@pytest.mark.asyncio
async def test_somebody_cannot_be_flooded_with_requests(db) -> None:
    await set_up_email(db)
    alex = await make_user(db, "alex")
    owner = await _person(db, "owner")
    unconfirmed = await _person(db, "new", email_verified_at=None)
    await _team(db, unconfirmed, "Newbies")
    assert await _refused(_invite(db, unconfirmed, "alex", "newbies")) == 403

    await _team(db, owner)
    for _ in range(invitations.ASKS_PER_PERSON):
        await _invite(db, owner, "alex")
        await teams.withdraw_team_invitation("crew", "alex", owner, db)
    assert await _refused(_invite(db, owner, "alex")) == 429
    project = await create_project(_write("Lumen"), owner, db)
    offer = ProjectTransferRequest(username="alex")
    assert await _refused(project_transfers.offer_transfer(project.id, offer, owner, db)) == 429

    # Many people asking: still on the site, but no longer by email.
    for index in range(invitations.EMAILS_PER_HOUR):
        other = await _person(db, f"other{index}")
        await _team(db, other, f"Team {index}")
        await _invite(db, other, "alex", f"team-{index}")
    assert len(await endpoints.list_invitations(alex, db)) == invitations.EMAILS_PER_HOUR
    assert (await templates(db)).count("team_invitation") == invitations.EMAILS_PER_HOUR


@pytest.mark.asyncio
async def test_one_person_asks_so_many_people_an_hour(db, monkeypatch) -> None:
    monkeypatch.setattr(invitations, "ASKS_PER_HOUR", 1)
    _, trusted, _, _ = await _people(db)
    await _team(db, trusted)
    await _invite(db, trusted, "newcomer")
    assert await _refused(_invite(db, trusted, "member")) == 429


@pytest.mark.asyncio
@pytest.mark.parametrize("node", ["invitations.unlimited", "*"])
async def test_a_permission_lifts_the_limits(client, db, monkeypatch, node: str) -> None:
    monkeypatch.setattr(invitations, "ASKS_PER_HOUR", 1)
    await set_up_email(db)
    owner = await make_user(db, "owner", node)
    await make_user(db, "alex")
    await sign_in(client, db, owner, sudo=True)
    payload = {"title": "Lumen", "description": "Light."}
    project = (await client.post(f"{API}/projects", json=payload)).json()
    url = f"{API}/projects/{project['id']}"
    for _ in range(invitations.EMAILS_PER_HOUR + 1):
        invited = await client.post(f"{url}/members", json={"username": "alex"})
        assert invited.status_code == 200, invited.text
        await client.delete(f"{url}/invitations/alex")
    offered = await client.post(f"{url}/transfer", json={"username": "alex"})
    assert offered.status_code == 200, offered.text
    # Whoever asks, a mailbox is still not flooded.
    assert (await templates(db)).count("project_invitation") == invitations.EMAILS_PER_HOUR


@pytest.mark.asyncio
async def test_invitation_mail_says_what_to_do(db) -> None:
    mailbox = await set_up_email(db)
    owner = await _person(db, "owner")
    await make_user(db, "alex")
    await _team(db, owner)
    await _invite(db, owner, "alex", role="admin")
    project = await create_project(_write("Lumen"), owner, db)
    await projects.invite_project_member(
        project.id, ProjectMemberRequest(username="alex"), owner, db
    )
    team, maintain = await mailbox.deliver(db)
    assert team.subject == "Owner invited you to Crew"
    assert "as an admin" in team.text and "https://hungernet.dev/me/teams" in team.text
    assert maintain.subject == "Owner invited you to maintain Lumen"
    assert set(await db.scalars(select(EmailMessage.category))) == {"activity"}
    assert await db.scalar(select(User.username).where(User.username == "alex")) == "alex"
