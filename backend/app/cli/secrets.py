"""``python -m app.cli.secrets``: finish replacing ``JWT_SECRET`` or ``ENCRYPTION_KEY``.

Put the new value in its place and the old one in ``JWT_SECRET_PREVIOUS`` or
``ENCRYPTION_KEY_PREVIOUS``, restart, run ``reencrypt``, then remove the old one when recovery
codes made before may stop working (docs/security.md).
"""

from __future__ import annotations

import asyncio
from typing import Any

import typer
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import reencrypt_secret
from app.db.models import EmailMessage, EmailTransport, HungerApiIssuer, OAuthProviderConfig, User
from app.db.session import SessionLocal, engine

app = typer.Typer(no_args_is_help=True, help="Stored secrets.")

STORED: tuple[tuple[Any, str], ...] = (
    (User, "totp_secret"),
    (EmailMessage, "payload"),
    (EmailTransport, "encrypted_api_token"),
    (EmailTransport, "encrypted_smtp_password"),
    (HungerApiIssuer, "encrypted_secret"),
    (OAuthProviderConfig, "encrypted_client_secret"),
)


async def reencrypt_all(db: AsyncSession) -> tuple[int, list[str]]:
    """Encrypt every stored secret with the current key: how many, and which couldn't be read.
    The caller commits."""
    done, unreadable = 0, []
    for model, name in STORED:
        column = getattr(model, name)
        [key] = model.__table__.primary_key.columns
        rows = (await db.execute(select(key, column).where(column.is_not(None)))).all()
        for row_id, value in rows:
            try:
                fresh = reencrypt_secret(str(value))
            except ValueError:
                unreadable.append(f"{model.__tablename__}.{name} {row_id}")
                continue
            # Only if it's still what we read: somebody may be changing it right now.
            await db.execute(
                update(model)
                .where(key == row_id, column == value)
                .values({name: fresh})
                .execution_options(synchronize_session=False)
            )
            done += 1
    return done, unreadable


@app.callback()
def _group() -> None:
    """Keeps ``reencrypt`` a command of its own."""


@app.command()
def reencrypt() -> None:
    """Encrypt authenticators and other services' credentials with the current key."""

    async def run() -> tuple[int, list[str]]:
        async with SessionLocal() as db:
            result = await reencrypt_all(db)
            await db.commit()
        await engine.dispose()
        return result

    done, unreadable = asyncio.run(run())
    typer.echo(f"Encrypted {done} secrets with the current key.")
    for name in unreadable:
        typer.secho(f"Can't be read with any configured key: {name}", fg="red", err=True)
    raise typer.Exit(1 if unreadable else 0)


if __name__ == "__main__":
    app()
