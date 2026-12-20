"""User-uploaded image storage (avatars, profile backgrounds, project icons and banners).

Files live under ``AVATAR_STORAGE_DIR/<kind>/<uuid>.<ext>`` and are served by the API's
``/media`` static mount at ``AVATAR_PUBLIC_BASE_URL/media/<kind>/<file>``. Only files
created by this service (matching the generated-name pattern) are ever deleted.
"""

from __future__ import annotations

import logging
import re
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Literal
from urllib.parse import urlsplit
from uuid import uuid4

from fastapi import HTTPException

from app.core.config import settings

logger = logging.getLogger("hungernet.api")

MediaKind = Literal["avatars", "backgrounds", "projects"]
MAX_UPLOAD_BYTES: dict[str, int] = {
    "avatars": 5 * 1024 * 1024,
    "backgrounds": 8 * 1024 * 1024,
    "projects": 8 * 1024 * 1024,
}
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
    return bytes(content), extension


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
