"""Username generation.

Usernames are derived from display names: Unicode is folded to ASCII, everything except
``[a-z0-9_]`` is dropped, and collisions get the lowest free numeric suffix starting at 2
(``johnsmith``, ``johnsmith2``, ``johnsmith3``...). The same rules apply to local sign-up,
OAuth sign-up, and profile edits, so behaviour is identical in every deployment mode.

``SUPERUSER_USERNAME`` is reserved: nobody else can sign up with it or change to it, and the
superuser that has it keeps it.
"""

from __future__ import annotations

import re
import unicodedata

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.db.models import User

USERNAME_PATTERN = re.compile(r"^[a-z0-9_]{1,64}$")
MAX_USERNAME_LENGTH = 64
FALLBACK_USERNAME = "user"


def slugify_username(value: str) -> str:
    """``"John Smith"`` -> ``"johnsmith"``; ``"Zoë-Ä"`` -> ``"zoe_a"``; empty -> ``"user"``."""
    folded = unicodedata.normalize("NFKD", value).encode("ascii", "ignore").decode("ascii")
    slug = re.sub(r"[^a-z0-9_]", "", folded.lower().replace("-", "_"))[:MAX_USERNAME_LENGTH]
    return slug or FALLBACK_USERNAME


def superuser_username() -> str:
    return (settings.superuser_username or "").strip().lower()


def ensure_can_rename(user: User) -> None:
    """409 for the configured superuser: the API would make a new one at its next start."""
    if user.is_superuser and user.username == superuser_username():
        raise HTTPException(
            status_code=409,
            detail="This username is set in the API's configuration (SUPERUSER_USERNAME)",
        )


async def _taken_usernames(
    db: AsyncSession, base: str, *, exclude_user_id: str | None = None
) -> set[str]:
    query = select(User.username).where(User.username.startswith(base, autoescape=True))
    if exclude_user_id is not None:
        query = query.where(User.id != exclude_user_id)
    return set((await db.scalars(query)).all())


async def unique_username(
    db: AsyncSession,
    requested: str,
    *,
    exclude_user_id: str | None = None,
    reserved: bool = False,
) -> str:
    """Return ``requested`` if free, otherwise ``requested`` + the lowest free suffix >= 2.

    ``reserved``: whether it may be the superuser's name.
    """
    if not USERNAME_PATTERN.fullmatch(requested):
        raise ValueError("Username must be 1-64 lowercase letters, numbers, or underscores")
    taken = await _taken_usernames(db, requested, exclude_user_id=exclude_user_id)
    if not reserved:
        taken.add(superuser_username())
    if requested not in taken:
        return requested
    suffix = 2
    while True:
        suffix_text = str(suffix)
        base = requested[: MAX_USERNAME_LENGTH - len(suffix_text)]
        candidate = f"{base}{suffix_text}"
        if base != requested:
            # A 64-character name had to be shortened; the prefetched set doesn't cover it.
            taken |= await _taken_usernames(db, candidate, exclude_user_id=exclude_user_id)
        if candidate not in taken:
            return candidate
        suffix += 1


async def generate_username(db: AsyncSession, display_name: str) -> str:
    return await unique_username(db, slugify_username(display_name))
