"""``python -m app.cli.backup``: make, list, check, download and restore backups."""

from __future__ import annotations

import asyncio
from pathlib import Path

import typer

from app.core.config import settings
from app.db.session import SessionLocal, engine
from app.services.backup import archive, service
from app.services.backup.crypto import BackupDecryptionError
from app.services.backup.s3 import S3Error

app = typer.Typer(no_args_is_help=True, help="HungerNet backups.")


def _size(value: int) -> str:
    return f"{value / 1_000_000:.1f} MB"


def _fail(error: Exception) -> typer.Exit:
    typer.secho(str(error), fg=typer.colors.RED, err=True)
    return typer.Exit(1)


@app.command()
def create() -> None:
    """Back up now, whatever the schedule says (uploads too, if a bucket is set up)."""

    async def run() -> int:
        async with SessionLocal() as db:
            started = await service.start(db, trigger="cli")
        if started is None:
            typer.echo("Another backup is running.")
            return 1
        finished = await service.execute(engine, SessionLocal, started.id)
        await engine.dispose()
        if finished.status != "succeeded":
            typer.secho(f"Backup failed: {finished.error}", fg=typer.colors.RED, err=True)
            return 1
        where = finished.remote_key or str(Path(settings.backup_dir) / str(finished.filename))
        lock = "encrypted" if finished.encrypted else "NOT encrypted"
        typer.echo(f"{where} ({_size(finished.size_bytes or 0)}, {lock})")
        return 0

    raise typer.Exit(asyncio.run(run()))


@app.command("list")
def list_backups() -> None:
    """Backups on this machine and in the bucket."""
    for path in service.local_files():
        typer.echo(f"local   {path.name}  {_size(path.stat().st_size)}")
    target = service.bucket()
    if target is None:
        return
    try:
        for item in asyncio.run(service.remote_files(target)):
            typer.echo(f"bucket  {item.key}  {_size(item.size)}")
    except S3Error as error:
        raise _fail(error) from error


@app.command()
def download(key: str, to: Path = Path(".")) -> None:
    """Copy a backup out of the bucket (KEY as shown by ``list``)."""
    target = service.bucket()
    if target is None:
        raise _fail(RuntimeError("No bucket is set up (BACKUP_S3_*)"))
    destination = to / key.rsplit("/", 1)[-1] if to.is_dir() else to
    try:
        asyncio.run(target.download(key, destination))
    except S3Error as error:
        raise _fail(error) from error
    typer.echo(str(destination))


@app.command()
def verify(path: Path) -> None:
    """Decrypt a backup and check that every row can be read back."""
    try:
        with archive.opened(path, service.decryption_keys()) as content:
            manifest = archive.verify_content(content)
    except (archive.BackupError, BackupDecryptionError, OSError) as error:
        raise _fail(error) from error
    rows = sum(manifest.tables.values())
    typer.echo(
        f"OK: {rows} rows in {len(manifest.tables)} tables, {manifest.media_files} files, "
        f"from {manifest.created_at} (database revision {manifest.revision})"
    )


@app.command()
def restore(
    path: Path,
    replace: bool = typer.Option(False, help="Erase what the database holds now."),
    skip_media: bool = typer.Option(False, help="Leave uploaded files alone."),
    yes: bool = typer.Option(False, "--yes", help="Don't ask for confirmation."),
) -> None:
    """Load a backup into this database. Stop the API first.

    Set the same JWT_SECRET the backup was made with, or authenticators and stored credentials
    won't decrypt.
    """
    if replace and not yes:
        typer.confirm("This erases everything in the database first. Continue?", abort=True)

    async def run(content: Path) -> archive.Manifest:
        try:
            return await archive.restore_content(engine, content, replace=replace)
        finally:
            await engine.dispose()

    try:
        with archive.opened(path, service.decryption_keys()) as content:
            manifest = asyncio.run(run(content))
            files = 0 if skip_media else archive.restore_media(content)
    except (archive.BackupError, BackupDecryptionError, OSError) as error:
        raise _fail(error) from error
    typer.echo(f"Restored {sum(manifest.tables.values())} rows and {files} files.")


if __name__ == "__main__":
    app()
