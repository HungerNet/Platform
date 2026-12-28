"""Project directory business logic shared by the public, owner and moderation endpoints."""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass
from datetime import UTC, datetime

from fastapi import HTTPException
from sqlalchemy import func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import (
    LOADERS,
    PROJECT_LINK_TYPES,
    PUBLIC_STATES,
    README_SOURCES,
    Project,
    ProjectCategory,
    ProjectCollection,
    ProjectCollectionItem,
    ProjectCompatibility,
    ProjectCreator,
    ProjectMember,
    ProjectStar,
    ProjectStatus,
    ProjectTag,
    ProjectTagLink,
    ProjectTransfer,
    Team,
    User,
)
from app.db.session import lock_row
from app.schemas.project import (
    Compatibility,
    ExtraLink,
    LoaderRef,
    ProjectDetailResponse,
    ProjectImageResponse,
    ProjectInvitation,
    ProjectLinks,
    ProjectPerson,
    ProjectPublicResponse,
    ProjectRef,
    ProjectTransferResponse,
    ProjectWriteRequest,
    ReadmeSyncResponse,
    TeamRef,
)
from app.services import compatibility
from app.services.permission_service import PermissionService
from app.services.project_stats import readme_target, source_key

MODERATE = "admin.projects.manage"
SUBMIT = "projects.submit"
OFFICIAL = "projects.official"
# Projects one account may own (moderators are exempt): personal publishing is open to every
# account, so this bounds what a single account can add.
MAX_OWNED_PROJECTS = 50
# Projects that moderators can arrange (``ProjectOrderRequest`` takes no more).
MAX_ORDERED = 500
# Projects in one answer of the directory.
PAGE_SIZE = 100
# Paths under /projects that a project's address may not take.
RESERVED_SLUGS = {"game-versions", "mine", "meta", "pins", "new", "edit"}
_ID = re.compile(r"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}")

TaxonomyModel = type[ProjectTag] | type[ProjectCreator] | type[ProjectStatus]
TAXONOMY_MODELS: dict[str, tuple[TaxonomyModel, int]] = {
    "tags": (ProjectTag, 40),
    "creators": (ProjectCreator, 80),
    "statuses": (ProjectStatus, 40),
}


def slugify(value: str) -> str:
    folded = unicodedata.normalize("NFKD", value).encode("ascii", "ignore").decode("ascii")
    slug = re.sub(r"[^a-z0-9]+", "-", folded.lower()).strip("-")
    return slug[:120] or "project"


# Permissions ------------------------------------------------------------------------------


@dataclass(frozen=True)
class Viewer:
    """Snapshot of the acting user (id + effective permissions), taken once per request.

    Project reloads refresh member ``User`` rows, which would discard the actor's eagerly
    loaded roles; checks therefore run against this snapshot, never the live ORM object.
    """

    id: str
    permissions: frozenset[str]

    @classmethod
    def of(cls, user: User | Viewer | None) -> Viewer | None:
        if user is None or isinstance(user, Viewer):
            return user
        return cls(user.id, frozenset(PermissionService.effective_permissions(user)))


def _has(user: User | Viewer | None, node: str) -> bool:
    viewer = Viewer.of(user)
    return viewer is not None and node in viewer.permissions


def can_moderate(user: User | Viewer | None) -> bool:
    return _has(user, MODERATE)


def can_create(user: User | Viewer | None) -> bool:
    """Every signed-in account can create projects and publish them to its profile."""
    return user is not None


def directory_access(user: User | Viewer | None) -> str:
    """How ``user`` may get a project into the official directory.

    ``direct`` (``projects.official`` or moderator), ``review`` (``projects.submit``: a
    moderator approves the request) or ``none``.
    """
    if can_moderate(user) or _has(user, OFFICIAL):
        return "direct"
    if _has(user, SUBMIT):
        return "review"
    return "none"


