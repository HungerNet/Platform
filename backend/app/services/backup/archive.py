"""Writing and reading backup archives.

An archive is a ``.tar.gz`` with ``manifest.json``, one ``db/<table>.jsonl`` per table (one row
per line) and the uploaded files under ``media/``, encrypted when a key is set. Reading it back
doesn't need Postgres tools, or even the same version of the database.

Values that are encrypted in the database (authenticator secrets, provider and email
credentials) stay encrypted with ``JWT_SECRET``: restoring needs the same one.
"""

from __future__ import annotations

import asyncio
import json
import shutil
import tarfile
import tempfile
from collections.abc import Iterator, Sequence
from contextlib import contextmanager
from dataclasses import dataclass, field
from datetime import UTC, date, datetime
from decimal import Decimal
from pathlib import Path
from typing import Any

from sqlalchemy import JSON, Column, Date, DateTime, MetaData, Numeric, Table, func, select, text
from sqlalchemy.ext.asyncio import AsyncConnection, AsyncEngine

from app.core.config import settings
from app.db.base import Base
from app.services.backup.crypto import (
    BackupDecryptionError,
    decrypt_file,
    encrypt_file,
    is_encrypted,
)

FORMAT = 1
BATCH = 500
# Minutes-long sign-in state and emailed links: worthless later, so not worth keeping copies of.
SKIPPED_TABLES = frozenset({"account_tokens", "oauth_transactions", "backup_runs"})


class BackupError(Exception):
    pass


@dataclass
class Manifest:
    created_at: str
    revision: str | None
    tables: dict[str, int] = field(default_factory=dict)
    media_files: int = 0
    release: str | None = None
    format: int = FORMAT


async def database_revision(connection: AsyncConnection) -> str | None:
    """The Alembic revision, or None for a database that wasn't made by migrations."""
    exists = await connection.run_sync(lambda sync: sync.dialect.has_table(sync, "alembic_version"))
    if not exists:
        return None
    return await connection.scalar(text("SELECT version_num FROM alembic_version"))


# Writing -------------------------------------------------------------------------------------


def _encode(value: Any) -> Any:
    if isinstance(value, datetime):
        return (value.replace(tzinfo=UTC) if value.tzinfo is None else value).isoformat()
    if isinstance(value, date):
        return value.isoformat()
    if isinstance(value, Decimal):
        return str(value)
    raise TypeError(f"Can't back up a {type(value).__name__}")


async def _dump_table(connection: AsyncConnection, table: Table, path: Path) -> int:
    count = 0
    with path.open("w", encoding="utf-8", newline="\n") as file:
        result = await connection.stream(select(table), execution_options={"yield_per": BATCH})
        async for row in result.mappings():
            line = json.dumps(dict(row), default=_encode, ensure_ascii=False)
            file.write(line + "\n")
            count += 1
    return count


def _media_files() -> Iterator[tuple[Path, str]]:
    root = Path(settings.avatar_storage_dir)
    if not root.is_dir():
        return
    for path in sorted(root.rglob("*")):
        if path.is_file() and not path.is_symlink():
            yield path, f"media/{path.relative_to(root).as_posix()}"


def _pack(folder: Path, target: Path, manifest: Manifest, key: str | None) -> None:
    plain = folder / "archive.tar.gz"
    with tarfile.open(plain, "w:gz", compresslevel=6) as archive:
        for path, name in _media_files():
            try:
                archive.add(path, name, recursive=False)
            except FileNotFoundError:
                continue  # deleted while the backup ran
            manifest.media_files += 1
        for table in manifest.tables:
            archive.add(folder / f"{table}.jsonl", f"db/{table}.jsonl")
        details = folder / "manifest.json"
        details.write_text(json.dumps(manifest.__dict__, indent=2), encoding="utf-8")
        archive.add(details, "manifest.json")
    # Written next to the final name first, so a crash never leaves half a backup behind it.
    partial = target.with_name(f".{target.name}.partial")
    try:
        if key:
            encrypt_file(plain, partial, key)
        else:
            shutil.copyfile(plain, partial)
        partial.replace(target)
    finally:
        partial.unlink(missing_ok=True)


async def create_archive(engine: AsyncEngine, target: Path, *, key: str | None) -> Manifest:
    """Back everything up to ``target``, reading the database in one consistent snapshot."""
    target.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="hungernet-backup-", dir=target.parent) as name:
        folder = Path(name)
        async with engine.connect() as connection:
            if connection.dialect.name == "postgresql":
                connection = await connection.execution_options(isolation_level="REPEATABLE READ")
            manifest = Manifest(
                created_at=datetime.now(UTC).isoformat(),
                revision=await database_revision(connection),
                release=settings.release,
            )
            for table in Base.metadata.sorted_tables:
                if table.name not in SKIPPED_TABLES:
                    manifest.tables[table.name] = await _dump_table(
                        connection, table, folder / f"{table.name}.jsonl"
                    )
        await asyncio.to_thread(_pack, folder, target, manifest, key)
    return manifest


