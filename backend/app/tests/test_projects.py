from __future__ import annotations

import pytest
from fastapi import HTTPException
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.endpoints.admin_projects import (
    create_collection,
    create_taxonomy,
    delete_taxonomy,
    list_admin_projects,
    moderate_project_listing,
    moderate_project_state,
    set_collection_projects,
    transfer_project_owner,
)
from app.api.v1.endpoints.projects import (
    change_project_listing,
    change_project_state,
    create_project,
    delete_project,
    directory_meta,
    edit_project,
    get_project,
    get_public_collection,
    invite_project_member,
    list_projects,
    my_projects,
    remove_project_member,
    update_project,
)
from app.db.models import Role, User
from app.schemas.project import (
    CollectionWriteRequest,
    ProjectLinks,
    ProjectListingRequest,
    ProjectMemberRequest,
    ProjectOrderRequest,
    ProjectOwnerTransferRequest,
    ProjectStateRequest,
    ProjectWriteRequest,
    TaxonomyWriteRequest,
)
from app.services.permission_service import PermissionService
from app.services.project_service import Viewer
from app.tests.helpers import accept_invitations


async def _people(db: AsyncSession) -> tuple[Viewer, Viewer, Viewer, Viewer]:
    """A moderator (superuser), a trusted creator (lists officially), a submitter (needs
    review for the directory), and a member with no project permissions."""
    rows = await PermissionService.ensure_permission_rows(db)

    def role(key: str, *nodes: str) -> Role:
        return Role(key=key, name=key, permissions=[row for row in rows if row.key in nodes])

    moderator = User(username="curator", display_name="Curator", is_superuser=True)
    trusted = User(
        username="trusted",
        display_name="Trusted",
        permissions=[],
        roles=[role("publisher", "projects.submit", "projects.official")],
    )
    newcomer = User(
        username="newcomer",
        display_name="Newcomer",
        roles=[role("creator", "projects.submit")],
        permissions=[],
    )
    member = User(username="member", display_name="Member", roles=[], permissions=[])
    db.add_all([moderator, trusted, newcomer, member])
    await db.commit()
    # Endpoints snapshot the actor per request; tests reuse one snapshot per person.
    people = [Viewer.of(person) for person in (moderator, trusted, newcomer, member)]
    return tuple(person for person in people if person is not None)  # type: ignore[return-value]


def _write(title: str, **extra: object) -> ProjectWriteRequest:
    return ProjectWriteRequest(title=title, description=f"{title} description.", **extra)


@pytest.mark.asyncio
async def test_owner_lifecycle_publish_and_directory_filters(db) -> None:
    moderator, trusted, _, member = await _people(db)
    python = await create_taxonomy("tags", TaxonomyWriteRequest(name="Python"), moderator, db)

    draft = await create_project(
        _write(
            "HungerLib",
            category="library",
            tag_ids=[python.id],
            bullets=["Fast", "  ", "Typed"],
            links=ProjectLinks(github="https://github.com/x/hungerlib", website=""),
        ),
        trusted,
        db,
    )
    assert draft.slug == "hungerlib" and draft.state == "draft" and draft.listing == "personal"
    assert draft.directory_access == "direct"
    assert draft.viewer_role == "owner" and draft.bullets == ["Fast", "Typed"]
    assert [owner.username for owner in draft.owners] == ["trusted"]
    assert draft.creator == "Trusted"  # attribution falls back to the owner

    # Drafts are invisible to the public.
    assert await list_projects(db=db) == []
    with pytest.raises(HTTPException):
        await get_project("hungerlib", None, db)

    published = await change_project_state(
        draft.id, ProjectStateRequest(state="published"), trusted, db
    )
    assert published.state == "published" and published.published_at is not None
    # Published but personal: on the profile, not in the directory.
    assert await list_projects(db=db) == []
    assert [p.slug for p in await list_projects(owner="trusted", db=db)] == ["hungerlib"]
    official = await change_project_listing(
        draft.id, ProjectListingRequest(listing="official"), trusted, db
    )
    assert official.listing == "official"
    listing = await list_projects(db=db)
    assert [item.slug for item in listing] == ["hungerlib"]
    assert listing[0].links == {"github": "https://github.com/x/hungerlib"}
    assert [p.slug for p in await list_projects(category="library", db=db)] == ["hungerlib"]
    assert await list_projects(category="mod", db=db) == []
    assert [p.slug for p in await list_projects(tag="python", db=db)] == ["hungerlib"]
    assert [p.slug for p in await list_projects(q="hunger", db=db)] == ["hungerlib"]
    assert [p.slug for p in await list_projects(owner="trusted", db=db)] == ["hungerlib"]

    meta = await directory_meta(db)
    assert meta.total == 1
    assert {c.key: c.count for c in meta.categories}["library"] == 1

    second = await create_project(_write("HungerLib"), trusted, db)
    assert second.slug == "hungerlib-2"
    await change_project_listing(second.id, ProjectListingRequest(listing="official"), trusted, db)

    # Unlisted: reachable by slug, absent from the directory.
    await change_project_state(second.id, ProjectStateRequest(state="unlisted"), trusted, db)
    assert (await get_project("hungerlib-2", None, db)).state == "unlisted"
    assert [p.slug for p in await list_projects(db=db)] == ["hungerlib"]

    updated = await update_project(
        draft.id, _write("HungerLib", tagline="Minecraft server tooling"), trusted, db
    )
    assert updated.tagline == "Minecraft server tooling"
    assert updated.tag_ids == []

    assert {p.slug for p in await my_projects(trusted, db)} == {"hungerlib", "hungerlib-2"}
    await delete_project(second.id, trusted, db)
    assert {p.slug for p in await my_projects(trusted, db)} == {"hungerlib"}


