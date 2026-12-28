"""Project moderation and maintenance (``admin.projects.manage``).

Admin is not a second project editor: content is edited on hungernet.dev (moderators may
edit any project there). Admin owns what only moderators do: reviewing every project and
its state, approving or declining requests for the official directory (``listing``, with an
optional note to the owner), reports and takedowns,
transferring ownership, curating collections, and the shared taxonomy
and categories.
"""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.deps import (
    get_db,
    require_admin_access,
    require_csrf,
    require_permission,
    require_sudo,
)
from app.db.models import (
    PROJECT_LISTINGS,
    PROJECT_STATES,
    REPORT_STATUSES,
    AuditEvent,
    Project,
    ProjectCategory,
    ProjectCollection,
    ProjectCreator,
    ProjectMember,
    ProjectReport,
    ProjectStatus,
    ProjectTag,
    User,
)
from app.schemas.project import (
    CategoryAdminResponse,
    CategoryCreateRequest,
    CategoryOrderRequest,
    CategoryResponse,
    CategoryUpdateRequest,
    CollectionResponse,
    CollectionWriteRequest,
    ProjectDetailResponse,
    ProjectListingRequest,
    ProjectOrderRequest,
    ProjectOwnerTransferRequest,
    ProjectPublicResponse,
    ProjectStateRequest,
    ReportProject,
    ReportResolveRequest,
    ReportResponse,
    TakedownRequest,
    TaxonomyResponse,
    TaxonomyWriteRequest,
    TeamRef,
)
from app.services import compatibility, inbox
from app.services.media_service import delete_image
from app.services.project_service import (
    MODERATE,
    TAXONOMY_MODELS,
    TaxonomyModel,
    Viewer,
    _owners,
    collection_keys,
    directory_order,
    get_collection,
    load_project,
    set_collection_order,
    set_directory_order,
    taxonomy_usage,
    to_detail,
    to_listed,
)

router = APIRouter(
    prefix="/admin",
    tags=["admin-projects"],
    dependencies=[Depends(require_admin_access), Depends(require_permission(MODERATE))],
)
mutation = [Depends(require_csrf)]
# Irreversible or ownership-changing moderation also needs a fresh Sudo Mode grant.
sensitive = [Depends(require_csrf), Depends(require_sudo)]


def _audit(
    db: AsyncSession,
    actor: User | Viewer,
    action: str,
    target_type: str,
    target_id: str,
    details: str,
) -> None:
    db.add(
        AuditEvent(
            actor_user_id=actor.id,
            action=action,
            target_type=target_type,
            target_id=target_id,
            details=details[:2000],
        )
    )


def _collection_response(collection: ProjectCollection) -> CollectionResponse:
    return CollectionResponse(
        id=collection.id,
        key=collection.key,
        name=collection.name,
        description=collection.description,
        project_ids=[item.project_id for item in collection.items],
    )


@router.get("/projects", response_model=list[ProjectDetailResponse])
async def list_admin_projects(
    state: Annotated[str | None, Query(max_length=16)] = None,
    q: Annotated[str | None, Query(max_length=120)] = None,
    listing: Annotated[str | None, Query(max_length=16)] = None,
    actor: User = Depends(require_permission(MODERATE)),
    db: AsyncSession = Depends(get_db),
) -> list[ProjectDetailResponse]:
    actor = Viewer.of(actor)  # type: ignore[assignment]
    query = select(Project).order_by(func.lower(Project.title))
    if state:
        if state not in PROJECT_STATES:
            raise HTTPException(status_code=422, detail="Unknown state")
        query = query.where(Project.state == state)
    if listing:
        if listing not in PROJECT_LISTINGS:
            raise HTTPException(status_code=422, detail="Unknown listing")
        query = query.where(Project.listing == listing)
    if q and q.strip():
        needle = q.strip().lower()
        query = query.where(
            func.lower(Project.title).contains(needle, autoescape=True)
            | func.lower(Project.slug).contains(needle, autoescape=True)
        )
    projects = (await db.scalars(query)).unique().all()
    return [
        to_detail(project, actor, await collection_keys(db, project.id)) for project in projects
    ]


