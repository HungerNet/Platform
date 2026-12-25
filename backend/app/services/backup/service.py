"""Running backups: on a schedule, from the admin app or from the command line.

Each run is recorded in ``backup_runs``. The newest ``BACKUP_KEEP_LOCAL`` files stay in
``BACKUP_DIR``; with a bucket configured every backup is also uploaded, and uploads older than
``BACKUP_RETENTION_DAYS`` are deleted (never the last one).
"""

from __future__ import annotations

import hashlib
import logging
import re
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

from sqlalchemy import select, update
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.config import APPLICATIONS, settings
from app.db.models import BackupRun
from app.services.backup.archive import create_archive
from app.services.backup.s3 import S3Bucket, S3Error, S3Object
from app.services.email import get_settings, queue_email
from app.services.notifications import when

logger = logging.getLogger("hungernet.api")

FILE_PATTERN = re.compile(r"hungernet-\d{8}-\d{6}\.(?:tar\.gz|hnbackup)")
# A run that takes longer than this died with the process that ran it.
STALE_AFTER = timedelta(hours=6)
RUNS_KEPT = 200


def _aware(value: datetime) -> datetime:
    return value.replace(tzinfo=UTC) if value.tzinfo is None else value


def _from_jwt_secret(secret: str) -> str:
    return "jwt-secret:" + hashlib.sha256(b"HungerNet backup v1\0" + secret.encode()).hexdigest()


def encryption_key() -> str:
    """What new backups are encrypted with: ``BACKUP_ENCRYPTION_KEY``, or a key made from
    ``JWT_SECRET``, which reading a backup takes anyway. There are no unencrypted ones."""
    key = settings.backup_encryption_key
    return key.get_secret_value() if key else _from_jwt_secret(settings.jwt_secret)


def decryption_keys() -> list[str]:
    """Every key a backup may have been made with, the likeliest first."""
    secrets = [settings.jwt_secret, *settings.previous_jwt_secrets]
    return list(dict.fromkeys([encryption_key(), *map(_from_jwt_secret, secrets)]))


def bucket() -> S3Bucket | None:
    """The configured bucket, or None when uploads aren't set up."""
    secret = settings.backup_s3_secret_access_key
    if not (
        settings.backup_s3_endpoint
        and settings.backup_s3_bucket
        and settings.backup_s3_access_key_id
        and secret
    ):
        return None
    return S3Bucket(
        endpoint=settings.backup_s3_endpoint,
        bucket=settings.backup_s3_bucket,
        region=settings.backup_s3_region,
        access_key=settings.backup_s3_access_key_id,
        secret_key=secret.get_secret_value(),
    )


def configuration_problem() -> str | None:
    """A copy elsewhere is for when this server is gone, and ``JWT_SECRET`` with it."""
    if bucket() is not None and settings.backup_encryption_key is None:
        return "Set BACKUP_ENCRYPTION_KEY: uploads need a key of their own, kept somewhere else"
    return None


def local_files() -> list[Path]:
    """Backups on this machine, newest first."""
    folder = Path(settings.backup_dir)
    if not folder.is_dir():
        return []
    return sorted(
        (path for path in folder.iterdir() if FILE_PATTERN.fullmatch(path.name)),
        key=lambda path: path.name.partition(".")[0],
        reverse=True,
    )


async def remote_files(target: S3Bucket) -> list[S3Object]:
    """Backups in the bucket, newest first. Other files under the prefix are left alone."""
    found = [
        item
        for item in await target.list(settings.backup_s3_prefix)
        if FILE_PATTERN.fullmatch(item.key.removeprefix(settings.backup_s3_prefix))
    ]
    return sorted(found, key=lambda item: item.key, reverse=True)