def member_role(project: Project, user: User | Viewer | None) -> str | None:
    if user is None:
        return None
    return next((m.role for m in project.members if m.user_id == user.id), None)


def team_role(project: Project, user: User | Viewer | None) -> str | None:
    """The viewer's role in the project's team (owner | admin | member), if any."""
    if user is None or project.team is None:
        return None
    return next((m.role for m in project.team.members if m.user_id == user.id), None)


def effective_role(project: Project, user: User | Viewer | None) -> str | None:
    """``owner`` (project owner, team owner or admin), ``maintainer`` (project maintainer or
    team member), ``moderator``, or ``None``."""
    role = member_role(project, user)
    in_team = team_role(project, user)
    if role == "owner" or in_team in ("owner", "admin"):
        return "owner"
    if role == "maintainer" or in_team == "member":
        return "maintainer"
    return "moderator" if can_moderate(user) else None


def ensure_can_edit(project: Project, user: User | Viewer) -> None:
    # Membership is granted only by owners or moderators, so it is sufficient.
    if effective_role(project, user) is None:
        raise HTTPException(status_code=403, detail="You cannot edit this project")


def ensure_owner(project: Project, user: User | Viewer) -> None:
    if effective_role(project, user) not in ("owner", "moderator"):
        raise HTTPException(status_code=403, detail="Only the project owner can do that")


def ensure_can_delete(project: Project, user: User | Viewer) -> None:
    """Whose project it is, or a moderator. A team's admins manage its projects, but those stay
    with their owners when they leave the team."""
    if not can_delete(project, user):
        raise HTTPException(status_code=403, detail="Only the project's owner can delete it")


def can_delete(project: Project, user: User | Viewer | None) -> bool:
    return member_role(project, user) == "owner" or can_moderate(user)


async def ensure_can_own_another(db: AsyncSession, user: User | Viewer) -> None:
    """409 at ``MAX_OWNED_PROJECTS`` (moderators are exempt)."""
    if can_moderate(user):
        return
    await lock_row(db, User, user.id)
    owned = await db.scalar(
        select(func.count())
        .select_from(ProjectMember)
        .where(ProjectMember.user_id == user.id, ProjectMember.role == "owner")
    )
    if (owned or 0) >= MAX_OWNED_PROJECTS:
        raise HTTPException(
            status_code=409,
            detail=f"You can own up to {MAX_OWNED_PROJECTS} projects. Delete one first.",
        )


def is_public(project: Project) -> bool:
    return project.state in PUBLIC_STATES and project.taken_down_at is None


# Serialisation ----------------------------------------------------------------------------


def _owners(project: Project) -> list[ProjectPerson]:
    people = [
        ProjectPerson(
            username=member.user.username,
            display_name=member.user.display_name,
            avatar_url=member.user.avatar_url,
            role=member.role,
        )
        for member in project.members
        if member.user is not None
    ]
    return sorted(people, key=lambda person: (person.role != "owner", person.display_name))


def attribution(project: Project) -> str | None:
    if project.creator:
        return project.creator.name
    if project.team:
        return project.team.name
    owner = next((m for m in project.members if m.role == "owner" and m.user), None)
    return owner.user.display_name if owner else None


def _compatibility(project: Project) -> Compatibility | None:
    loaders, versions = compatibility.summary(project)
    if not loaders and not versions:
        return None
    return Compatibility(
        loaders=[LoaderRef(key=key, name=LOADERS[key]) for key in loaders],
        game_versions=versions,
    )