@router.post(
    "/projects/{project_id}/state", response_model=ProjectDetailResponse, dependencies=mutation
)
async def moderate_project_state(
    project_id: str,
    payload: ProjectStateRequest,
    actor: User = Depends(require_permission(MODERATE)),
    db: AsyncSession = Depends(get_db),
) -> ProjectDetailResponse:
    actor = Viewer.of(actor)  # type: ignore[assignment]
    project = await load_project(db, project_id)
    previous = project.state
    project.state = payload.state
    if payload.state == "published" and project.published_at is None:
        project.published_at = datetime.now(UTC)
    _audit(db, actor, "project.moderated", "project", project.id, f"{previous} -> {payload.state}")
    await db.commit()
    return to_detail(
        await load_project(db, project.id), actor, await collection_keys(db, project.id)
    )


@router.post(
    "/projects/{project_id}/listing", response_model=ProjectDetailResponse, dependencies=mutation
)
async def moderate_project_listing(
    project_id: str,
    payload: ProjectListingRequest,
    actor: User = Depends(require_permission(MODERATE)),
    db: AsyncSession = Depends(get_db),
) -> ProjectDetailResponse:
    """Approve (``official``) or decline / remove (``personal``) a directory listing."""
    actor = Viewer.of(actor)  # type: ignore[assignment]
    project = await load_project(db, project_id)
    previous = project.listing
    project.listing = payload.listing
    project.listing_note = payload.note
    if previous != payload.listing:
        _audit(
            db,
            actor,
            "project.listing_moderated",
            "project",
            project.id,
            f"{previous} -> {payload.listing}" + (f": {payload.note}" if payload.note else ""),
        )
        await inbox.announce_listing(db, project, previous=previous, note=payload.note, by=actor.id)
    await db.commit()
    return to_detail(
        await load_project(db, project.id), actor, await collection_keys(db, project.id)
    )


@router.post(
    "/projects/{project_id}/owner", response_model=ProjectDetailResponse, dependencies=sensitive
)
async def transfer_project_owner(
    project_id: str,
    payload: ProjectOwnerTransferRequest,
    actor: User = Depends(require_permission(MODERATE)),
    db: AsyncSession = Depends(get_db),
) -> ProjectDetailResponse:
    actor = Viewer.of(actor)  # type: ignore[assignment]
    project = await load_project(db, project_id)
    owner = await db.scalar(
        select(User).where(User.username == payload.username.lower(), User.is_active.is_(True))
    )
    if owner is None:
        raise HTTPException(status_code=404, detail="No active account has that username")
    previous = next((m for m in project.members if m.role == "owner"), None)
    # A moderator's reassignment supersedes any offer the previous owner had open.
    if project.transfer is not None:
        await db.delete(project.transfer)
    for member in project.members:
        if member.role == "owner":
            member.role = "maintainer"
    existing = next((m for m in project.members if m.user_id == owner.id), None)
    if existing is None:
        project.members.append(ProjectMember(user_id=owner.id, role="owner"))
    else:
        existing.role = "owner"
    _audit(
        db,
        actor,
        "project.owner_transferred",
        "project",
        project.id,
        f"Owner: @{previous.user.username if previous and previous.user else 'none'}"
        f" -> @{owner.username}",
    )
    await db.commit()
    return to_detail(
        await load_project(db, project.id), actor, await collection_keys(db, project.id)
    )


@router.delete("/projects/{project_id}", status_code=204, dependencies=sensitive)
async def delete_project(
    project_id: str,
    actor: User = Depends(require_permission(MODERATE)),
    db: AsyncSession = Depends(get_db),
) -> None:
    actor = Viewer.of(actor)  # type: ignore[assignment]
    project = await load_project(db, project_id)
    files = [project.icon_url, project.banner_url, *(image.url for image in project.images)]
    _audit(db, actor, "project.deleted", "project", project.id, f"Deleted {project.title}")
    await db.delete(project)
    await db.commit()
    for url in files:
        delete_image(url, "projects")


# Collections ------------------------------------------------------------------------------


@router.get("/collections", response_model=list[CollectionResponse])
async def list_collections(db: AsyncSession = Depends(get_db)) -> list[CollectionResponse]:
    rows = (await db.scalars(select(ProjectCollection).order_by(ProjectCollection.key))).all()
    return [_collection_response(row) for row in rows]


