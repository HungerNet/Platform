"""Project extras: stars, profile pins, gallery, releases, reports, live stats and teams.

Public
  GET  /projects/{slug}/releases          releases of a public project (newest first)
  GET  /projects/{slug}/releases/{version}  · one of them, by version or id
  GET  /projects/{slug}/stats             cached GitHub / Modrinth numbers (refreshed hourly)

Signed in
  GET  /projects/pins                     ids you pinned to your profile (in order)
  PUT  /projects/pins                     replace them (up to 6 projects you own or maintain)
  GET|PUT|DELETE /projects/{id}/star      your star on a public project
  GET|PUT|DELETE /projects/{id}/watch     hear about its releases (bell and email)
  GET    /users/me/watched-projects       the ones you watch, and your choices for each
  POST /projects/{id}/reports             report a public project to moderators

Editors (owner, maintainer, team member, moderator)
  GET    /projects/{id}/releases/all      every release, for the editor
  POST   /projects/{id}/releases          · PUT|DELETE /projects/{id}/releases/{release_id}
  GET|PUT /projects/{id}/releases/source  import releases from GitHub or Modrinth
  POST   /projects/{id}/releases/import   · check the source now
  PUT    /projects/{id}/readme            take the page's text from GitHub, Modrinth or PyPI
  POST   /projects/{id}/readme/sync       · look at it now
  POST   /projects/{id}/images            upload a screenshot (raw image body, ?caption=)
  PATCH  /projects/{id}/images/{image_id} caption · DELETE removes
  PUT    /projects/{id}/images/order      reorder

Owners (project owner, team owner/admin, moderator)
  POST   /projects/{id}/team              move into a team you administer, or out (null)
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import delete, func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.deps import get_current_user, get_db, require_csrf
from app.db.models import (
    RELEASE_SOURCES,
    AuditEvent,
    Project,
    ProjectImage,
    ProjectPin,
    ProjectRelease,
    ProjectReport,
    ProjectStar,
    ProjectWatch,
    ReleaseDigestItem,
    Team,
    User,
)
from app.db.session import lock_row
from app.schemas.project import (
    IdOrderRequest,
    ImageCaptionRequest,
    PinsRequest,
    ProjectDetailResponse,
    ProjectRef,
    ProjectStatsResponse,
    ProjectTeamRequest,
    ReadmeSyncRequest,
    ReleaseResponse,
    ReleaseSourceRequest,
    ReleaseSourceResponse,
    ReleaseWriteRequest,
    ReportRequest,
    SourceStats,
    StarResponse,
    WatchedProject,
    WatchRequest,
    WatchResponse,
)
from app.services import inbox, project_review, readme_sync, release_import, throttle, topics
from app.services.media_service import (
    delete_image,
    ensure_can_upload,
    ensure_room,
    read_upload,
    write_image,
)
from app.services.project_service import (
    Viewer,
    can_moderate,
    collection_keys,
    effective_role,
    ensure_can_edit,
    ensure_owner,
    is_public,
    load_project,
    to_detail,
)
from app.services.project_stats import readme_target, refresh_stats

router = APIRouter(tags=["projects"])
mutation = [Depends(require_csrf)]

MAX_PINS = 6
MAX_IMAGES = 24
MAX_RELEASES = release_import.MAX_RELEASES
MAX_WATCHED = 500
# Reports one account may file per day, to keep the moderation queue usable.
MAX_REPORTS_PER_DAY = 10


def _audit(db: AsyncSession, actor: Viewer, action: str, project: Project, details: str) -> None:
    db.add(
        AuditEvent(
            actor_user_id=actor.id,
            action=action,
            target_type="project",
            target_id=project.id,
            details=details[:2000],
        )
    )


async def _detail(db: AsyncSession, project_id: str, viewer: Viewer) -> ProjectDetailResponse:
    return to_detail(
        await load_project(db, project_id), viewer, await collection_keys(db, project_id)
    )


async def _public_project(db: AsyncSession, slug_or_id: str) -> Project:
    project = await load_project(db, slug_or_id)
    if not is_public(project):
        raise HTTPException(status_code=404, detail="Project not found")
    return project


# Pins -------------------------------------------------------------------------------------


@router.get("/projects/pins", response_model=list[str])
async def my_pins(
    user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)
) -> list[str]:
    rows = await db.scalars(
        select(ProjectPin.project_id)
        .where(ProjectPin.user_id == user.id)
        .order_by(ProjectPin.position)
    )
    return list(rows.all())


@router.put("/projects/pins", response_model=list[str], dependencies=mutation)
async def set_pins(
    payload: PinsRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[str]:
    viewer = Viewer.of(user)
    assert viewer is not None
    ordered = list(dict.fromkeys(payload.project_ids))
    if len(ordered) > MAX_PINS:
        raise HTTPException(status_code=422, detail=f"Pin up to {MAX_PINS} projects")
    for project_id in ordered:
        project = await load_project(db, project_id)
        if effective_role(project, viewer) in (None, "moderator"):
            raise HTTPException(status_code=403, detail="Pin projects you own or maintain")
    await db.execute(delete(ProjectPin).where(ProjectPin.user_id == viewer.id))
    for position, project_id in enumerate(ordered):
        db.add(ProjectPin(user_id=viewer.id, project_id=project_id, position=position))
    await db.commit()
    return ordered


# Stars ------------------------------------------------------------------------------------


async def _star_state(db: AsyncSession, project_id: str, user_id: str) -> StarResponse:
    starred = await db.get(ProjectStar, (user_id, project_id)) is not None
    count = await db.scalar(select(Project.total_stars).where(Project.id == project_id))
    return StarResponse(starred=starred, star_count=count or 0)


async def _recount_stars(db: AsyncSession, project_id: str) -> None:
    count = await db.scalar(
        select(func.count()).select_from(ProjectStar).where(ProjectStar.project_id == project_id)
    )
    # Stars are not content: leave ``updated_at`` alone.
    await db.execute(
        update(Project)
        .where(Project.id == project_id)
        .values(star_count=count or 0, updated_at=Project.updated_at)
        .execution_options(synchronize_session=False)
    )


@router.get("/projects/{project_id}/star", response_model=StarResponse)
async def get_star(
    project_id: str, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)
) -> StarResponse:
    project = await _public_project(db, project_id)
    return await _star_state(db, project.id, user.id)


@router.put("/projects/{project_id}/star", response_model=StarResponse, dependencies=mutation)
async def add_star(
    project_id: str, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)
) -> StarResponse:
    project = await _public_project(db, project_id)
    if await db.get(ProjectStar, (user.id, project.id)) is None:
        db.add(ProjectStar(user_id=user.id, project_id=project.id))
        await db.flush()
        await _recount_stars(db, project.id)
        await db.commit()
    return await _star_state(db, project.id, user.id)


@router.delete("/projects/{project_id}/star", response_model=StarResponse, dependencies=mutation)
async def remove_star(
    project_id: str, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)
) -> StarResponse:
    project = await load_project(db, project_id)
    star = await db.get(ProjectStar, (user.id, project.id))
    if star is not None:
        await db.delete(star)
        await db.flush()
        await _recount_stars(db, project.id)
        await db.commit()
    return await _star_state(db, project.id, user.id)


# Watching ---------------------------------------------------------------------------------


def _watch_state(user: User, watch: ProjectWatch | None) -> WatchResponse:
    return WatchResponse(
        watching=watch is not None,
        email=watch.email if watch else None,
        versions=watch.versions if watch else None,
        default_email=topics.release_emails(user),
        default_versions=topics.release_versions(user),
    )


@router.get("/projects/{project_id}/watch", response_model=WatchResponse)
async def get_watch(
    project_id: str, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)
) -> WatchResponse:
    project = await _public_project(db, project_id)
    return _watch_state(user, await db.get(ProjectWatch, (user.id, project.id)))


@router.get("/users/me/watched-projects", response_model=list[WatchedProject])
async def watched_projects(
    user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)
) -> list[WatchedProject]:
    """The projects someone watches that are still public, with their choices for each."""
    rows = await db.execute(
        select(ProjectWatch, Project)
        .join(Project, Project.id == ProjectWatch.project_id)
        .where(ProjectWatch.user_id == user.id)
        .order_by(func.lower(Project.title))
    )
    return [
        WatchedProject(
            project=ProjectRef(
                id=project.id,
                slug=project.slug,
                title=project.title,
                listing=project.listing,
                icon_url=project.icon_url,
            ),
            email=watch.email,
            versions=watch.versions,
        )
        for watch, project in rows.unique().all()
        if is_public(project)
    ]


@router.put("/projects/{project_id}/watch", response_model=WatchResponse, dependencies=mutation)
async def watch(
    project_id: str,
    payload: WatchRequest | None = None,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> WatchResponse:
    """Start watching, or change the choices for this project. Without a body, neither the
    choices of someone already watching nor anything else changes."""
    user_id = user.id
    project = await _public_project(db, project_id)
    row = await db.get(ProjectWatch, (user_id, project.id))
    if row is None:
        await lock_row(db, User, user_id)
        count = await db.scalar(
            select(func.count()).select_from(ProjectWatch).where(ProjectWatch.user_id == user_id)
        )
        if (count or 0) >= MAX_WATCHED:
            raise HTTPException(
                status_code=422, detail=f"You can watch up to {MAX_WATCHED} projects"
            )
        row = ProjectWatch(user_id=user_id, project_id=project.id)
        db.add(row)
    if payload is not None:
        row.email, row.versions = payload.email, payload.versions
    await db.commit()
    return _watch_state(user, row)


@router.delete("/projects/{project_id}/watch", response_model=WatchResponse, dependencies=mutation)
async def unwatch(
    project_id: str, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)
) -> WatchResponse:
    user_id = user.id
    project = await load_project(db, project_id)
    await db.execute(
        delete(ProjectWatch).where(
            ProjectWatch.user_id == user_id, ProjectWatch.project_id == project.id
        )
    )
    # Nor in the next summary.
    await db.execute(
        delete(ReleaseDigestItem).where(
            ReleaseDigestItem.user_id == user_id,
            ReleaseDigestItem.release_id.in_(
                select(ProjectRelease.id).where(ProjectRelease.project_id == project.id)
            ),
        )
    )
    await db.commit()
    return _watch_state(user, None)


# Releases ---------------------------------------------------------------------------------


def _release(release: ProjectRelease) -> ReleaseResponse:
    return ReleaseResponse(
        id=release.id,
        version=release.version,
        title=release.title,
        notes=release.notes,
        channel=release.channel,
        download_url=release.download_url,
        published_at=release.published_at,
        updated_at=release.updated_at,
        source=release.external_id.split(":", 1)[0] if release.external_id else None,
    )


async def _releases(db: AsyncSession, project_id: str) -> list[ReleaseResponse]:
    rows = await db.scalars(
        select(ProjectRelease)
        .where(ProjectRelease.project_id == project_id)
        .order_by(ProjectRelease.published_at.desc(), ProjectRelease.created_at.desc())
    )
    return [_release(release) for release in rows.all()]


@router.get("/projects/{slug}/releases", response_model=list[ReleaseResponse])
async def public_releases(slug: str, db: AsyncSession = Depends(get_db)) -> list[ReleaseResponse]:
    project = await _public_project(db, slug)
    return await _releases(db, project.id)


@router.get("/projects/{project_id}/releases/all", response_model=list[ReleaseResponse])
async def editor_releases(
    project_id: str, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)
) -> list[ReleaseResponse]:
    viewer = Viewer.of(user)
    project = await load_project(db, project_id)
    ensure_can_edit(project, viewer)  # type: ignore[arg-type]
    return await _releases(db, project.id)


def _release_source(project: Project) -> ReleaseSourceResponse:
    return ReleaseSourceResponse(
        source=project.release_source,
        available=[
            source for source in RELEASE_SOURCES if release_import.linked_to(project, source)
        ],
        checked_at=project.releases_checked_at,
        error=project.release_import_error,
    )


async def _count_import(project: Project) -> None:
    """429 when the project was imported too often: each time asks GitHub or Modrinth."""
    if not await throttle.allow("release-import", project.id, limit=6, window_seconds=600):
        raise throttle.too_many_attempts(await throttle.retry_after("release-import", project.id))


@router.get("/projects/{project_id}/releases/source", response_model=ReleaseSourceResponse)
async def get_release_source(
    project_id: str, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)
) -> ReleaseSourceResponse:
    viewer = Viewer.of(user)
    assert viewer is not None
    project = await load_project(db, project_id)
    ensure_can_edit(project, viewer)
    return _release_source(project)


@router.put(
    "/projects/{project_id}/releases/source",
    response_model=ReleaseSourceResponse,
    dependencies=mutation,
)
async def set_release_source(
    project_id: str,
    payload: ReleaseSourceRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ReleaseSourceResponse:
    """Start importing (the first import runs right away), switch source, or stop (``null``).

    Stopping keeps what was imported. Switching drops the old source's releases nobody edited,
    so a version published in both places isn't listed twice.
    """
    viewer = Viewer.of(user)
    assert viewer is not None
    project = await load_project(db, project_id)
    ensure_can_edit(project, viewer)
    source = payload.source
    if source == project.release_source:
        return _release_source(project)
    if source and release_import.linked_to(project, source) is None:
        name = release_import.SOURCE_NAMES[source]
        raise HTTPException(status_code=422, detail=f"Add a {name} link to the project first")
    if source:
        await _count_import(project)
        await db.execute(
            delete(ProjectRelease).where(
                ProjectRelease.project_id == project.id,
                ProjectRelease.external_id.is_not(None),
                ProjectRelease.external_id.not_like(f"{source}:%"),
                ProjectRelease.edited.is_(False),
            )
        )
    project.release_source = source
    project.release_import_error = None
    project.releases_imported_from = None
    _audit(
        db,
        viewer,
        "project.release_source_changed",
        project,
        f"Imports releases from {release_import.SOURCE_NAMES[source]}"
        if source
        else "Stopped importing releases",
    )
    await db.commit()
    await release_import.import_releases(db, project)
    return _release_source(project)


@router.post(
    "/projects/{project_id}/releases/import",
    response_model=ReleaseSourceResponse,
    dependencies=mutation,
)
async def import_releases_now(
    project_id: str, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)
) -> ReleaseSourceResponse:
    viewer = Viewer.of(user)
    assert viewer is not None
    project = await load_project(db, project_id)
    ensure_can_edit(project, viewer)
    if project.release_source is None:
        raise HTTPException(status_code=409, detail="Choose where to import releases from first")
    await _count_import(project)
    await release_import.import_releases(db, project)
    return _release_source(project)


# After /all and /source, which would otherwise be taken for versions.
@router.get("/projects/{slug}/releases/{version}", response_model=ReleaseResponse)
async def public_release(
    slug: str, version: str, db: AsyncSession = Depends(get_db)
) -> ReleaseResponse:
    """The newest release with that version, else the one with that id (as on the site)."""
    project = await _public_project(db, slug)
    release = await db.scalar(
        select(ProjectRelease)
        .where(
            ProjectRelease.project_id == project.id,
            or_(ProjectRelease.version == version, ProjectRelease.id == version),
        )
        .order_by(
            (ProjectRelease.version == version).desc(),
            ProjectRelease.published_at.desc(),
            ProjectRelease.created_at.desc(),
        )
        .limit(1)
    )
    if release is None:
        raise HTTPException(status_code=404, detail="Release not found")
    return _release(release)


async def _release_of(db: AsyncSession, project: Project, release_id: str) -> ProjectRelease:
    release = await db.get(ProjectRelease, release_id)
    if release is None or release.project_id != project.id:
        raise HTTPException(status_code=404, detail="Release not found")
    return release


@router.post(
    "/projects/{project_id}/releases",
    response_model=ReleaseResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=mutation,
)
async def create_release(
    project_id: str,
    payload: ReleaseWriteRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ReleaseResponse:
    viewer = Viewer.of(user)
    assert viewer is not None
    project = await load_project(db, project_id)
    ensure_can_edit(project, viewer)
    await lock_row(db, Project, project.id)
    count = await db.scalar(
        select(func.count())
        .select_from(ProjectRelease)
        .where(ProjectRelease.project_id == project.id)
    )
    if (count or 0) >= MAX_RELEASES:
        raise HTTPException(status_code=409, detail="This project has too many releases")
    release = ProjectRelease(
        project_id=project.id,
        version=payload.version,
        title=payload.title,
        notes=payload.notes,
        channel=payload.channel,
        download_url=payload.download_url,
        author_id=viewer.id,
        published_at=payload.published_at or datetime.now(UTC),
    )
    db.add(release)
    _audit(db, viewer, "project.release_created", project, f"Released {payload.version}")
    await db.flush()
    changes = await project_review.release_changes(db, project, release)
    await project_review.flag(db, project, changes, by=viewer)
    await inbox.announce_releases(db, project, [release], by=viewer.id)
    await db.commit()
    await db.refresh(release)
    return _release(release)


@router.put(
    "/projects/{project_id}/releases/{release_id}",
    response_model=ReleaseResponse,
    dependencies=mutation,
)
async def update_release(
    project_id: str,
    release_id: str,
    payload: ReleaseWriteRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ReleaseResponse:
    viewer = Viewer.of(user)
    assert viewer is not None
    project = await load_project(db, project_id)
    ensure_can_edit(project, viewer)
    release = await _release_of(db, project, release_id)
    previous_url = release.download_url
    release.version = payload.version
    release.title = payload.title
    release.notes = payload.notes
    release.channel = payload.channel
    release.download_url = payload.download_url
    if payload.published_at is not None:
        release.published_at = payload.published_at
    if release.external_id:
        release.edited = True  # imports leave it alone from now on
    changes = await project_review.release_changes(db, project, release, previous_url)
    await project_review.flag(db, project, changes, by=viewer)
    await db.commit()
    await db.refresh(release)
    return _release(release)


@router.delete(
    "/projects/{project_id}/releases/{release_id}", status_code=204, dependencies=mutation
)
async def delete_release(
    project_id: str,
    release_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    viewer = Viewer.of(user)
    assert viewer is not None
    project = await load_project(db, project_id)
    ensure_can_edit(project, viewer)
    release = await _release_of(db, project, release_id)
    _audit(db, viewer, "project.release_deleted", project, f"Deleted release {release.version}")
    if release.external_id:
        # Or the next import would bring it back.
        project.releases_ignored = [*(project.releases_ignored or []), release.external_id][-500:]
    await db.delete(release)
    await db.commit()


# README -----------------------------------------------------------------------------------


async def _count_sync(project: Project) -> None:
    """429 when the text was asked for too often."""
    if not await throttle.allow("readme-sync", project.id, limit=6, window_seconds=600):
        raise throttle.too_many_attempts(await throttle.retry_after("readme-sync", project.id))


@router.put(
    "/projects/{project_id}/readme", response_model=ProjectDetailResponse, dependencies=mutation
)
async def set_readme_sync(
    project_id: str,
    payload: ReadmeSyncRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ProjectDetailResponse:
    """Take the page's text from a source (the first sync runs right away), or stop (``null``),
    which keeps the text."""
    viewer = Viewer.of(user)
    assert viewer is not None
    project = await load_project(db, project_id)
    ensure_can_edit(project, viewer)
    project_id = project.id
    source = payload.source
    if source != project.readme_source:
        if source:
            if readme_target(project, source) is None:
                name = readme_sync.SOURCE_NAMES[source]
                raise HTTPException(
                    status_code=422, detail=f"Add a {name} link to the project first"
                )
            await _count_sync(project)
        project.readme_source = source
        project.readme_checked_at = project.readme_error = None
        _audit(
            db,
            viewer,
            "project.readme_source_changed",
            project,
            f"Takes the page from {readme_sync.SOURCE_NAMES[source]}"
            if source
            else "Stopped syncing the page",
        )
        await db.commit()
        await readme_sync.sync(db, project_id, by=viewer)
    return await _detail(db, project_id, viewer)


@router.post(
    "/projects/{project_id}/readme/sync",
    response_model=ProjectDetailResponse,
    dependencies=mutation,
)
async def sync_readme_now(
    project_id: str, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)
) -> ProjectDetailResponse:
    viewer = Viewer.of(user)
    assert viewer is not None
    project = await load_project(db, project_id)
    ensure_can_edit(project, viewer)
    project_id = project.id
    if project.readme_source is None:
        raise HTTPException(status_code=409, detail="Choose where the page comes from first")
    await _count_sync(project)
    await readme_sync.sync(db, project_id, by=viewer)
    return await _detail(db, project_id, viewer)


# Gallery ----------------------------------------------------------------------------------


@router.post(
    "/projects/{project_id}/images",
    response_model=ProjectDetailResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=mutation,
)
async def upload_image(
    project_id: str,
    request: Request,
    caption: Annotated[str | None, Query(max_length=200)] = None,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ProjectDetailResponse:
    viewer = Viewer.of(user)
    assert viewer is not None
    project = await load_project(db, project_id)
    ensure_can_edit(project, viewer)
    await lock_row(db, Project, project.id)
    count = await db.scalar(
        select(func.count()).select_from(ProjectImage).where(ProjectImage.project_id == project.id)
    )
    if (count or 0) >= MAX_IMAGES:
        raise HTTPException(status_code=409, detail=f"A gallery holds up to {MAX_IMAGES} images")
    await ensure_can_upload(viewer.id)
    content, extension = await read_upload(request.stream(), "projects")
    owner = next((member.user_id for member in project.members if member.role == "owner"), None)
    await ensure_room(db, owner, len(content))
    _, url = write_image(content, extension, "projects")
    position = max((image.position for image in project.images), default=-1) + 1
    db.add(
        ProjectImage(
            project_id=project.id,
            url=url,
            caption=(caption or "").strip() or None,
            position=position,
        )
    )
    _audit(db, viewer, "project.image_added", project, "Added a gallery image")
    await db.commit()
    return await _detail(db, project.id, viewer)


async def _image_of(project: Project, image_id: str) -> ProjectImage:
    image = next((item for item in project.images if item.id == image_id), None)
    if image is None:
        raise HTTPException(status_code=404, detail="Image not found")
    return image


@router.put(
    "/projects/{project_id}/images/order",
    response_model=ProjectDetailResponse,
    dependencies=mutation,
)
async def order_images(
    project_id: str,
    payload: IdOrderRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ProjectDetailResponse:
    viewer = Viewer.of(user)
    assert viewer is not None
    project = await load_project(db, project_id)
    ensure_can_edit(project, viewer)
    ids = list(dict.fromkeys(payload.ids))
    current = {image.id: image for image in project.images}
    if set(ids) != set(current):
        raise HTTPException(status_code=422, detail="List every gallery image exactly once")
    for position, image_id in enumerate(ids):
        current[image_id].position = position
    await db.commit()
    return await _detail(db, project.id, viewer)


@router.patch(
    "/projects/{project_id}/images/{image_id}",
    response_model=ProjectDetailResponse,
    dependencies=mutation,
)
async def caption_image(
    project_id: str,
    image_id: str,
    payload: ImageCaptionRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ProjectDetailResponse:
    viewer = Viewer.of(user)
    assert viewer is not None
    project = await load_project(db, project_id)
    ensure_can_edit(project, viewer)
    (await _image_of(project, image_id)).caption = payload.caption
    await db.commit()
    return await _detail(db, project.id, viewer)


@router.delete(
    "/projects/{project_id}/images/{image_id}",
    response_model=ProjectDetailResponse,
    dependencies=mutation,
)
async def delete_gallery_image(
    project_id: str,
    image_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ProjectDetailResponse:
    viewer = Viewer.of(user)
    assert viewer is not None
    project = await load_project(db, project_id)
    ensure_can_edit(project, viewer)
    image = await _image_of(project, image_id)
    url = image.url
    project.images.remove(image)
    await db.commit()
    delete_image(url, "projects")
    return await _detail(db, project.id, viewer)


# Reports ----------------------------------------------------------------------------------


@router.post("/projects/{project_id}/reports", status_code=204, dependencies=mutation)
async def report_project(
    project_id: str,
    payload: ReportRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    viewer = Viewer.of(user)  # snapshot before loading: the load refreshes member rows
    project = await _public_project(db, project_id)
    if effective_role(project, viewer) not in (None, "moderator"):
        raise HTTPException(status_code=422, detail="You can't report your own project")
    existing = await db.scalar(
        select(ProjectReport.id).where(
            ProjectReport.project_id == project.id,
            ProjectReport.reporter_id == user.id,
            ProjectReport.status == "open",
        )
    )
    if existing is not None:
        raise HTTPException(status_code=409, detail="You've already reported this project")
    await lock_row(db, User, user.id)
    since = datetime.now(UTC) - timedelta(days=1)
    recent = await db.scalar(
        select(func.count())
        .select_from(ProjectReport)
        .where(ProjectReport.reporter_id == user.id, ProjectReport.created_at >= since)
    )
    if (recent or 0) >= MAX_REPORTS_PER_DAY:
        raise HTTPException(status_code=429, detail="You've sent a lot of reports today")
    db.add(
        ProjectReport(
            project_id=project.id,
            reporter_id=user.id,
            reason=payload.reason,
            details=payload.details,
            status="open",
        )
    )
    await db.commit()


# Live stats -------------------------------------------------------------------------------


@router.get("/projects/{slug}/stats", response_model=ProjectStatsResponse)
async def project_stats(slug: str, db: AsyncSession = Depends(get_db)) -> ProjectStatsResponse:
    project = await _public_project(db, slug)
    if await refresh_stats(db, project):
        await db.commit()
    stats = project.stats or {}
    return ProjectStatsResponse(
        github=SourceStats(**stats["github"]) if stats.get("github") else None,
        modrinth=SourceStats(**stats["modrinth"]) if stats.get("modrinth") else None,
        fetched_at=project.stats_fetched_at,
    )


# Teams ------------------------------------------------------------------------------------


@router.post(
    "/projects/{project_id}/team", response_model=ProjectDetailResponse, dependencies=mutation
)
async def set_project_team(
    project_id: str,
    payload: ProjectTeamRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ProjectDetailResponse:
    viewer = Viewer.of(user)
    assert viewer is not None
    project = await load_project(db, project_id)
    ensure_owner(project, viewer)
    if payload.team:
        team = await db.scalar(select(Team).where(Team.slug == payload.team.lower()))
        if team is None:
            raise HTTPException(status_code=404, detail="Team not found")
        role = next((m.role for m in team.members if m.user_id == viewer.id), None)
        if role not in ("owner", "admin") and not can_moderate(viewer):
            raise HTTPException(
                status_code=403, detail="Only team owners and admins can add projects"
            )
        project.team_id = team.id
        details = f"Moved to team {team.slug}"
    else:
        # Leaving a team needs a person who can still own it.
        if not any(m.role == "owner" for m in project.members):
            raise HTTPException(status_code=409, detail="The project needs an owner first")
        project.team_id = None
        details = "Removed from its team"
    _audit(db, viewer, "project.team_changed", project, details)
    await db.commit()
    return await _detail(db, project.id, viewer)
