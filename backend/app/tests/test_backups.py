"""Backups can be restored, can't be read or altered without the key, and clean up after
themselves."""

from __future__ import annotations

import io
import json
import tarfile
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from pathlib import Path
from urllib.parse import unquote

import httpx
import pytest
from pydantic import SecretStr
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.core.config import settings
from app.db.base import Base
from app.db.models import AuditEvent, BackupRun, Project, Session, User
from app.services.backup import archive, crypto, service
from app.services.backup.s3 import S3Bucket, S3Error, sign
from app.services.email import get_settings
from app.tests.helpers import make_user, set_up_email, sign_in

KEY = "a long backup passphrase that nobody guesses"


@pytest.fixture(autouse=True)
def _folders(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "backup_dir", tmp_path / "backups")
    monkeypatch.setattr(settings, "avatar_storage_dir", tmp_path / "media")
    # scrypt at full strength takes a noticeable moment per file.
    monkeypatch.setattr(crypto, "SCRYPT_COST", 2**10)


# Encryption ----------------------------------------------------------------------------------


@pytest.mark.parametrize("size", [0, 1, crypto.CHUNK_BYTES, crypto.CHUNK_BYTES * 2 + 5])
def test_encryption_round_trip(tmp_path: Path, size: int) -> None:
    plain, sealed, opened = (tmp_path / name for name in ("plain", "sealed", "opened"))
    plain.write_bytes(bytes(index % 251 for index in range(size)))
    crypto.encrypt_file(plain, sealed, KEY)
    assert crypto.is_encrypted(sealed) and not crypto.is_encrypted(plain)
    crypto.decrypt_file(sealed, opened, KEY)
    assert opened.read_bytes() == plain.read_bytes()


def test_wrong_keys_and_altered_files_are_refused(tmp_path: Path) -> None:
    plain, sealed, opened = (tmp_path / name for name in ("plain", "sealed", "opened"))
    plain.write_bytes(b"x" * (crypto.CHUNK_BYTES * 2 + 10))
    crypto.encrypt_file(plain, sealed, KEY)
    original = sealed.read_bytes()
    header = len(crypto.MAGIC) + crypto.SALT_BYTES + crypto.PREFIX_BYTES
    chunk = crypto.CHUNK_BYTES + crypto.TAG_BYTES
    first, second = original[header : header + chunk], original[header + chunk : header + 2 * chunk]
    altered = {
        "flipped bit": original[:-1] + bytes([original[-1] ^ 1]),
        "last chunk missing": original[: header + 2 * chunk],
        "chunks swapped": original[:header] + second + first + original[header + 2 * chunk :],
        "cut inside the header": original[: header - 3],
    }
    for name, content in altered.items():
        sealed.write_bytes(content)
        with pytest.raises(crypto.BackupDecryptionError):
            crypto.decrypt_file(sealed, opened, KEY)
        assert not opened.exists(), name
    sealed.write_bytes(original)
    with pytest.raises(crypto.BackupDecryptionError, match="wrong BACKUP_ENCRYPTION_KEY"):
        crypto.decrypt_file(sealed, opened, "another key")


# Archives ------------------------------------------------------------------------------------


async def _fill(db) -> User:
    user = await make_user(db, "alex", display_name="Älex ✓", email_preferences={"activity": False})
    db.add_all(
        [
            Project(slug="lumen", title="Lumen", description='Quotes " and\nnew lines'),
            Session(
                user_id=user.id,
                token_hash="hash",
                expires_at=datetime(2030, 1, 2, 3, 4, 5, tzinfo=UTC),
                last_seen_at=datetime.now(UTC),
            ),
            AuditEvent(
                actor_user_id=user.id, action="x", target_type="user", target_id="1", details=None
            ),
        ]
    )
    await db.commit()
    return user


async def _empty_database(path: Path):
    engine = create_async_engine(f"sqlite+aiosqlite:///{path.as_posix()}")
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    return engine