@router.post(
    "/collections",
    response_model=CollectionResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=mutation,
)
async def create_collection(
    payload: CollectionWriteRequest,
    actor: User = Depends(require_permission(MODERATE)),
    db: AsyncSession = Depends(get_db),
) -> CollectionResponse:
    actor = Viewer.of(actor)  # type: ignore[assignment]
    if await db.scalar(select(ProjectCollection.id).where(ProjectCollection.key == payload.key)):
        raise HTTPException(status_code=409, detail="A collection with that key exists")
    collection = ProjectCollection(
        key=payload.key, name=payload.name, description=payload.description, items=[]
    )
    db.add(collection)
    await db.flush()
    _audit(db, actor, "collection.created", "collection", collection.id, payload.key)
    await db.commit()
    return _collection_response(await get_collection(db, payload.key))


@router.patch("/collections/{key}", response_model=CollectionResponse, dependencies=mutation)
async def update_collection(
    key: str,
    payload: CollectionWriteRequest,
    actor: User = Depends(require_permission(MODERATE)),
    db: AsyncSession = Depends(get_db),
) -> CollectionResponse:
    actor = Viewer.of(actor)  # type: ignore[assignment]
    collection = await get_collection(db, key)
    if payload.key != key:
        raise HTTPException(status_code=409, detail="Collection keys cannot be changed")
    collection.name = payload.name
    collection.description = payload.description
    _audit(db, actor, "collection.updated", "collection", collection.id, key)
    await db.commit()
    return _collection_response(await get_collection(db, key))


@router.put("/collections/{key}/projects", response_model=CollectionResponse, dependencies=mutation)
async def set_collection_projects(
    key: str,
    payload: ProjectOrderRequest,
    actor: User = Depends(require_permission(MODERATE)),
    db: AsyncSession = Depends(get_db),
) -> CollectionResponse:
    """Replace a collection's projects (adds, removes and orders in one call)."""
    actor = Viewer.of(actor)  # type: ignore[assignment]
    collection = await get_collection(db, key)
    await set_collection_order(db, collection, payload.project_ids)
    _audit(
        db,
        actor,
        "collection.reordered",
        "collection",
        collection.id,
        f"{key}: {len(payload.project_ids)} projects",
    )
    await db.commit()
    return _collection_response(await get_collection(db, key))


@router.get("/directory-order", response_model=list[ProjectPublicResponse])
async def get_directory_order(db: AsyncSession = Depends(get_db)) -> list[ProjectPublicResponse]:
    return [to_listed(project) for project in await directory_order(db)]


@router.put("/directory-order", response_model=list[ProjectPublicResponse], dependencies=mutation)
async def order_directory(
    payload: ProjectOrderRequest,
    actor: User = Depends(require_permission(MODERATE)),
    db: AsyncSession = Depends(get_db),
) -> list[ProjectPublicResponse]:
    """The order that hungernet.dev/projects has by default. Empty: the last updated first."""
    actor = Viewer.of(actor)  # type: ignore[assignment]
    await set_directory_order(db, payload.project_ids)
    detail = f"{len(payload.project_ids)} projects" if payload.project_ids else "last updated"
    _audit(db, actor, "directory.reordered", "directory", "order", detail)
    await db.commit()
    return await get_directory_order(db)


@router.delete("/collections/{key}", status_code=204, dependencies=mutation)
async def delete_collection(
    key: str,
    actor: User = Depends(require_permission(MODERATE)),
    db: AsyncSession = Depends(get_db),
) -> None:
    actor = Viewer.of(actor)  # type: ignore[assignment]
    collection = await get_collection(db, key)
    _audit(db, actor, "collection.deleted", "collection", collection.id, key)
    await db.delete(collection)
    await db.commit()


# Taxonomy ---------------------------------------------------------------------------------


def _taxonomy(kind: str) -> tuple[TaxonomyModel, int]:
    if kind not in TAXONOMY_MODELS:
        raise HTTPException(status_code=404, detail="Unknown taxonomy")
    return TAXONOMY_MODELS[kind]


def _not_a_loader(kind: str, name: str) -> None:
    if kind == "tags" and compatibility.loader_named(name):
        raise HTTPException(
            status_code=422,
            detail=f'{name} isn\'t a tag: projects choose it under "Works with"',
        )