async def _prune(target: S3Bucket | None, *, keep: Path) -> None:
    for path in local_files()[max(1, settings.backup_keep_local) :]:
        path.unlink(missing_ok=True)
    if target is None:
        return
    # With a copy in the bucket, BACKUP_KEEP_LOCAL=0 leaves nothing on this machine.
    if settings.backup_keep_local == 0:
        keep.unlink(missing_ok=True)
    cutoff = datetime.now(UTC) - timedelta(days=settings.backup_retention_days)
    for item in (await remote_files(target))[1:]:
        if item.modified < cutoff:
            await target.delete(item.key)


async def start(
    db: AsyncSession, *, trigger: str, created_by: str | None = None
) -> BackupRun | None:
    """Record a new run, or None while another one is going."""
    now = datetime.now(UTC)
    await db.execute(
        update(BackupRun)
        .where(BackupRun.status == "running", BackupRun.started_at < now - STALE_AFTER)
        .values(status="failed", finished_at=now, error="The API stopped before it finished")
        .execution_options(synchronize_session=False)
    )
    if await db.scalar(select(BackupRun.id).where(BackupRun.status == "running").limit(1)):
        await db.commit()
        return None
    run = BackupRun(trigger=trigger, status="running", started_at=now, created_by=created_by)
    db.add(run)
    await db.commit()
    return run


async def execute(
    engine: AsyncEngine, session_factory: Callable[[], Any], run_id: str
) -> BackupRun:
    """Do the work of a started run and record how it went. Doesn't raise."""
    key, target = encryption_key(), bucket()
    now = datetime.now(UTC)
    path = Path(settings.backup_dir) / f"hungernet-{now:%Y%m%d-%H%M%S}.hnbackup"
    result: dict[str, Any] = {"status": "failed", "encrypted": True}
    try:
        if problem := configuration_problem():
            raise S3Error(problem)
        manifest = await create_archive(engine, path, key=key)
        result |= {
            "filename": path.name,
            "size_bytes": path.stat().st_size,
            "tables": manifest.tables,
        }
        if target is not None:
            remote_key = f"{settings.backup_s3_prefix}{path.name}"
            await target.upload(path, remote_key)
            result |= {"uploaded": True, "remote_key": remote_key}
        result["status"] = "succeeded"
    except (S3Error, OSError, SQLAlchemyError) as error:
        logger.exception("backup_failed")
        result["error"] = str(error).splitlines()[0][:1000] or type(error).__name__
    except Exception as error:
        logger.exception("backup_failed")
        result["error"] = f"Unexpected error: {type(error).__name__}"
    if result["status"] == "succeeded":
        try:
            await _prune(target, keep=path)
        except (S3Error, OSError):  # the new backup is safe; old ones go next time
            logger.exception("backup_cleanup_failed")
    async with session_factory() as db:
        run = await db.get(BackupRun, run_id)
        for name, value in result.items():
            setattr(run, name, value)
        run.finished_at = datetime.now(UTC)
        if run.status == "failed":
            await _alert(db, run)
        await db.commit()
        return run


async def _alert(db: AsyncSession, run: BackupRun) -> None:
    for address in (await get_settings(db)).error_alert_recipients:
        await queue_email(
            db,
            template="backup_failed",
            to=address,
            context={
                "when": when(run.started_at),
                "error": run.error or "",
                "url": f"{APPLICATIONS['admin'].origin}/backups",
            },
        )


async def due(db: AsyncSession) -> bool:
    """Whether the schedule wants a backup now. A failed one is tried again after an hour."""
    if not settings.backup_enabled:
        return False
    now = datetime.now(UTC)
    last_success = await db.scalar(
        select(BackupRun.started_at)
        .where(BackupRun.status == "succeeded")
        .order_by(BackupRun.started_at.desc())
        .limit(1)
    )
    interval = timedelta(hours=settings.backup_interval_hours)
    if last_success is not None and now - _aware(last_success) < interval:
        return False
    last_try = await db.scalar(
        select(BackupRun.started_at).order_by(BackupRun.started_at.desc()).limit(1)
    )
    return last_try is None or now - _aware(last_try) >= min(interval, timedelta(hours=1))