def _public_fields(project: Project) -> dict[str, object]:
    return {
        "id": project.id,
        "slug": project.slug,
        "title": project.title,
        "description": project.description,
        "tagline": project.tagline,
        "body": project.body,
        "category": project.category,
        "category_name": project.category_details.name if project.category_details else None,
        "state": project.state,
        "listing": project.listing,
        "icon_url": project.icon_url,
        "banner_url": project.banner_url,
        "tags": [tag.name for tag in project.tags],
        "bullets": list(project.bullets or []),
        "links": {
            kind: url for kind in PROJECT_LINK_TYPES if (url := getattr(project, f"{kind}_url"))
        },
        "extra_links": [ExtraLink(**link) for link in project.extra_links or []],
        "creator": attribution(project),
        "credit": project.creator.name if project.creator else None,
        "status": project.status.name if project.status else None,
        "owners": _owners(project),
        "team": TeamRef(slug=project.team.slug, name=project.team.name) if project.team else None,
        "star_count": project.total_stars,
        "compatibility": _compatibility(project),
        "gallery": [
            ProjectImageResponse(id=image.id, url=image.url, caption=image.caption)
            for image in project.images
        ],
        "published_at": project.published_at,
        "updated_at": project.updated_at,
    }


def to_public(project: Project) -> ProjectPublicResponse:
    return ProjectPublicResponse(**_public_fields(project))


def to_listed(project: Project) -> ProjectPublicResponse:
    """For lists: without what only the project's page shows."""
    listed = ProjectPublicResponse(**_public_fields(project) | {"body": None, "gallery": []})
    if listed.compatibility:
        listed.compatibility.game_versions = []
    return listed


def _aware(value: datetime) -> datetime:
    return value if value.tzinfo is not None else value.replace(tzinfo=UTC)


def transfer_open(transfer: ProjectTransfer | None, now: datetime | None = None) -> bool:
    """An offer counts until it lapses; expired rows are ignored and replaced or removed."""
    return transfer is not None and _aware(transfer.expires_at) > (now or datetime.now(UTC))


def _person(user: User, role: str) -> ProjectPerson:
    return ProjectPerson(
        username=user.username,
        display_name=user.display_name,
        avatar_url=user.avatar_url,
        role=role,
    )


def transfer_response(transfer: ProjectTransfer) -> ProjectTransferResponse:
    project = transfer.project
    return ProjectTransferResponse(
        id=transfer.id,
        project=ProjectRef(
            id=project.id,
            slug=project.slug,
            title=project.title,
            listing=project.listing,
            icon_url=project.icon_url,
        ),
        from_user=_person(transfer.from_user, "owner"),
        to_user=_person(transfer.to_user, "recipient"),
        message=transfer.message,
        created_at=_aware(transfer.created_at),
        expires_at=_aware(transfer.expires_at),
    )


def to_detail(
    project: Project, viewer: User | Viewer | None, collections: list[str] | None = None
) -> ProjectDetailResponse:
    role = effective_role(project, viewer)
    transfer = project.transfer
    return ProjectDetailResponse(
        **_public_fields(project),
        tag_ids=[link.tag_id for link in project.tag_links],
        credit_id=project.creator_id,
        status_id=project.status_id,
        loaders=list(project.loaders or []),
        game_versions=list(project.game_versions or []),
        collections=collections or [],
        directory_access=directory_access(viewer),
        viewer_role=role,
        can_delete=can_delete(project, viewer),
        created_at=project.created_at,
        listing_note=project.listing_note,
        taken_down_at=project.taken_down_at,
        takedown_reason=project.takedown_reason,
        pending_transfer=transfer_response(transfer)
        if transfer is not None and transfer_open(transfer) and role in ("owner", "moderator")
        else None,
        invitations=[
            ProjectInvitation(
                **_person(invitation.user, invitation.role).model_dump(),
                expires_at=_aware(invitation.expires_at),
            )
            for invitation in project.invitations
            if invitation.user is not None and _aware(invitation.expires_at) > datetime.now(UTC)
        ]
        if role in ("owner", "moderator")
        else [],
        readme=ReadmeSyncResponse(
            source=project.readme_source,
            available=[source for source in README_SOURCES if readme_target(project, source)],
            checked_at=project.readme_checked_at,
            error=project.readme_error,
        ),
    )