async def _taxonomy_item(
    db: AsyncSession, model: TaxonomyModel, item_id: str
) -> ProjectTag | ProjectCreator | ProjectStatus:
    row = await db.get(model, item_id)
    if not isinstance(row, ProjectTag | ProjectCreator | ProjectStatus):
        raise HTTPException(status_code=404, detail="Not found")
    return row


@router.get("/project-taxonomy/{kind}", response_model=list[TaxonomyResponse])
async def list_taxonomy(kind: str, db: AsyncSession = Depends(get_db)) -> list[TaxonomyResponse]:
    model, _ = _taxonomy(kind)
    usage = await taxonomy_usage(db, kind)
    rows = await db.execute(select(model.id, model.name).order_by(func.lower(model.name)))
    return [
        TaxonomyResponse(id=row.id, name=row.name, project_count=usage.get(row.id, 0))
        for row in rows
    ]


@router.post(
    "/project-taxonomy/{kind}",
    response_model=TaxonomyResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=mutation,
)
async def create_taxonomy(
    kind: str,
    payload: TaxonomyWriteRequest,
    actor: User = Depends(require_permission(MODERATE)),
    db: AsyncSession = Depends(get_db),
) -> TaxonomyResponse:
    actor = Viewer.of(actor)  # type: ignore[assignment]
    model, max_length = _taxonomy(kind)
    if len(payload.name) > max_length:
        raise HTTPException(
            status_code=422, detail=f"Name must be {max_length} characters or fewer"
        )
    _not_a_loader(kind, payload.name)
    if await db.scalar(select(model.id).where(func.lower(model.name) == payload.name.lower())):
        raise HTTPException(status_code=409, detail="That name already exists")
    row = model(name=payload.name)
    db.add(row)
    await db.flush()
    _audit(db, actor, f"project_{kind}.created", f"project_{kind}", row.id, payload.name)
    try:
        await db.commit()
    except IntegrityError as error:
        await db.rollback()
        raise HTTPException(status_code=409, detail="That name already exists") from error
    return TaxonomyResponse(id=row.id, name=row.name)


@router.patch(
    "/project-taxonomy/{kind}/{item_id}", response_model=TaxonomyResponse, dependencies=mutation
)
async def rename_taxonomy(
    kind: str,
    item_id: str,
    payload: TaxonomyWriteRequest,
    actor: User = Depends(require_permission(MODERATE)),
    db: AsyncSession = Depends(get_db),
) -> TaxonomyResponse:
    actor = Viewer.of(actor)  # type: ignore[assignment]
    model, max_length = _taxonomy(kind)
    row = await _taxonomy_item(db, model, item_id)
    if len(payload.name) > max_length:
        raise HTTPException(
            status_code=422, detail=f"Name must be {max_length} characters or fewer"
        )
    _not_a_loader(kind, payload.name)
    duplicate = await db.scalar(
        select(model.id).where(func.lower(model.name) == payload.name.lower(), model.id != item_id)
    )
    if duplicate:
        raise HTTPException(status_code=409, detail="That name already exists")
    row.name = payload.name
    _audit(db, actor, f"project_{kind}.renamed", f"project_{kind}", row.id, payload.name)
    await db.commit()
    usage = await taxonomy_usage(db, kind)
    return TaxonomyResponse(id=row.id, name=row.name, project_count=usage.get(row.id, 0))


@router.delete("/project-taxonomy/{kind}/{item_id}", status_code=204, dependencies=mutation)
async def delete_taxonomy(
    kind: str,
    item_id: str,
    actor: User = Depends(require_permission(MODERATE)),
    db: AsyncSession = Depends(get_db),
) -> None:
    actor = Viewer.of(actor)  # type: ignore[assignment]
    model, _ = _taxonomy(kind)
    row = await _taxonomy_item(db, model, item_id)
    _audit(db, actor, f"project_{kind}.deleted", f"project_{kind}", row.id, row.name)
    await db.delete(row)
    await db.commit()


# Categories -------------------------------------------------------------------------------


async def _category(db: AsyncSession, key: str) -> ProjectCategory:
    row = await db.get(ProjectCategory, key)
    if row is None:
        raise HTTPException(status_code=404, detail="Category not found")
    return row