@pytest.mark.asyncio
@pytest.mark.parametrize("key", [None, KEY])
async def test_a_backup_restores_everything(db, engine, tmp_path: Path, key: str | None) -> None:
    user = await _fill(db)
    image = tmp_path / "media" / "avatars" / "a.png"
    image.parent.mkdir(parents=True)
    image.write_bytes(b"image")
    target = tmp_path / "backup"
    manifest = await archive.create_archive(engine, target, key=key)
    assert manifest.tables["users"] == 1 and manifest.media_files == 1
    assert "account_tokens" not in manifest.tables
    assert crypto.is_encrypted(target) == (key is not None)
    assert [path.name for path in tmp_path.iterdir() if "hungernet-backup" in path.name] == []

    other = await _empty_database(tmp_path / "other.db")
    image.unlink()
    with archive.opened(target, [key] if key else []) as content:
        await archive.restore_content(other, content, replace=False)
        assert archive.restore_media(content) == 1
        # Twice would double everything, so that has to be asked for.
        with pytest.raises(archive.BackupError, match="--replace"):
            await archive.restore_content(other, content, replace=False)
        await archive.restore_content(other, content, replace=True)
    assert image.read_bytes() == b"image"
    async with async_sessionmaker(other)() as restored:
        copy = await restored.scalar(select(User))
        assert (copy.id, copy.display_name) == (user.id, "Älex ✓")
        assert copy.email_preferences == {"activity": False}
        project = await restored.scalar(select(Project))
        assert project.description == 'Quotes " and\nnew lines'
        expires_at = (await restored.scalar(select(Session))).expires_at
        assert expires_at.replace(tzinfo=UTC) == datetime(2030, 1, 2, 3, 4, 5, tzinfo=UTC)
        event = await restored.scalar(select(AuditEvent))
        assert event.actor_user_id == user.id and event.details is None
    for table in Base.metadata.sorted_tables:
        async with engine.connect() as before, other.connect() as after:
            count = select(func.count()).select_from(table)
            assert await before.scalar(count) == await after.scalar(count), table.name
    await other.dispose()


@pytest.mark.asyncio
async def test_damaged_or_foreign_backups_are_refused(db, engine, tmp_path: Path) -> None:
    await _fill(db)
    target = tmp_path / "backup.tar.gz"
    await archive.create_archive(engine, target, key=None)
    with archive.opened(target, []) as content:
        manifest = json.loads((content / "manifest.json").read_text())
        for change, message in (
            ({"format": 99}, "format 99"),
            ({"tables": manifest["tables"] | {"users": 5}}, "users: 1 rows"),
            ({"revision": "20200101_old"}, "revision 20200101_old"),
        ):
            (content / "manifest.json").write_text(json.dumps(manifest | change))
            with pytest.raises(archive.BackupError, match=message):
                await archive.restore_content(engine, content, replace=True)
    assert await db.scalar(select(func.count()).select_from(User)) == 1  # nothing was erased

    crypto.encrypt_file(target, tmp_path / "sealed", KEY)
    with (
        pytest.raises(archive.BackupError, match="encrypted"),
        archive.opened(tmp_path / "sealed", []),
    ):
        pass
    escaping = tmp_path / "escape.tar.gz"
    with tarfile.open(escaping, "w:gz") as bad:
        entry = tarfile.TarInfo("../../escaped.txt")
        entry.size = 1
        bad.addfile(entry, io.BytesIO(b"x"))
    with pytest.raises(archive.BackupError), archive.opened(escaping, []):
        pass


# Buckets -------------------------------------------------------------------------------------


def test_requests_are_signed_like_aws_documents() -> None:
    """The GET example of the AWS Signature Version 4 documentation."""
    empty = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
    authorization = sign(
        method="GET",
        url="https://examplebucket.s3.amazonaws.com/test.txt",
        query={},
        headers={
            "Host": "examplebucket.s3.amazonaws.com",
            "Range": "bytes=0-9",
            "x-amz-content-sha256": empty,
            "x-amz-date": "20130524T000000Z",
        },
        payload_hash=empty,
        region="us-east-1",
        access_key="AKIAIOSFODNN7EXAMPLE",
        secret_key="wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
        now=datetime(2013, 5, 24, tzinfo=UTC),
    )
    assert authorization.endswith(
        "SignedHeaders=host;range;x-amz-content-sha256;x-amz-date,"
        "Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41"
    )