@pytest.mark.asyncio
async def test_any_member_publishes_to_their_profile(db) -> None:
    _, _, _, member = await _people(db)
    draft = await create_project(_write("Side Quest", category="tool"), member, db)
    assert draft.listing == "personal" and draft.directory_access == "none"

    # Unlisted and published need no permission for personal projects.
    await change_project_state(draft.id, ProjectStateRequest(state="unlisted"), member, db)
    assert (await get_project("side-quest", None, db)).listing == "personal"
    assert await list_projects(owner="member", db=db) == []

    published = await change_project_state(
        draft.id, ProjectStateRequest(state="published"), member, db
    )
    assert published.state == "published"
    assert [p.slug for p in await list_projects(owner="member", db=db)] == ["side-quest"]
    assert await list_projects(db=db) == []
    assert await list_projects(q="side", db=db) == []
    assert (await directory_meta(db)).total == 0

    # The directory itself needs a permission.
    with pytest.raises(HTTPException) as denied:
        await change_project_listing(
            draft.id, ProjectListingRequest(listing="official"), member, db
        )
    assert denied.value.status_code == 403


@pytest.mark.asyncio
async def test_submitters_request_a_listing_and_moderators_decide(db) -> None:
    moderator, _, newcomer, _ = await _people(db)
    draft = await create_project(_write("Fresh Mod", category="mod"), newcomer, db)
    await change_project_state(draft.id, ProjectStateRequest(state="published"), newcomer, db)
    requested = await change_project_listing(
        draft.id, ProjectListingRequest(listing="official"), newcomer, db
    )
    assert requested.listing == "requested" and requested.directory_access == "review"
    assert await list_projects(db=db) == []
    # Still on the profile while it waits.
    assert [p.slug for p in await list_projects(owner="newcomer", db=db)] == ["fresh-mod"]

    queue = await list_admin_projects(
        state=None, q=None, listing="requested", actor=moderator, db=db
    )
    assert [p.slug for p in queue] == ["fresh-mod"]
    approved = await moderate_project_listing(
        draft.id, ProjectListingRequest(listing="official"), moderator, db
    )
    assert approved.listing == "official"
    assert [p.slug for p in await list_projects(db=db)] == ["fresh-mod"]

    # Asking again changes nothing; owners can leave the directory themselves.
    again = await change_project_listing(
        draft.id, ProjectListingRequest(listing="official"), newcomer, db
    )
    assert again.listing == "official"
    await change_project_listing(draft.id, ProjectListingRequest(listing="personal"), newcomer, db)
    assert await list_projects(db=db) == []

    # Moderators can still hide anything.
    hidden = await moderate_project_state(
        draft.id, ProjectStateRequest(state="archived"), moderator, db
    )
    assert hidden.state == "archived"
    assert await list_projects(owner="newcomer", db=db) == []


