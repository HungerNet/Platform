"""User-uploaded image storage (avatars, profile backgrounds, project icons and banners).

Files live under ``AVATAR_STORAGE_DIR/<kind>/<uuid>.<ext>`` and are served by the API's
``/media`` static mount at ``AVATAR_PUBLIC_BASE_URL/media/<kind>/<file>``. Only files
created by this service (matching the generated-name pattern) are ever deleted.
"""

from __future__ import annotations

import asyncio
import logging
import re
import shutil
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Literal
from urllib.parse import urlsplit
from uuid import uuid4

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.db.models import Project, ProjectImage, ProjectMember, User
from app.services import throttle
from app.services.image_metadata import DamagedImage, strip_metadata

logger = logging.getLogger("hungernet.api")

MediaKind = Literal["avatars", "backgrounds", "projects"]
MAX_UPLOAD_BYTES: dict[str, int] = {
    "avatars": 5 * 1024 * 1024,
    "backgrounds": 8 * 1024 * 1024,
    "projects": 8 * 1024 * 1024,
}
UPLOADS_PER_HOUR = 60
# Left for the database, logs and backups that may share the disk.
MIN_FREE_BYTES = 512 * 1024 * 1024
_SIGNATURES = (
    (b"\x89PNG\r\n\x1a\n", ".png"),
    (b"\xff\xd8\xff", ".jpg"),
    (b"GIF87a", ".gif"),
    (b"GIF89a", ".gif"),
)
_STORED_NAME = re.compile(r"[a-f0-9]{32}\.(?:png|jpg|gif|webp)")


def image_extension(content: bytes) -> str | None:
    for signature, extension in _SIGNATURES:
        if content.startswith(signature):
            return extension
    if len(content) >= 12 and content[:4] == b"RIFF" and content[8:12] == b"WEBP":
        return ".webp"
    return None


def _public_prefix(kind: MediaKind) -> str:
    return f"{settings.avatar_public_base_url.rstrip('/')}/media/{kind}/"


def stored_file(url: str | None, kind: MediaKind) -> Path | None:
    """Map a public media URL back to the managed file, or ``None`` for external URLs."""
    if not url:
        return None
    match = re.search(rf"/media/{kind}/({_STORED_NAME.pattern})$", urlsplit(url).path)
    if match is None:
        return None
    return Path(settings.avatar_storage_dir) / kind / match.group(1)


async def read_upload(stream: AsyncIterator[bytes], kind: MediaKind) -> tuple[bytes, str]:
    limit = MAX_UPLOAD_BYTES[kind]
    content = bytearray()
    async for chunk in stream:
        if len(content) + len(chunk) > limit:
            raise HTTPException(
                status_code=413, detail=f"Image must be {limit // (1024 * 1024)} MB or smaller"
            )
        content.extend(chunk)
    extension = image_extension(bytes(content))
    if extension is None:
        raise HTTPException(status_code=415, detail="Upload a PNG, JPEG, WebP, or GIF image")
    try:
        return strip_metadata(bytes(content), extension), extension
    except DamagedImage as error:
        raise HTTPException(status_code=415, detail="That image is damaged. Try another") from error


async def _stored_urls(db: AsyncSession, user_id: str) -> list[tuple[str | None, MediaKind]]:
    """Everything that counts towards someone's storage: their own pictures and those of the
    projects they own, whoever uploaded them."""
    owned = select(ProjectMember.project_id).where(
        ProjectMember.user_id == user_id, ProjectMember.role == "owner"
    )
    urls: list[tuple[str | None, MediaKind]] = []
    for avatar, background in await db.execute(
        select(User.avatar_url, User.profile_background_url).where(User.id == user_id)
    ):
        urls += [(avatar, "avatars"), (background, "backgrounds")]
    for icon, banner in await db.execute(
        select(Project.icon_url, Project.banner_url).where(Project.id.in_(owned))
    ):
        urls += [(icon, "projects"), (banner, "projects")]
    for image in await db.scalars(
        select(ProjectImage.url).where(ProjectImage.project_id.in_(owned))
    ):
        urls.append((image, "projects"))
    return urls


def _size_on_disk(urls: list[tuple[str | None, MediaKind]]) -> int:
    total = 0
    for url, kind in urls:
        path = stored_file(url, kind)
        if path is not None and path.is_file():
            total += path.stat().st_size
    return total


async def ensure_can_upload(user_id: str) -> None:
    """429 for someone who uploads one picture after another."""
    if not await throttle.allow("uploads", user_id, limit=UPLOADS_PER_HOUR, window_seconds=3600):
        raise throttle.too_many_attempts(await throttle.retry_after("uploads", user_id))


async def ensure_room(db: AsyncSession, owner_id: str | None, size: int) -> None:
    """413 when ``size`` more bytes don't fit into the storage of the account they count for."""
    directory = Path(settings.avatar_storage_dir)
    if directory.exists() and shutil.disk_usage(directory).free < size + MIN_FREE_BYTES:
        logger.error("media_disk_full")
        raise HTTPException(status_code=507, detail="Uploads are paused: the server is full")
    if owner_id is None:
        return
    used = await asyncio.to_thread(_size_on_disk, await _stored_urls(db, owner_id))
    if used + size > settings.media_quota_mb * 1024 * 1024:
        raise HTTPException(
            status_code=413,
            detail={
                "code": "storage_full",
                "message": f"Pictures can take up {settings.media_quota_mb} MB per account. "
                "Remove some first.",
            },
        )


def write_image(content: bytes, extension: str, kind: MediaKind) -> tuple[Path, str]:
    directory = Path(settings.avatar_storage_dir) / kind
    filename = f"{uuid4().hex}{extension}"
    path = directory / filename
    try:
        directory.mkdir(parents=True, exist_ok=True)
        path.write_bytes(content)
    except OSError as error:
        raise HTTPException(status_code=500, detail="Image could not be stored") from error
    return path, f"{_public_prefix(kind)}{filename}"


def delete_image(url: str | None, kind: MediaKind) -> None:
    path = stored_file(url, kind)
    if path is None:
        return
    try:
        path.unlink(missing_ok=True)
    except OSError:
        logger.exception("Could not remove a stored %s image", kind)
