from __future__ import annotations

import asyncio
from datetime import UTC, datetime

import typer
from sqlalchemy import update
from sqlalchemy.exc import SQLAlchemyError

from app.core.security import (
    encrypt_totp_secret,
    hash_password,
    hash_totp_secret,
    new_totp_secret,
)
from app.db.models import AppRefreshToken, AuditEvent, Session
from app.db.session import SessionLocal
from app.services.bootstrap import SuperuserConfig, ensure_superuser, superuser_config

app = typer.Typer(no_args_is_help=True, help="HungerNet superuser setup.")


@app.callback()
def main() -> None:
    """Manage the configured HungerNet superuser."""


async def _rotate_superuser(config: SuperuserConfig, secret: str) -> None:
    async with SessionLocal() as db:
        async with db.begin():
            user, _ = await ensure_superuser(db, config)
            if user is None or config.password is None:
                raise ValueError("SUPERUSER_PASSWORD is required")
            user.password_hash = hash_password(config.password)
            user.totp_secret = encrypt_totp_secret(secret)
            user.totp_secret_hash = hash_totp_secret(secret)
            user.totp_enabled = True
            now = datetime.now(UTC)
            await db.execute(
                update(Session)
                .where(Session.user_id == user.id, Session.revoked_at.is_(None))
                .values(revoked_at=now)
            )
            await db.execute(
                update(AppRefreshToken)
                .where(AppRefreshToken.user_id == user.id, AppRefreshToken.revoked_at.is_(None))
                .values(revoked_at=now)
            )
            db.add(
                AuditEvent(
                    actor_user_id=None,
                    action="superuser.configured",
                    target_type="user",
                    target_id=user.id,
                    details="Superuser password and OTP seed rotated through CLI",
                )
            )


@app.command("setup-superuser")
def setup_superuser() -> None:
    """Create or rotate the configured superuser and print a new OTP seed once."""
    try:
        config = superuser_config()
    except ValueError as error:
        typer.echo(str(error), err=True)
        raise typer.Exit(code=2) from None
    if not config.password:
        typer.echo("Missing required environment variable: SUPERUSER_PASSWORD", err=True)
        raise typer.Exit(code=2)

    secret = new_totp_secret()
    try:
        asyncio.run(_rotate_superuser(config, secret))
    except (SQLAlchemyError, ValueError, RuntimeError) as error:
        typer.echo(f"Could not configure the superuser: {error}", err=True)
        raise typer.Exit(code=1) from None

    typer.echo(
        f"Superuser @{config.username} is ready. "
        "Scan this OTP seed now; it will not be shown again:"
    )
    typer.echo(secret)
