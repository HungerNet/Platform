from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest
from fastapi import HTTPException
from sqlalchemy import select, update

from app.api.v1.endpoints import project_transfers as transfers
from app.api.v1.endpoints.admin_projects import transfer_project_owner
from app.api.v1.endpoints.projects import (
    create_project,
    edit_project,
    invite_project_member,
)
from app.db.models import AuditEvent, ProjectTransfer
from app.schemas.project import (
    ProjectMemberRequest,
    ProjectOwnerTransferRequest,
    ProjectTransferRequest,
)
from app.tests.helpers import accept_invitations
from app.tests.test_projects import _people, _write


def _roles(project) -> dict[str, str]:
    return {person.username: person.role for person in project.owners}


@pytest.mark.asyncio
async def test_offer_accept_keeps_previous_owner_as_maintainer(db) -> None:
    _, trusted, newcomer, member = await _people(db)
    project = await create_project(_write("Handover"), trusted, db)
    await invite_project_member(project.id, ProjectMemberRequest(username="member"), trusted, db)
    await accept_invitations(db, member)
    await invite_project_member(project.id, ProjectMemberRequest(username="newcomer"), trusted, db)
    await accept_invitations(db, newcomer)
    assert _roles(await edit_project(project.id, trusted, db)) == {
        "trusted": "owner",
        "member": "maintainer",
        "newcomer": "maintainer",
    }

    offered = await transfers.offer_transfer(
        project.id, ProjectTransferRequest(username="@Member", message="  All yours  "), trusted, db
    )
    assert offered.pending_transfer is not None
    assert offered.pending_transfer.to_user.username == "member"
    assert offered.pending_transfer.message == "All yours"
    # Nothing changes until it is accepted; maintainers don't see the offer.
    assert _roles(offered)["trusted"] == "owner"
    assert (await edit_project(project.id, newcomer, db)).pending_transfer is None

    inbox = await transfers.list_transfers(member, db)
    assert [offer.project.title for offer in inbox.incoming] == ["Handover"]
    assert inbox.outgoing == []
    assert len((await transfers.list_transfers(trusted, db)).outgoing) == 1

    # Only the recipient can answer it.
    offer_id = inbox.incoming[0].id
    with pytest.raises(HTTPException) as error:
        await transfers.accept_transfer(offer_id, newcomer, db)
    assert error.value.status_code == 404

    accepted = await transfers.accept_transfer(offer_id, member, db)
    assert _roles(accepted) == {
        "member": "owner",
        "trusted": "maintainer",
        "newcomer": "maintainer",
    }
    assert accepted.viewer_role == "owner"
    assert accepted.pending_transfer is None
    assert (await transfers.list_transfers(member, db)).incoming == []
    actions = (await db.scalars(select(AuditEvent.action))).all()
    assert {"project.transfer_offered", "project.owner_transferred"} <= set(actions)


@pytest.mark.asyncio
async def test_only_the_owner_offers_and_offers_can_be_declined_or_withdrawn(db) -> None:
    moderator, trusted, newcomer, member = await _people(db)
    project = await create_project(_write("Keepsake"), trusted, db)
    await invite_project_member(project.id, ProjectMemberRequest(username="member"), trusted, db)
    await accept_invitations(db, member)

    for actor in (member, moderator):  # a maintainer; a moderator uses the admin path instead
        with pytest.raises(HTTPException) as error:
            await transfers.offer_transfer(
                project.id, ProjectTransferRequest(username="newcomer"), actor, db
            )
        assert error.value.status_code == 403
    for name, status in (("trusted", 409), ("nobody", 404)):
        with pytest.raises(HTTPException) as error:
            await transfers.offer_transfer(
                project.id, ProjectTransferRequest(username=name), trusted, db
            )
        assert error.value.status_code == status

    # A new offer replaces the open one.
    await transfers.offer_transfer(
        project.id, ProjectTransferRequest(username="newcomer"), trusted, db
    )
    replaced = await transfers.offer_transfer(
        project.id, ProjectTransferRequest(username="member"), trusted, db
    )
    assert replaced.pending_transfer and replaced.pending_transfer.to_user.username == "member"
    assert (await transfers.list_transfers(newcomer, db)).incoming == []

    offer_id = replaced.pending_transfer.id
    await transfers.decline_transfer(offer_id, member, db)
    assert (await edit_project(project.id, trusted, db)).pending_transfer is None
    assert _roles(await edit_project(project.id, trusted, db))["trusted"] == "owner"

    await transfers.offer_transfer(
        project.id, ProjectTransferRequest(username="member"), trusted, db
    )
    withdrawn = await transfers.withdraw_transfer(project.id, trusted, db)
    assert withdrawn.pending_transfer is None
    with pytest.raises(HTTPException):
        await transfers.withdraw_transfer(project.id, trusted, db)


@pytest.mark.asyncio
async def test_expired_and_superseded_offers_cannot_be_accepted(db) -> None:
    moderator, trusted, newcomer, member = await _people(db)
    project = await create_project(_write("Old Offer"), trusted, db)

    offer = (
        await transfers.offer_transfer(
            project.id, ProjectTransferRequest(username="member"), trusted, db
        )
    ).pending_transfer
    assert offer is not None
    await db.execute(
        update(ProjectTransfer)
        .where(ProjectTransfer.id == offer.id)
        .values(expires_at=datetime.now(UTC) - timedelta(minutes=1))
    )
    await db.commit()
    assert (await transfers.list_transfers(member, db)).incoming == []
    assert (await edit_project(project.id, trusted, db)).pending_transfer is None
    with pytest.raises(HTTPException) as error:
        await transfers.accept_transfer(offer.id, member, db)
    assert error.value.status_code == 410

    # A moderator reassigning the project clears the open offer.
    offer = (
        await transfers.offer_transfer(
            project.id, ProjectTransferRequest(username="member"), trusted, db
        )
    ).pending_transfer
    assert offer is not None
    await transfer_project_owner(
        project.id, ProjectOwnerTransferRequest(username="newcomer"), moderator, db
    )
    assert await db.scalar(select(ProjectTransfer).where(ProjectTransfer.id == offer.id)) is None
    with pytest.raises(HTTPException) as error:
        await transfers.accept_transfer(offer.id, member, db)
    assert error.value.status_code == 404
    assert _roles(await edit_project(project.id, newcomer, db))["newcomer"] == "owner"
