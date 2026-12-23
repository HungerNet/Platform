"""Startup bootstrap: system roles, permission rows, and the configured superuser.

Runs on every API start (idempotent). The superuser is the canonical top-level account:

* identified by ``SUPERUSER_USERNAME`` (lowercased),
* shown as ``SUPERUSER_DISPLAYNAME``,
* created with ``SUPERUSER_PASSWORD`` only when the account does not exist yet.

An account that has the name but isn't a superuser is never made one: it could be anybody's.

An existing superuser's password is never overwritten at startup; use
``python -m app.cli setup-superuser`` to rotate the password and issue a TOTP seed. A newly
created superuser has no authenticator yet, so the first sign-in walks through the normal
mandatory MFA enrollment (the superuser role requires MFA).
"""

from __future__ import annotations

import logging
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.config import settings
from app.core.security import hash_password, validate_password
from app.db.models import AuditEvent, User
from app.services.permission_service import PermissionService, is_superuser
from app.services.username_service import USERNAME_PATTERN, superuser_username

logger = logging.getLogger("hungernet.api")


class UsernameTakenError(ValueError):
    """``SUPERUSER_USERNAME`` belongs to an account that isn't a superuser."""


@dataclass(frozen=True)
class SuperuserConfig:
    username: str
    display_name: str
    password: str | None


def superuser_config() -> SuperuserConfig:
    username = superuser_username()
    if not USERNAME_PATTERN.fullmatch(username):
        raise ValueError(
            "SUPERUSER_USERNAME must be 1-64 lowercase letters, numbers, or underscores"
        )
    display_name = (settings.superuser_displayname or "").strip() or username
    password = (
        settings.superuser_password.get_secret_value() if settings.superuser_password else None
    ) or None
    if password is not None:
        validate_password(password)
    return SuperuserConfig(username=username, display_name=display_name[:120], password=password)


async def ensure_superuser(db: AsyncSession, config: SuperuserConfig) -> tuple[User | None, bool]:
    """Create the superuser if missing and ensure it holds the superuser role.

    Returns ``(user, created)``. ``user`` is ``None`` when the account does not exist and no
    password is configured (nothing can be created safely). Raises ``UsernameTakenError`` if
    somebody else has the name.
    """
    _, superuser_role = await PermissionService.seed_system_roles(db)
    user = await db.scalar(
        select(User).where(User.username == config.username).options(selectinload(User.roles))
    )
    created = False
    if user is None:
        if not config.password:
            return None, False
        user = User(
            username=config.username,
            display_name=config.display_name,
            password_hash=hash_password(config.password),
            totp_enabled=False,
            roles=[superuser_role],
        )
        db.add(user)
        await db.flush()
        db.add(
            AuditEvent(
                actor_user_id=None,
                action="superuser.created",
                target_type="user",
                target_id=user.id,
                details="Superuser created from environment configuration",
            )
        )
        created = True
    elif not is_superuser(user):
        raise UsernameTakenError(
            f"@{config.username} exists and is not a superuser. Rename that account, or choose "
            "another SUPERUSER_USERNAME"
        )
    user.is_superuser = True
    user.is_active = True
    user.display_name = config.display_name
    if superuser_role not in user.roles:
        user.roles.append(superuser_role)
    return user, created


async def run_startup_bootstrap(session_factory) -> None:
    if not settings.superuser_bootstrap_enabled:
        return
    try:
        config = superuser_config()
        async with session_factory() as db:
            user, created = await ensure_superuser(db, config)
            await db.commit()
        if user is None:
            logger.warning(
                "superuser_bootstrap_skipped",
                extra={"reason": "SUPERUSER_PASSWORD is not set and the account does not exist"},
            )
        elif created:
            logger.info("superuser_created", extra={"username": config.username})
    except UsernameTakenError as error:
        logger.error("superuser_bootstrap_skipped", extra={"reason": str(error)})
    except Exception:  # noqa: BLE001 - never block API startup; health checks report DB issues
        logger.exception("superuser_bootstrap_failed")