@pytest.mark.asyncio
async def test_editing_requires_membership_and_owners_manage_maintainers(db) -> None:
    moderator, trusted, newcomer, member = await _people(db)
    project = await create_project(_write("Shared"), trusted, db)

    for outsider in (newcomer, member):
        with pytest.raises(HTTPException) as error:
            await update_project(project.id, _write("Taken over"), outsider, db)
        assert error.value.status_code == 403

    invited = await invite_project_member(
        project.id, ProjectMemberRequest(username="newcomer"), trusted, db
    )
    assert [person.username for person in invited.owners] == ["trusted"]
    await accept_invitations(db, newcomer)
    with_member = await edit_project(project.id, trusted, db)
    assert {o.username: o.role for o in with_member.owners} == {
        "trusted": "owner",
        "newcomer": "maintainer",
    }
    await update_project(project.id, _write("Shared v2"), newcomer, db)
    # Maintainers cannot add members or delete; they can leave.
    with pytest.raises(HTTPException):
        await invite_project_member(
            project.id, ProjectMemberRequest(username="member"), newcomer, db
        )
    with pytest.raises(HTTPException):
        await delete_project(project.id, newcomer, db)
    await remove_project_member(project.id, "newcomer", newcomer, db)
    with pytest.raises(HTTPException):
        await edit_project(project.id, newcomer, db)

    transferred = await transfer_project_owner(
        project.id, ProjectOwnerTransferRequest(username="member"), moderator, db
    )
    assert {o.username: o.role for o in transferred.owners} == {
        "member": "owner",
        "trusted": "maintainer",
    }


@pytest.mark.asyncio
async def test_collections_keep_order_and_serve_the_site_compatibility_alias(db) -> None:
    moderator, trusted, _, _ = await _people(db)
    first = await create_project(_write("Alpha"), trusted, db)
    second = await create_project(_write("Beta"), trusted, db)
    hidden = await create_project(_write("Gamma"), trusted, db)
    for project in (first, second):
        await change_project_state(project.id, ProjectStateRequest(state="published"), trusted, db)
    await change_project_state(second.id, ProjectStateRequest(state="unlisted"), trusted, db)

    await create_collection(
        CollectionWriteRequest(key="ifamished", name="iFamished"), moderator, db
    )
    await set_collection_projects(
        "ifamished",
        ProjectOrderRequest(project_ids=[second.id, hidden.id, first.id]),
        moderator,
        db,
    )
    # Drafts never appear; unlisted projects do (collections are explicit curation).
    via_site = await list_projects(site="ifamished", db=db)
    assert [p.slug for p in via_site] == ["beta", "alpha"]
    collection = await get_public_collection("ifamished", db)
    assert [p.slug for p in collection.projects] == ["beta", "alpha"]
    assert (await get_project("alpha", "ifamished", db)).slug == "alpha"
    with pytest.raises(HTTPException):
        await list_projects(site="unknown", db=db)

    await set_collection_projects(
        "ifamished", ProjectOrderRequest(project_ids=[first.id]), moderator, db
    )
    assert [p.slug for p in await list_projects(collection="ifamished", db=db)] == ["alpha"]


@pytest.mark.asyncio
async def test_taxonomy_is_moderated_and_deleting_a_tag_detaches_it(db) -> None:
    moderator, trusted, _, _ = await _people(db)
    tag = await create_taxonomy("tags", TaxonomyWriteRequest(name="Library"), moderator, db)
    with pytest.raises(HTTPException) as duplicate:
        await create_taxonomy("tags", TaxonomyWriteRequest(name="library"), moderator, db)
    assert duplicate.value.status_code == 409
    project = await create_project(_write("Lib", tag_ids=[tag.id]), trusted, db)
    await delete_taxonomy("tags", tag.id, moderator, db)
    db.expire_all()
    assert (await edit_project(project.id, trusted, db)).tags == []


def test_links_are_validated_and_closed() -> None:
    with pytest.raises(ValueError):
        ProjectLinks(github="javascript:alert(1)")
    assert "npm" not in ProjectLinks.model_fields
