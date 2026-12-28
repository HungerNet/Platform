"""Project directory: public reads and owner publishing (hungernet.dev).

Every signed-in account can create projects and publish them to its profile. A place in the
official directory is separate (``listing``): ``projects.official`` lists directly,
``projects.submit`` asks a moderator, and everyone else stays personal.

Public
  GET  /projects                    published official projects (filters), every published
                                    project of an ?owner= (profiles), or a collection
  (100 at a time: ?limit= &offset=, X-Total-Count; without body and gallery)
  GET  /projects?site=<id>          compatibility alias for ?collection=<id>
  GET  /projects?team=|starred_by=|pinned_by=   a team's, a person's starred or pinned projects
  (stars, pins, gallery, releases, reports, stats and teams: ``project_community.py``)
  GET  /projects/meta               categories, tags, credits, statuses, collections
  GET  /projects/{slug}             a published or unlisted project (personal or official)
  GET  /collections/{key}           a curated collection (published projects, in order)

Owners and maintainers (any account creates; membership to edit)
  GET    /projects/mine             projects you own or maintain (every state)
  POST   /projects                  create a draft (you become the owner)
  GET    /projects/{id}/edit        editable detail
  PUT    /projects/{id}             update content
  POST   /projects/{id}/state       draft | published | unlisted | archived
  POST   /projects/{id}/listing     personal | official (owner; ``requested`` w/o official)
  POST   /projects/{id}/media/{kind}   upload icon or banner (raw image body)
  DELETE /projects/{id}/media/{kind}
  POST   /projects/{id}/members     invite a maintainer (owner only; any number). They join by
                                    accepting: invitations.py
  DELETE /projects/{id}/invitations/{username}  take that back
  (ownership offers between users: ``project_transfers.py``)
  DELETE /projects/{id}/members/{username}
  DELETE /projects/{id}             delete (its owner, in Sudo Mode)
"""

from __future__ import annotations

from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.deps import (
    cache_for_visitors,
    get_current_user,
    get_db,
    require_csrf,
    require_sudo,
)
from app.db.models import (
    LOADERS,
    PUBLIC_STATES,
    AuditEvent,
    Project,
    ProjectCategory,
    ProjectCollection,
    ProjectCreator,
    ProjectMember,
    ProjectPin,
    ProjectStatus,
    ProjectTag,
    Team,
    TeamMember,
    User,
)
from app.schemas.project import (
    CategoryCount,
    CategoryResponse,
    CollectionPublicResponse,
    CollectionResponse,
    DirectoryMetaResponse,
    LoaderCount,
    ProjectDetailResponse,
    ProjectListingRequest,
    ProjectMemberRequest,
    ProjectPublicResponse,
    ProjectStateRequest,
    ProjectWriteRequest,
    TaxonomyResponse,
)
from app.services import compatibility, inbox, invitations, minecraft_versions, project_review
from app.services.media_service import (
    delete_image,
    ensure_can_upload,
    ensure_room,
    read_upload,
    write_image,
)
from app.services.project_review import Snapshot
from app.services.project_service import (
    PAGE_SIZE,
    TaxonomyModel,
    Viewer,
    apply_listing,
    apply_state,
    apply_write,
    can_create,
    collection_keys,
    collection_projects,
    ensure_can_delete,
    ensure_can_edit,
    ensure_can_own_another,
    ensure_owner,
    get_collection,
    load_project,
    search_projects,
    taxonomy_usage,
    to_detail,
    to_listed,
    to_public,
)

router = APIRouter(tags=["projects"])
visitor_cache = [Depends(cache_for_visitors)]
mutation = [Depends(require_csrf)]


def _audit(
    db: AsyncSession, actor: User | Viewer, action: str, project: Project, details: str
) -> None:
    db.add(
        AuditEvent(
            actor_user_id=actor.id,
            action=action,
            target_type="project",
            target_id=project.id,
            details=details[:2000],
        )
    )