def links_of(project: Project) -> ProjectLinks:
    return ProjectLinks.model_construct(
        **{kind: getattr(project, f"{kind}_url") for kind in PROJECT_LINK_TYPES}
    )


# Queries ----------------------------------------------------------------------------------


async def load_project(db: AsyncSession, project_id: str) -> Project:
    project = await db.scalar(
        select(Project)
        .where((Project.id == project_id) | (Project.slug == project_id))
        .order_by((Project.id == project_id).desc())
        .limit(1)
        .execution_options(populate_existing=True)
    )
    if project is None:
        raise HTTPException(status_code=404, detail="Project not found")
    return project


async def collection_keys(db: AsyncSession, project_id: str) -> list[str]:
    rows = await db.scalars(
        select(ProjectCollection.key)
        .join(ProjectCollectionItem, ProjectCollectionItem.collection_id == ProjectCollection.id)
        .where(ProjectCollectionItem.project_id == project_id)
        .order_by(ProjectCollection.key)
    )
    return list(rows.all())


async def get_collection(db: AsyncSession, key: str) -> ProjectCollection:
    collection = await db.scalar(
        select(ProjectCollection)
        .where(ProjectCollection.key == key)
        .execution_options(populate_existing=True)
    )
    if collection is None:
        raise HTTPException(status_code=404, detail="Collection not found")
    return collection


async def collection_projects(
    db: AsyncSession, key: str, *, public_only: bool = True
) -> list[Project]:
    """Projects of a collection in curated order.

    Collections are explicit curation, so they include ``unlisted`` projects (listed in a
    collection but not in the public directory); drafts, pending and archived never show.
    """
    collection = await get_collection(db, key)
    query = (
        select(Project)
        .join(ProjectCollectionItem, ProjectCollectionItem.project_id == Project.id)
        .where(ProjectCollectionItem.collection_id == collection.id)
        .order_by(ProjectCollectionItem.position, Project.title)
    )
    if public_only:
        query = query.where(Project.state.in_(PUBLIC_STATES), Project.taken_down_at.is_(None))
    return list((await db.scalars(query)).unique().all())


async def search_projects(
    db: AsyncSession,
    *,
    q: str | None = None,
    category: str | None = None,
    tag: str | None = None,
    owner: str | None = None,
    credit: str | None = None,
    team: str | None = None,
    starred_by: str | None = None,
    loader: str | None = None,
    game_version: str | None = None,
    sort: str | None = None,
    limit: int = PAGE_SIZE,
    offset: int = 0,
) -> tuple[list[Project], int]:
    """A page of published projects, and how many there are. The directory lists official
    projects only; an ``owner`` (a profile), ``team`` or ``starred_by`` filter lists personal
    projects too. Without a ``sort``, the directory is in the moderators' order and the others are
    by last update."""
    directory = not (owner or team or starred_by)
    query = select(Project).where(Project.state == "published", Project.taken_down_at.is_(None))
    if directory:
        query = query.where(Project.listing == "official")
    if team:
        query = query.where(Project.team.has(Team.slug == team.lower()))
    if starred_by:
        query = query.where(
            Project.id.in_(
                select(ProjectStar.project_id)
                .join(User, User.id == ProjectStar.user_id)
                .where(
                    User.username == starred_by.lower(),
                    # People can hide their stars from their profile.
                    User.show_starred.is_(True),
                    User.profile_visibility == "public",
                )
            )
        )
    if q and q.strip():
        needle = q.strip().lower()
        query = query.where(
            or_(
                func.lower(Project.title).contains(needle, autoescape=True),
                func.lower(Project.description).contains(needle, autoescape=True),
                func.lower(func.coalesce(Project.tagline, "")).contains(needle, autoescape=True),
                Project.tag_links.any(
                    ProjectTagLink.tag.has(
                        func.lower(ProjectTag.name).contains(needle, autoescape=True)
                    )
                ),
            )
        )
    if category:
        query = query.where(Project.category == category)
    if tag:
        query = query.where(
            Project.tag_links.any(
                ProjectTagLink.tag.has(func.lower(ProjectTag.name) == tag.lower())
            )
        )
    if owner:
        query = query.where(
            Project.members.any(ProjectMember.user.has(User.username == owner.lower()))
        )
    if loader or game_version:
        # Both in one row: the loader has to work on that version.
        works = select(ProjectCompatibility.project_id)
        if loader:
            works = works.where(ProjectCompatibility.loader == loader.lower())
        if game_version:
            works = works.where(ProjectCompatibility.game_version == game_version)
        query = query.where(Project.id.in_(works))
    if credit:
        query = query.where(Project.creator.has(func.lower(ProjectCreator.name) == credit.lower()))
    total = await db.scalar(
        select(func.count()).select_from(query.with_only_columns(Project.id).subquery())
    )
    if sort == "stars":
        query = query.order_by(Project.total_stars.desc(), Project.updated_at.desc())
    elif sort == "title":
        query = query.order_by(func.lower(Project.title))
    elif sort == "new":
        query = query.order_by(
            func.coalesce(Project.published_at, Project.created_at).desc(), Project.title
        )
    else:
        if directory and sort is None:
            query = query.order_by(Project.directory_position.asc().nulls_last())
        query = query.order_by(Project.updated_at.desc(), Project.title)
    # The id last: pages mustn't overlap when projects tie.
    page = query.order_by(Project.id).limit(limit).offset(offset)
    return list((await db.scalars(page)).unique().all()), total or 0