class Bucket:
    """An S3 bucket in memory, listing two objects a page."""

    def __init__(self) -> None:
        self.objects: dict[str, tuple[bytes, datetime]] = {}
        self.fail: Callable[[httpx.Request], bool] = lambda _request: False

    def __call__(self, request: httpx.Request) -> httpx.Response:
        assert request.headers["authorization"].startswith("AWS4-HMAC-SHA256 Credential=key/")
        if self.fail(request):
            error = "<Error><Code>SignatureDoesNotMatch</Code><Message>no</Message></Error>"
            return httpx.Response(403, content=error)
        key = unquote(request.url.path).removeprefix("/copies").removeprefix("/")
        if request.method == "PUT":
            self.objects[key] = (request.content, datetime.now(UTC))
            return httpx.Response(200)
        if request.method == "DELETE":
            self.objects.pop(key, None)
            return httpx.Response(204)
        if key:
            return httpx.Response(200, content=self.objects[key][0])
        start = int(request.url.params.get("continuation-token", 0))
        names = sorted(n for n in self.objects if n.startswith(request.url.params["prefix"]))
        more = start + 2 < len(names)
        rows = "".join(
            f"<Contents><Key>{name}</Key><Size>{len(self.objects[name][0])}</Size>"
            f"<LastModified>{self.objects[name][1]:%Y-%m-%dT%H:%M:%S.000Z}</LastModified>"
            "</Contents>"
            for name in names[start : start + 2]
        )
        token = f"<NextContinuationToken>{start + 2}</NextContinuationToken>" if more else ""
        return httpx.Response(
            200,
            content='<ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/">'
            f"<IsTruncated>{str(more).lower()}</IsTruncated>{rows}{token}</ListBucketResult>",
        )


@pytest.fixture
def bucket(monkeypatch: pytest.MonkeyPatch) -> Bucket:
    fake = Bucket()
    monkeypatch.setattr(settings, "backup_encryption_key", SecretStr(KEY))
    monkeypatch.setattr(
        service,
        "bucket",
        lambda: S3Bucket(
            endpoint="https://account.r2.cloudflarestorage.com",
            bucket="copies",
            region="auto",
            access_key="key",
            secret_key="secret",
            transport=httpx.MockTransport(fake),
        ),
    )
    return fake


@pytest.mark.asyncio
async def test_backups_are_uploaded_and_old_ones_removed(
    db, engine, sessions, bucket: Bucket, tmp_path: Path, monkeypatch
) -> None:
    monkeypatch.setattr(settings, "backup_keep_local", 1)
    old = datetime.now(UTC) - timedelta(days=settings.backup_retention_days + 1)
    for name in ("hungernet-20200101-000000.hnbackup", "hungernet-20200102-000000.hnbackup"):
        bucket.objects[f"hungernet/{name}"] = (b"old", old)
    bucket.objects["hungernet/notes.txt"] = (b"mine", old)
    (tmp_path / "backups").mkdir()
    (tmp_path / "backups" / "hungernet-20200101-000000.hnbackup").write_bytes(b"old")
    (tmp_path / "backups" / "notes.txt").write_bytes(b"mine")

    run = await service.start(db, trigger="manual")
    assert await service.start(db, trigger="manual") is None  # one at a time
    done = await service.execute(engine, sessions, run.id)
    assert (done.status, done.uploaded, done.encrypted, done.error) == (
        "succeeded",
        True,
        True,
        None,
    )
    assert set(bucket.objects) == {done.remote_key, "hungernet/notes.txt"}
    assert {path.name for path in (tmp_path / "backups").iterdir()} == {
        done.filename,
        "notes.txt",
    }
    copy = tmp_path / "copy"
    await service.bucket().download(done.remote_key, copy)
    with archive.opened(copy, [KEY]) as content:
        assert archive.verify_content(content).tables == done.tables