@router.get("/projects", response_model=list[ProjectPublicResponse], dependencies=visitor_cache)
async def list_projects(
    response: Response,
    site: Annotated[str | None, Query(max_length=48)] = None,
    collection: Annotated[str | None, Query(max_length=48)] = None,
    q: Annotated[str | None, Query(max_length=120)] = None,
    category: Annotated[str | None, Query(max_length=24)] = None,
    tag: Annotated[str | None, Query(max_length=40)] = None,
    owner: Annotated[str | None, Query(max_length=69)] = None,
    credit: Annotated[str | None, Query(max_length=80)] = None,
    team: Annotated[str | None, Query(max_length=48)] = None,
    starred_by: Annotated[str | None, Query(max_length=69)] = None,
    loader: Annotated[str | None, Query(max_length=24)] = None,
    game_version: Annotated[str | None, Query(max_length=24)] = None,
    pinned_by: Annotated[str | None, Query(max_length=69)] = None,
    sort: Literal["updated", "title", "new", "stars"] | None = None,
    limit: Annotated[int, Query(ge=1, le=PAGE_SIZE)] = PAGE_SIZE,
    offset: Annotated[int, Query(ge=0, le=100_000)] = 0,
    db: AsyncSession = Depends(get_db),
) -> list[ProjectPublicResponse]:
    """One page; ``X-Total-Count`` says how many there are. Collections and pins are short and
    come whole."""
    key = collection or site
    if key:
        return [to_listed(project) for project in await collection_projects(db, key)]
    if pinned_by:
        pinned = await db.scalars(
            select(Project)
            .join(ProjectPin, ProjectPin.project_id == Project.id)
            .join(User, User.id == ProjectPin.user_id)
            .where(
                User.username == pinned_by.lower(),
                Project.state == "published",
                Project.taken_down_at.is_(None),
            )
            .order_by(ProjectPin.position)
        )
        return [to_listed(project) for project in pinned.unique().all()]
    projects, total = await search_projects(
        db,
        q=q,
        category=category,
        tag=tag,
        owner=owner,
        credit=credit,
        team=team,
        starred_by=starred_by,
        loader=loader,
        game_version=game_version,
        sort=sort,
        limit=limit,
        offset=offset,
    )
    response.headers["X-Total-Count"] = str(total)
    return [to_listed(project) for project in projects]


@router.get("/projects/meta", response_model=DirectoryMetaResponse, dependencies=visitor_cache)
async def directory_meta(db: AsyncSession = Depends(get_db)) -> DirectoryMetaResponse:
    published = (
        (Project.state == "published")
        & (Project.listing == "official")
        & Project.taken_down_at.is_(None)
    )
    category_rows = await db.execute(
        select(Project.category, func.count())
        .where(published, Project.category.is_not(None))
        .group_by(Project.category)
    )
    counts = dict(category_rows.all())
    categories = await db.scalars(select(ProjectCategory).order_by(ProjectCategory.position))

    async def taxonomy(kind: str, model: TaxonomyModel) -> list[TaxonomyResponse]:
        usage = await taxonomy_usage(db, kind)
        rows = await db.execute(select(model.id, model.name).order_by(func.lower(model.name)))
        return [
            TaxonomyResponse(id=row.id, name=row.name, project_count=usage.get(row.id, 0))
            for row in rows
        ]

    collections = (
        await db.scalars(select(ProjectCollection).order_by(ProjectCollection.key))
    ).all()
    loader_counts, versions = await compatibility.directory_options(db, published)
    return DirectoryMetaResponse(
        loaders=[
            LoaderCount(key=key, name=name, count=loader_counts.get(key, 0))
            for key, name in LOADERS.items()
        ],
        game_versions=versions,
        categories=[
            CategoryCount(
                **CategoryResponse.model_validate(item).model_dump(), count=counts.get(item.key, 0)
            )
            for item in categories
        ],
        tags=await taxonomy("tags", ProjectTag),
        credits=await taxonomy("creators", ProjectCreator),
        statuses=await taxonomy("statuses", ProjectStatus),
        collections=[
            CollectionResponse(
                id=item.id,
                key=item.key,
                name=item.name,
                description=item.description,
                project_ids=[entry.project_id for entry in item.items],
            )
            for item in collections
        ],
        total=await db.scalar(select(func.count()).select_from(Project).where(published)) or 0,
    )


@router.get("/projects/game-versions", response_model=list[str], dependencies=visitor_cache)
async def game_versions(db: AsyncSession = Depends(get_db)) -> list[str]:
    """The Minecraft versions to choose from, newest first. Without Mojang's list, those that
    projects here work with."""
    return await minecraft_versions.releases() or await compatibility.known_versions(db)