# Writes -----------------------------------------------------------------------------------


async def unique_slug(db: AsyncSession, base: str, *, exclude_id: str | None = None) -> str:
    candidate, suffix = base, 2
    while True:
        query = select(Project.id).where(Project.slug == candidate)
        if exclude_id:
            query = query.where(Project.id != exclude_id)
        # Projects are found by address or id, so an address can't look like an id.
        reserved = candidate in RESERVED_SLUGS or _ID.fullmatch(candidate)
        if not reserved and await db.scalar(query) is None:
            return candidate
        candidate = f"{base[: 120 - len(str(suffix)) - 1]}-{suffix}"
        suffix += 1


async def apply_write(db: AsyncSession, project: Project, payload: ProjectWriteRequest) -> None:
    """Apply a create/update payload to ``project`` (content only, never its state)."""
    project.title = payload.title
    project.description = payload.description
    project.tagline = payload.tagline
    # A form opened before the last sync has an older text.
    if project.readme_source is None:
        project.body = payload.body
    if payload.category and await db.get(ProjectCategory, payload.category) is None:
        raise HTTPException(status_code=422, detail="Unknown category")
    project.category = payload.category
    project.bullets = payload.bullets
    # Not sent by a site that is older than these.
    if payload.loaders is not None:
        project.loaders = [key for key in LOADERS if key in payload.loaders]
    if payload.game_versions is not None:
        project.game_versions = compatibility.newest_first(payload.game_versions)
    project.extra_links = [link.model_dump() for link in payload.extra_links]
    requested_slug = payload.slug or (project.slug if project.slug else slugify(payload.title))
    project.slug = await unique_slug(db, requested_slug, exclude_id=project.id)
    previous = readme_target(project, project.readme_source)
    previous_sources = source_key(project)
    for kind in PROJECT_LINK_TYPES:
        setattr(project, f"{kind}_url", getattr(payload.links, kind))
    target = readme_target(project, project.readme_source)
    if project.readme_source and target != previous:
        # What the new link leads to comes with the next pass. Without one, the text stays.
        project.readme_source = project.readme_source if target else None
        project.readme_checked_at = project.readme_error = None
    if source_key(project) != previous_sources:
        # The stars were another repository's. The new one's come with the next look at it.
        project.external_stars = 0
        project.stats_fetched_at = None

    for field, model in (("creator_id", ProjectCreator), ("status_id", ProjectStatus)):
        value = getattr(payload, field)
        if value is not None and await db.get(model, value) is None:
            label = "credit" if field == "creator_id" else "status"
            raise HTTPException(status_code=422, detail=f"Unknown {label}")
        setattr(project, field, value)

    tag_ids = list(dict.fromkeys(payload.tag_ids))
    if tag_ids:
        found = set(
            (await db.scalars(select(ProjectTag.id).where(ProjectTag.id.in_(tag_ids)))).all()
        )
        if any(tag_id not in found for tag_id in tag_ids):
            raise HTTPException(status_code=422, detail="Unknown tag")
    current_links = {link.tag_id: link for link in project.tag_links}
    links: list[ProjectTagLink] = []
    for index, tag_id in enumerate(tag_ids):
        link = current_links.get(tag_id) or ProjectTagLink(tag_id=tag_id)
        link.position = index
        links.append(link)
    project.tag_links = links