async def _unused_category_name(db: AsyncSession, name: str, key: str) -> None:
    if await db.scalar(
        select(ProjectCategory.key).where(
            func.lower(ProjectCategory.name) == name.lower(), ProjectCategory.key != key
        )
    ):
        raise HTTPException(status_code=409, detail="That name already exists")


async def _save_category(db: AsyncSession) -> None:
    try:
        await db.commit()
    except IntegrityError as error:
        await db.rollback()
        raise HTTPException(status_code=409, detail="That category already exists") from error


@router.get("/project-categories", response_model=list[CategoryAdminResponse])
async def list_categories(db: AsyncSession = Depends(get_db)) -> list[CategoryAdminResponse]:
    usage = dict(
        (await db.execute(select(Project.category, func.count()).group_by(Project.category))).all()
    )
    rows = await db.scalars(select(ProjectCategory).order_by(ProjectCategory.position))
    return [
        CategoryAdminResponse(
            **CategoryResponse.model_validate(row).model_dump(), project_count=usage.get(row.key, 0)
        )
        for row in rows
    ]


@router.post(
    "/project-categories",
    response_model=CategoryResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=mutation,
)
async def create_category(
    payload: CategoryCreateRequest,
    actor: User = Depends(require_permission(MODERATE)),
    db: AsyncSession = Depends(get_db),
) -> CategoryResponse:
    """Added at the end of the list."""
    actor = Viewer.of(actor)  # type: ignore[assignment]
    if await db.get(ProjectCategory, payload.key) is not None:
        raise HTTPException(status_code=409, detail="A category with that address exists")
    await _unused_category_name(db, payload.name, payload.key)
    last = await db.scalar(select(func.max(ProjectCategory.position)))
    row = ProjectCategory(**payload.model_dump(), position=0 if last is None else last + 1)
    db.add(row)
    _audit(db, actor, "project_category.created", "project_category", row.key, row.name)
    await _save_category(db)
    return CategoryResponse.model_validate(row)


@router.put(
    "/project-categories", response_model=list[CategoryAdminResponse], dependencies=mutation
)
async def order_categories(
    payload: CategoryOrderRequest,
    actor: User = Depends(require_permission(MODERATE)),
    db: AsyncSession = Depends(get_db),
) -> list[CategoryAdminResponse]:
    actor = Viewer.of(actor)  # type: ignore[assignment]
    rows = {row.key: row for row in await db.scalars(select(ProjectCategory))}
    if sorted(payload.keys) != sorted(rows):
        raise HTTPException(
            status_code=409, detail="The categories changed meanwhile. Reload and try again."
        )
    for position, key in enumerate(payload.keys):
        rows[key].position = position
    _audit(
        db,
        actor,
        "project_category.reordered",
        "project_category",
        "order",
        ", ".join(payload.keys),
    )
    await db.commit()
    return await list_categories(db)


@router.patch("/project-categories/{key}", response_model=CategoryResponse, dependencies=mutation)
async def update_category(
    key: str,
    payload: CategoryUpdateRequest,
    actor: User = Depends(require_permission(MODERATE)),
    db: AsyncSession = Depends(get_db),
) -> CategoryResponse:
    actor = Viewer.of(actor)  # type: ignore[assignment]
    row = await _category(db, key)
    await _unused_category_name(db, payload.name, key)
    for field, value in payload.model_dump().items():
        setattr(row, field, value)
    _audit(db, actor, "project_category.updated", "project_category", key, payload.name)
    await _save_category(db)
    return CategoryResponse.model_validate(row)


@router.delete("/project-categories/{key}", status_code=204, dependencies=mutation)
async def delete_category(
    key: str,
    actor: User = Depends(require_permission(MODERATE)),
    db: AsyncSession = Depends(get_db),
) -> None:
    """Its projects stay, without a category."""
    actor = Viewer.of(actor)  # type: ignore[assignment]
    row = await _category(db, key)
    _audit(db, actor, "project_category.deleted", "project_category", key, row.name)
    await db.delete(row)
    await db.commit()