@router.get("/projects/mine", response_model=list[ProjectDetailResponse])
async def my_projects(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[ProjectDetailResponse]:
    user = Viewer.of(user)  # type: ignore[assignment]
    projects = (
        await db.scalars(
            select(Project)
            .where(
                Project.members.any(ProjectMember.user_id == user.id)
                | Project.team.has(Team.members.any(TeamMember.user_id == user.id))
            )
            .order_by(Project.updated_at.desc())
        )
    ).unique()
    return [to_detail(project, user) for project in projects]


@router.post(
    "/projects",
    response_model=ProjectDetailResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=mutation,
)
async def create_project(
    payload: ProjectWriteRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ProjectDetailResponse:
    user = Viewer.of(user)  # type: ignore[assignment]
    if not can_create(user):
        raise HTTPException(status_code=403, detail="Sign in to create projects")
    await ensure_can_own_another(db, user)
    project = Project(
        title=payload.title,
        description=payload.description,
        slug="",
        state="draft",
        listing="personal",
        tag_links=[],
        members=[],
        collection_items=[],
        extra_links=[],
    )
    await apply_write(db, project, payload)
    project.members = [ProjectMember(user_id=user.id, role="owner")]
    db.add(project)
    await db.flush()
    await compatibility.index(db, project)
    _audit(db, user, "project.created", project, f"Created {project.title} (draft)")
    await db.commit()
    return to_detail(await load_project(db, project.id), user)


@router.get("/projects/{project_id}/edit", response_model=ProjectDetailResponse)
async def edit_project(
    project_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ProjectDetailResponse:
    user = Viewer.of(user)  # type: ignore[assignment]
    project = await load_project(db, project_id)
    ensure_can_edit(project, user)
    return to_detail(project, user, await collection_keys(db, project.id))


@router.put("/projects/{project_id}", response_model=ProjectDetailResponse, dependencies=mutation)
async def update_project(
    project_id: str,
    payload: ProjectWriteRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ProjectDetailResponse:
    user = Viewer.of(user)  # type: ignore[assignment]
    project = await load_project(db, project_id)
    ensure_can_edit(project, user)
    before = Snapshot.of(project)
    await apply_write(db, project, payload)
    await db.flush()
    await compatibility.index(db, project)
    await project_review.flag(db, project, before.changes_to(Snapshot.of(project)), by=user)
    _audit(db, user, "project.updated", project, f"Updated {project.title}")
    await db.commit()
    return to_detail(
        await load_project(db, project.id), user, await collection_keys(db, project.id)
    )


@router.post(
    "/projects/{project_id}/state", response_model=ProjectDetailResponse, dependencies=mutation
)
async def change_project_state(
    project_id: str,
    payload: ProjectStateRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ProjectDetailResponse:
    user = Viewer.of(user)  # type: ignore[assignment]
    project = await load_project(db, project_id)
    ensure_can_edit(project, user)
    previous, first = project.state, project.published_at is None
    result = apply_state(project, payload.state)
    if result != previous:
        _audit(db, user, "project.state_changed", project, f"{previous} -> {result}")
    if first and result == "published":
        await inbox.announce_project(db, project)
    await db.commit()
    return to_detail(
        await load_project(db, project.id), user, await collection_keys(db, project.id)
    )


@router.post(
    "/projects/{project_id}/listing", response_model=ProjectDetailResponse, dependencies=mutation
)
async def change_project_listing(
    project_id: str,
    payload: ProjectListingRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ProjectDetailResponse:
    user = Viewer.of(user)  # type: ignore[assignment]
    project = await load_project(db, project_id)
    ensure_owner(project, user)
    previous = project.listing
    result = apply_listing(project, payload.listing, user)
    if result != previous:
        _audit(db, user, "project.listing_changed", project, f"{previous} -> {result}")
    await db.commit()
    return to_detail(
        await load_project(db, project.id), user, await collection_keys(db, project.id)
    )


@router.post(
    "/projects/{project_id}/media/{kind}",
    response_model=ProjectDetailResponse,
    dependencies=mutation,
)
async def upload_project_media(
    project_id: str,
    kind: Literal["icon", "banner"],
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ProjectDetailResponse:
    user = Viewer.of(user)  # type: ignore[assignment]
    project = await load_project(db, project_id)
    ensure_can_edit(project, user)
    await ensure_can_upload(user.id)
    content, extension = await read_upload(request.stream(), "projects")
    owner = next((member.user_id for member in project.members if member.role == "owner"), None)
    await ensure_room(db, owner, len(content))
    _, url = write_image(content, extension, "projects")
    attribute = f"{kind}_url"
    previous = getattr(project, attribute)
    setattr(project, attribute, url)
    _audit(db, user, "project.media_updated", project, f"Updated {kind}")
    await db.commit()
    delete_image(previous, "projects")
    return to_detail(
        await load_project(db, project.id), user, await collection_keys(db, project.id)
    )


@router.delete(
    "/projects/{project_id}/media/{kind}",
    response_model=ProjectDetailResponse,
    dependencies=mutation,
)
async def remove_project_media(
    project_id: str,
    kind: Literal["icon", "banner"],
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ProjectDetailResponse:
    user = Viewer.of(user)  # type: ignore[assignment]
    project = await load_project(db, project_id)
    ensure_can_edit(project, user)
    attribute = f"{kind}_url"
    previous = getattr(project, attribute)
    setattr(project, attribute, None)
    await db.commit()
    delete_image(previous, "projects")
    return to_detail(
        await load_project(db, project.id), user, await collection_keys(db, project.id)
    )


@router.post(
    "/projects/{project_id}/members",
    response_model=ProjectDetailResponse,
    dependencies=mutation,
)
async def invite_project_member(
    project_id: str,
    payload: ProjectMemberRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ProjectDetailResponse:
    viewer = Viewer.of(user)
    assert viewer is not None
    project = await load_project(db, project_id)
    ensure_owner(project, viewer)
    if payload.role != "maintainer":
        raise HTTPException(
            status_code=422, detail="Offer ownership with POST /projects/{id}/transfer"
        )
    member = await db.scalar(
        select(User).where(User.username == payload.username.lower(), User.is_active.is_(True))
    )
    if member is None:
        raise HTTPException(status_code=404, detail="No active account has that username")
    if any(existing.user_id == member.id for existing in project.members):
        raise HTTPException(status_code=409, detail="That person is already a member")
    await invitations.invite(db, project, member, by=user, viewer=viewer, role="maintainer")
    _audit(db, viewer, "project.member_invited", project, f"Invited @{member.username}")
    await db.commit()
    return to_detail(
        await load_project(db, project.id), viewer, await collection_keys(db, project.id)
    )


@router.delete(
    "/projects/{project_id}/invitations/{username}",
    response_model=ProjectDetailResponse,
    dependencies=mutation,
)
async def withdraw_project_invitation(
    project_id: str,
    username: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ProjectDetailResponse:
    viewer = Viewer.of(user)
    assert viewer is not None
    project = await load_project(db, project_id)
    ensure_owner(project, viewer)
    project.invitations.remove(invitations.find(project, username))
    _audit(
        db,
        viewer,
        "project.invitation_withdrawn",
        project,
        f"No longer invites @{username.lower()}",
    )
    await db.commit()
    return to_detail(
        await load_project(db, project.id), viewer, await collection_keys(db, project.id)
    )


@router.delete(
    "/projects/{project_id}/members/{username}",
    response_model=ProjectDetailResponse,
    dependencies=mutation,
)
async def remove_project_member(
    project_id: str,
    username: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ProjectDetailResponse:
    user = Viewer.of(user)  # type: ignore[assignment]
    project = await load_project(db, project_id)
    member = next((m for m in project.members if m.user.username == username.lower()), None)
    if member is None:
        raise HTTPException(status_code=404, detail="Not a member of this project")
    # Maintainers may remove themselves; otherwise the owner (or a moderator) decides.
    if member.user_id != user.id:
        ensure_owner(project, user)
    if member.role == "owner":
        raise HTTPException(status_code=409, detail="Transfer ownership before removing the owner")
    project.members.remove(member)
    _audit(db, user, "project.member_removed", project, f"Removed @{username.lower()}")
    await db.commit()
    return to_detail(
        await load_project(db, project.id), user, await collection_keys(db, project.id)
    )


@router.delete(
    "/projects/{project_id}", status_code=204, dependencies=[*mutation, Depends(require_sudo)]
)
async def delete_project(
    project_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    user = Viewer.of(user)  # type: ignore[assignment]
    project = await load_project(db, project_id)
    ensure_can_delete(project, user)
    files = [project.icon_url, project.banner_url, *(image.url for image in project.images)]
    _audit(db, user, "project.deleted", project, f"Deleted {project.title}")
    await db.delete(project)
    await db.commit()
    for url in files:
        delete_image(url, "projects")


@router.get("/projects/{slug}", response_model=ProjectPublicResponse, dependencies=visitor_cache)
async def get_project(
    slug: str,
    site: Annotated[str | None, Query(max_length=48)] = None,
    db: AsyncSession = Depends(get_db),
) -> ProjectPublicResponse:
    project = await db.scalar(
        select(Project).where(
            Project.slug == slug,
            Project.state.in_(PUBLIC_STATES),
            Project.taken_down_at.is_(None),
        )
    )
    if project is None:
        raise HTTPException(status_code=404, detail="Project not found")
    if site and site not in await collection_keys(db, project.id):
        raise HTTPException(status_code=404, detail="Project not found")
    return to_public(project)


@router.get(
    "/collections/{key}", response_model=CollectionPublicResponse, dependencies=visitor_cache
)
async def get_public_collection(
    key: str, db: AsyncSession = Depends(get_db)
) -> CollectionPublicResponse:
    collection = await get_collection(db, key)
    return CollectionPublicResponse(
        key=collection.key,
        name=collection.name,
        description=collection.description,
        projects=[to_listed(project) for project in await collection_projects(db, key)],
    )
