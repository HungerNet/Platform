from __future__ import annotations

import pytest
from fastapi import HTTPException
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.endpoints.admin_projects import (
    create_category,
    create_collection,
    create_taxonomy,
    delete_category,
    delete_taxonomy,
    list_admin_projects,
    list_categories,
    moderate_project_listing,
    moderate_project_state,
    order_categories,
    set_collection_projects,
    transfer_project_owner,
    update_category,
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
    my_projects,
    remove_project_member,
    update_project,
)
from app.db.models import Role, User
from app.schemas.project import (
    CategoryCreateRequest,
    CategoryOrderRequest,
    CategoryUpdateRequest,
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
from app.tests.helpers import accept_invitations, listed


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
    assert await listed(db) == []
    with pytest.raises(HTTPException):
        await get_project("hungerlib", None, db)

    published = await change_project_state(
        draft.id, ProjectStateRequest(state="published"), trusted, db
    )
    assert published.state == "published" and published.published_at is not None
    # Published but personal: on the profile, not in the directory.
    assert await listed(db) == []
    assert [p.slug for p in await listed(db, owner="trusted")] == ["hungerlib"]
    official = await change_project_listing(
        draft.id, ProjectListingRequest(listing="official"), trusted, db
    )
    assert official.listing == "official"
    listing = await listed(db)
    assert [item.slug for item in listing] == ["hungerlib"]
    assert listing[0].links == {"github": "https://github.com/x/hungerlib"}
    assert [p.slug for p in await listed(db, category="library")] == ["hungerlib"]
    assert await listed(db, category="mod") == []
    assert [p.slug for p in await listed(db, tag="python")] == ["hungerlib"]
    assert [p.slug for p in await listed(db, q="hunger")] == ["hungerlib"]
    assert [p.slug for p in await listed(db, owner="trusted")] == ["hungerlib"]

    meta = await directory_meta(db)
    assert meta.total == 1
    assert {c.key: c.count for c in meta.categories}["library"] == 1

    second = await create_project(_write("HungerLib"), trusted, db)
    assert second.slug == "hungerlib-2"
    await change_project_listing(second.id, ProjectListingRequest(listing="official"), trusted, db)

    # Unlisted: reachable by slug, absent from the directory.
    await change_project_state(second.id, ProjectStateRequest(state="unlisted"), trusted, db)
    assert (await get_project("hungerlib-2", None, db)).state == "unlisted"
    assert [p.slug for p in await listed(db)] == ["hungerlib"]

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
    assert await listed(db, owner="member") == []

    published = await change_project_state(
        draft.id, ProjectStateRequest(state="published"), member, db
    )
    assert published.state == "published"
    assert [p.slug for p in await listed(db, owner="member")] == ["side-quest"]
    assert await listed(db) == []
    assert await listed(db, q="side") == []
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
    assert await listed(db) == []
    # Still on the profile while it waits.
    assert [p.slug for p in await listed(db, owner="newcomer")] == ["fresh-mod"]

    queue = await list_admin_projects(
        state=None, q=None, listing="requested", actor=moderator, db=db
    )
    assert [p.slug for p in queue] == ["fresh-mod"]
    approved = await moderate_project_listing(
        draft.id, ProjectListingRequest(listing="official"), moderator, db
    )
    assert approved.listing == "official"
    assert [p.slug for p in await listed(db)] == ["fresh-mod"]

    # Asking again changes nothing; owners can leave the directory themselves.
    again = await change_project_listing(
        draft.id, ProjectListingRequest(listing="official"), newcomer, db
    )
    assert again.listing == "official"
    await change_project_listing(draft.id, ProjectListingRequest(listing="personal"), newcomer, db)
    assert await listed(db) == []

    # Moderators can still hide anything.
    hidden = await moderate_project_state(
        draft.id, ProjectStateRequest(state="archived"), moderator, db
    )
    assert hidden.state == "archived"
    assert await listed(db, owner="newcomer") == []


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
    via_site = await listed(db, site="ifamished")
    assert [p.slug for p in via_site] == ["beta", "alpha"]
    collection = await get_public_collection("ifamished", db)
    assert [p.slug for p in collection.projects] == ["beta", "alpha"]
    assert (await get_project("alpha", "ifamished", db)).slug == "alpha"
    with pytest.raises(HTTPException):
        await listed(db, site="unknown")

    await set_collection_projects(
        "ifamished", ProjectOrderRequest(project_ids=[first.id]), moderator, db
    )
    assert [p.slug for p in await listed(db, collection="ifamished")] == ["alpha"]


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


@pytest.mark.asyncio
async def test_moderators_change_the_categories(db) -> None:
    moderator, trusted, _, _ = await _people(db)

    async def add(key: str, name: str):
        payload = CategoryCreateRequest(key=key, name=name, icon="bot", heading=" ")
        return await create_category(payload, moderator, db)

    with pytest.raises(HTTPException) as unknown:
        await create_project(_write("Bot", category="discord-bot"), trusted, db)
    assert unknown.value.status_code == 422
    await db.rollback()

    assert (await add("discord-bot", " Discord  bot ")).name == "Discord bot"
    for key, name in (("discord-bot", "Another"), ("another", "discord BOT")):
        with pytest.raises(HTTPException) as duplicate:
            await add(key, name)
        assert duplicate.value.status_code == 409

    project = await create_project(_write("Bot", category="discord-bot"), trusted, db)
    assert (project.category, project.category_name) == ("discord-bot", "Discord bot")
    changed = CategoryUpdateRequest(name="Bot", icon="cpu", heading="Bots", description="All bots.")
    await update_category("discord-bot", changed, moderator, db)
    before = await edit_project(project.id, trusted, db)
    assert before.category_name == "Bot"

    keys = [item.key for item in await list_categories(db)]
    assert keys[0] == "mod"
    assert keys[-1] == "discord-bot"
    await order_categories(CategoryOrderRequest(keys=keys[::-1]), moderator, db)
    with pytest.raises(HTTPException) as outdated:
        await order_categories(CategoryOrderRequest(keys=keys[1:]), moderator, db)
    assert outdated.value.status_code == 409
    first = (await directory_meta(db)).categories[0]
    assert (first.key, first.name, first.icon) == ("discord-bot", "Bot", "cpu")
    assert (first.heading, first.description) == ("Bots", "All bots.")
    assert (await list_categories(db))[0].project_count == 1

    # The project stays as it was, without a category.
    await delete_category("discord-bot", moderator, db)
    db.expire_all()
    after = await edit_project(project.id, trusted, db)
    assert (after.category, after.category_name) == (None, None)
    assert after.updated_at == before.updated_at
    with pytest.raises(HTTPException) as gone:
        await update_category("discord-bot", changed, moderator, db)
    assert gone.value.status_code == 404


def test_category_addresses_and_icons_are_checked() -> None:
    for wrong in ({"key": "all"}, {"key": "Two words"}, {"icon": "nope"}, {"name": " "}):
        with pytest.raises(ValueError):
            CategoryCreateRequest(**{"key": "bot", "name": "Bot", "icon": "bot"} | wrong)


def test_links_are_validated_and_closed() -> None:
    with pytest.raises(ValueError):
        ProjectLinks(github="javascript:alert(1)")
    assert "npm" not in ProjectLinks.model_fields