@pytest.mark.asyncio
async def test_failures_are_recorded_reported_and_retried_later(
    db, engine, sessions, bucket: Bucket, monkeypatch
) -> None:
    mailbox = await set_up_email(db)
    (await get_settings(db, for_update=True)).error_alert_recipients = ["ops@example.test"]
    await db.commit()
    bucket.fail = lambda request: request.method == "PUT"
    monkeypatch.setattr(settings, "backup_enabled", True)
    assert await service.due(db)
    run = await service.start(db, trigger="schedule")
    failed = await service.execute(engine, sessions, run.id)
    assert failed.status == "failed"
    assert failed.error == "The bucket refused the credentials (SignatureDoesNotMatch)"
    [alert] = await mailbox.deliver(db)
    assert "Backup failed" in alert.subject and "refused the credentials" in alert.text

    assert not await service.due(db)  # not again right away
    row = await db.get(BackupRun, run.id, populate_existing=True)
    row.started_at = datetime.now(UTC) - timedelta(hours=2)
    await db.commit()
    assert await service.due(db)
    row.status = "succeeded"
    await db.commit()
    assert not await service.due(db)
    row.started_at = datetime.now(UTC) - timedelta(hours=settings.backup_interval_hours + 1)
    await db.commit()
    assert await service.due(db)


@pytest.mark.asyncio
async def test_a_run_whose_process_died_does_not_block_the_next(db) -> None:
    stuck = await service.start(db, trigger="schedule")
    stuck.started_at = datetime.now(UTC) - timedelta(hours=7)
    await db.commit()
    assert await service.start(db, trigger="schedule") is not None
    await db.refresh(stuck)
    assert stuck.status == "failed" and stuck.error


@pytest.mark.asyncio
async def test_uploads_need_a_key_of_their_own(client, db, bucket: Bucket, monkeypatch) -> None:
    monkeypatch.setattr(settings, "backup_encryption_key", None)
    ops = await make_user(db, "ops", "admin.access", "admin.backups.manage")
    await sign_in(client, db, ops, sudo=True, app="admin")
    overview = (await client.get("/api/v1/admin/backups")).json()
    assert "BACKUP_ENCRYPTION_KEY" in overview["problem"]
    assert (await client.post("/api/v1/admin/backups")).status_code == 409
    assert bucket.objects == {}


@pytest.mark.asyncio
async def test_admins_can_start_a_backup(client, db, engine, sessions, monkeypatch) -> None:
    from app.api.v1.endpoints.admin import operations

    monkeypatch.setattr(operations, "engine", engine)
    monkeypatch.setattr(operations, "SessionLocal", sessions)
    ops = await make_user(db, "ops", "admin.access", "admin.backups.manage")
    await sign_in(client, db, ops, app="admin")
    assert (await client.post("/api/v1/admin/backups")).json()["code"] == "sudo_required"
    await sign_in(client, db, ops, sudo=True, app="admin")
    assert (await client.post("/api/v1/admin/backups")).status_code == 202
    overview = (await client.get("/api/v1/admin/backups")).json()
    [run] = overview["runs"]
    [path] = service.local_files()
    # Without BACKUP_ENCRYPTION_KEY too: then with a key made from JWT_SECRET.
    assert crypto.is_encrypted(path)
    with archive.opened(path, service.decryption_keys()) as content:
        assert archive.verify_content(content).tables
    assert (run["status"], run["trigger"], run["uploaded"]) == ("succeeded", "manual", False)
    assert run["rows"] > 0 and overview["last_success_at"] and overview["encrypted"]


@pytest.mark.asyncio
async def test_bucket_errors_are_explained() -> None:
    bucket = S3Bucket(
        endpoint="https://s3.test",
        bucket="b",
        region="auto",
        access_key="k",
        secret_key="s",
        transport=httpx.MockTransport(
            lambda _request: httpx.Response(404, content="<Error><Code>NoSuchBucket</Code></Error>")
        ),
    )
    with pytest.raises(S3Error, match="doesn't exist"):
        await bucket.list("")