# Reading -------------------------------------------------------------------------------------


def _decrypt(path: Path, plain: Path, keys: Sequence[str]) -> None:
    for index, key in enumerate(keys, start=1):
        try:
            return decrypt_file(path, plain, key)
        except BackupDecryptionError:
            if index == len(keys):
                raise
    raise BackupError("This backup is encrypted: set BACKUP_ENCRYPTION_KEY")


@contextmanager
def opened(path: Path, keys: Sequence[str]) -> Iterator[Path]:
    """The archive unpacked into a temporary folder (decrypted first when it needs to be)."""
    with tempfile.TemporaryDirectory(prefix="hungernet-restore-") as name:
        folder = Path(name)
        plain = path
        if is_encrypted(path):
            plain = folder / "archive.tar.gz"
            _decrypt(path, plain, keys)
        content = folder / "content"
        content.mkdir()
        try:
            with tarfile.open(plain, "r:gz") as archive:
                archive.extractall(content, filter="data")
        except (tarfile.TarError, OSError, EOFError) as error:
            raise BackupError(f"The backup can't be read: {error}") from error
        yield content


def read_manifest(content: Path) -> Manifest:
    try:
        values = json.loads((content / "manifest.json").read_text(encoding="utf-8"))
    except (OSError, ValueError) as error:
        raise BackupError("The backup has no readable manifest") from error
    if values.get("format") != FORMAT:
        raise BackupError(f"This backup uses format {values.get('format')}, not {FORMAT}")
    return Manifest(**values)


def _decode(column: Column[Any], value: Any) -> Any:
    if value is None or isinstance(column.type, JSON):
        return value
    if isinstance(column.type, DateTime):
        moment = datetime.fromisoformat(value)
        return moment if column.type.timezone else moment.astimezone(UTC).replace(tzinfo=None)
    if isinstance(column.type, Date):
        return date.fromisoformat(value)
    if isinstance(column.type, Numeric):
        return Decimal(value) if isinstance(value, str) else value
    return value


def _rows(path: Path) -> Iterator[dict[str, Any]]:
    with path.open(encoding="utf-8") as file:
        for line in file:
            if line.strip():
                yield json.loads(line)


def verify_content(content: Path) -> Manifest:
    """Read every row back and compare the counts with the manifest."""
    manifest = read_manifest(content)
    for name, expected in manifest.tables.items():
        found = sum(1 for _ in _rows(content / "db" / f"{name}.jsonl"))
        if found != expected:
            raise BackupError(f"{name}: {found} rows, the manifest says {expected}")
    return manifest


async def restore_content(engine: AsyncEngine, content: Path, *, replace: bool) -> Manifest:
    """Load an unpacked backup into a migrated database, in one transaction.

    The database must be at the revision the backup was made at: migrate to it, restore, then
    migrate to the newest. One that holds accounts is only overwritten with ``replace``.
    """
    manifest = verify_content(content)
    async with engine.begin() as connection:
        revision = await database_revision(connection)
        if manifest.revision and revision != manifest.revision:
            raise BackupError(
                f"The backup is from database revision {manifest.revision} and this database is "
                f"at {revision or 'none'}. Run `alembic upgrade {manifest.revision}` on an empty "
                "database, restore, then run `alembic upgrade head`."
            )
        # The tables as they are in the database, which may be older than this code.
        metadata = MetaData()
        await connection.run_sync(metadata.reflect)
        tables = [table for table in metadata.sorted_tables if table.name != "alembic_version"]
        for table in tables:
            for column in table.columns:
                if isinstance(column.type, JSON):
                    column.type.none_as_null = True  # an empty value stays SQL NULL
        missing = set(manifest.tables) - {table.name for table in tables}
        if missing:
            raise BackupError(f"The database has no {', '.join(sorted(missing))} table")
        users = metadata.tables["users"]
        if not replace and await connection.scalar(select(func.count()).select_from(users)):
            raise BackupError("This database already has accounts: use --replace to erase them")
        for table in reversed(tables):
            await connection.execute(table.delete())
        for table in tables:
            if table.name not in manifest.tables:
                continue
            batch: list[dict[str, Any]] = []
            for row in _rows(content / "db" / f"{table.name}.jsonl"):
                batch.append(
                    {
                        name: _decode(table.columns[name], value)
                        for name, value in row.items()
                        if name in table.columns
                    }
                )
                if len(batch) >= BATCH:
                    await connection.execute(table.insert(), batch)
                    batch = []
            if batch:
                await connection.execute(table.insert(), batch)
    return manifest


def restore_media(content: Path) -> int:
    """Copy the uploaded files back (files already there with the same name are replaced)."""
    source, target = content / "media", Path(settings.avatar_storage_dir)
    count = 0
    for path in source.rglob("*") if source.is_dir() else ():
        if path.is_file():
            destination = target / path.relative_to(source)
            destination.parent.mkdir(parents=True, exist_ok=True)
            destination.write_bytes(path.read_bytes())
            count += 1
    return count