def apply_state(project: Project, requested: str) -> str:
    """Set the visibility ``state``; owners and maintainers control it freely."""
    project.state = requested
    if requested == "published" and project.published_at is None:
        project.published_at = datetime.now(UTC)
    return requested


def apply_listing(project: Project, requested: str, actor: User | Viewer) -> str:
    """Move ``project`` towards ``requested`` (``personal`` or ``official``) within the actor's
    authority. Without ``projects.official`` an official request becomes ``requested``
    (awaiting a moderator); without ``projects.submit`` either, it is refused."""
    if requested == "official":
        access = directory_access(actor)
        if access == "none":
            raise HTTPException(
                status_code=403, detail="Listing projects in the directory needs permission"
            )
        if project.listing != "official":
            project.listing = "official" if access == "direct" else "requested"
            project.listing_note = None
    else:
        project.listing = "personal"
    return project.listing


async def set_collection_order(
    db: AsyncSession, collection: ProjectCollection, project_ids: list[str]
) -> None:
    """Replace a collection's items with ``project_ids`` (in order)."""
    ordered = list(dict.fromkeys(project_ids))
    if ordered:
        found = set((await db.scalars(select(Project.id).where(Project.id.in_(ordered)))).all())
        if any(project_id not in found for project_id in ordered):
            raise HTTPException(status_code=422, detail="Unknown project")
    current = {item.project_id: item for item in collection.items}
    items: list[ProjectCollectionItem] = []
    for position, project_id in enumerate(ordered):
        item = current.get(project_id) or ProjectCollectionItem(project_id=project_id)
        item.position = position
        items.append(item)
    collection.items = items


async def directory_order(db: AsyncSession) -> list[Project]:
    """The whole directory, as people see it before they choose another order."""
    return (await search_projects(db, limit=MAX_ORDERED))[0]


async def set_directory_order(db: AsyncSession, project_ids: list[str]) -> None:
    """Put the directory in this order; an empty list goes back to the last updated first.
    Projects that aren't in it come after these."""
    await db.execute(
        update(Project)
        .where(Project.directory_position.is_not(None))
        .values(directory_position=None, updated_at=Project.updated_at)
    )
    for position, project_id in enumerate(dict.fromkeys(project_ids)):
        await db.execute(
            update(Project)
            .where(Project.id == project_id)
            .values(directory_position=position, updated_at=Project.updated_at)
        )


async def taxonomy_usage(db: AsyncSession, kind: str) -> dict[str, int]:
    if kind == "tags":
        rows = await db.execute(
            select(ProjectTagLink.tag_id, func.count()).group_by(ProjectTagLink.tag_id)
        )
    else:
        column = Project.creator_id if kind == "creators" else Project.status_id
        rows = await db.execute(
            select(column, func.count()).where(column.is_not(None)).group_by(column)
        )
    return {key: count for key, count in rows.all()}