@router.post(
    "/projects/{project_id}/takedown", response_model=ProjectDetailResponse, dependencies=mutation
)
async def take_down_project(
    project_id: str,
    payload: TakedownRequest,
    actor: User = Depends(require_permission(MODERATE)),
    db: AsyncSession = Depends(get_db),
) -> ProjectDetailResponse:
    """Hide a project everywhere public; its editors still see it, with the reason."""
    actor = Viewer.of(actor)  # type: ignore[assignment]
    project = await load_project(db, project_id)
    now = datetime.now(UTC)
    if project.taken_down_at is None:
        project.taken_down_at = now
        project.takedown_reason = payload.reason.strip()
        await inbox.announce_takedown(db, project, by=actor.id)
    project.takedown_reason = payload.reason.strip()
    if payload.resolve_reports:
        reports = await db.scalars(
            select(ProjectReport).where(
                ProjectReport.project_id == project.id, ProjectReport.status == "open"
            )
        )
        for report in reports.all():
            report.status = "resolved"
            report.resolution_note = "Project taken down"
            report.resolved_by_id = actor.id
            report.resolved_at = now
    _audit(db, actor, "project.taken_down", "project", project.id, payload.reason)
    await db.commit()
    return to_detail(
        await load_project(db, project.id), actor, await collection_keys(db, project.id)
    )


@router.delete(
    "/projects/{project_id}/takedown", response_model=ProjectDetailResponse, dependencies=mutation
)
async def restore_project(
    project_id: str,
    actor: User = Depends(require_permission(MODERATE)),
    db: AsyncSession = Depends(get_db),
) -> ProjectDetailResponse:
    actor = Viewer.of(actor)  # type: ignore[assignment]
    project = await load_project(db, project_id)
    if project.taken_down_at is not None:
        project.taken_down_at = None
        await inbox.announce_takedown(db, project, by=actor.id)
    project.takedown_reason = None
    _audit(db, actor, "project.restored", "project", project.id, "Takedown lifted")
    await db.commit()
    return to_detail(
        await load_project(db, project.id), actor, await collection_keys(db, project.id)
    )


def _report(report: ProjectReport) -> ReportResponse:
    project = report.project
    return ReportResponse(
        id=report.id,
        reason=report.reason,
        details=report.details,
        status=report.status,
        resolution_note=report.resolution_note,
        reporter=report.reporter.username if report.reporter else None,
        created_at=report.created_at,
        resolved_at=report.resolved_at,
        project=ReportProject(
            id=project.id,
            slug=project.slug,
            title=project.title,
            state=project.state,
            listing=project.listing,
            taken_down=project.taken_down_at is not None,
            owners=_owners(project),
            team=TeamRef(slug=project.team.slug, name=project.team.name) if project.team else None,
        ),
    )


@router.get("/project-reports", response_model=list[ReportResponse])
async def list_reports(
    status_filter: Annotated[str | None, Query(alias="status", max_length=16)] = "open",
    project: Annotated[str | None, Query(max_length=36)] = None,
    actor: User = Depends(require_permission(MODERATE)),
    db: AsyncSession = Depends(get_db),
) -> list[ReportResponse]:
    query = select(ProjectReport).order_by(ProjectReport.created_at.desc()).limit(500)
    if status_filter and status_filter != "all":
        if status_filter not in REPORT_STATUSES:
            raise HTTPException(status_code=422, detail="Unknown status")
        query = query.where(ProjectReport.status == status_filter)
    if project:
        query = query.where(ProjectReport.project_id == project)
    return [_report(report) for report in (await db.scalars(query)).unique().all()]


@router.post("/project-reports/{report_id}", response_model=ReportResponse, dependencies=mutation)
async def resolve_report(
    report_id: str,
    payload: ReportResolveRequest,
    actor: User = Depends(require_permission(MODERATE)),
    db: AsyncSession = Depends(get_db),
) -> ReportResponse:
    report = await db.get(ProjectReport, report_id)
    if report is None:
        raise HTTPException(status_code=404, detail="Report not found")
    report.status = payload.status
    report.resolution_note = payload.note
    report.resolved_by_id = actor.id
    report.resolved_at = datetime.now(UTC)
    _audit(
        db, actor, "project.report_" + payload.status, "project", report.project_id, report.reason
    )
    await db.commit()
    await db.refresh(report)
    return _report(report)
