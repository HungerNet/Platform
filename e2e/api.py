"""The API for the browser tests: an empty database, one superuser, mail written to files.

Started by playwright.config.ts with ``uv run --project ../backend python api.py``. Uses a new
SQLite file, or the empty Postgres database in ``E2E_DATABASE_URL`` (as in CI). Everything it
writes goes in the folder given as its argument, which it empties first.

A mail server on port 2525 answers the check the admin app makes when an SMTP connection is added.
(Mail itself goes to files; sending over SMTP is tested in backend/app/tests/test_email_transports.py.)
"""

from __future__ import annotations

import asyncio
import os
import shutil
import subprocess
import sys
from pathlib import Path

PORT = 8100
SMTP_PORT = 2525
BACKEND = Path(__file__).resolve().parent.parent / "backend"
state = Path(sys.argv[1]).resolve()
if state.exists():
    if not (state / ".e2e-state").exists():
        sys.exit(f"{state} wasn't made by this script; not emptying it")
    shutil.rmtree(state)
state.mkdir(parents=True)
(state / ".e2e-state").touch()

database_url = os.environ.get("E2E_DATABASE_URL")
os.environ.update(
    {
        "DATABASE_URL": database_url or f"sqlite+aiosqlite:///{(state / 'e2e.db').as_posix()}",
        "JWT_SECRET": "e2e-only-secret-not-for-production-1234567890",
        "ALLOW_LOCAL_ORIGINS": "true",
        "RATE_LIMIT_ENABLED": "false",
        # The database CI makes knows a real server; leave it alone.
        "MINECRAFT_MONITOR_ENABLED": "false",
        "LOG_LEVEL": "WARNING",
        "ACCOUNT_URL": "http://localhost:4174",
        "AVATAR_STORAGE_DIR": str(state / "media"),
        "AVATAR_PUBLIC_BASE_URL": f"http://localhost:{PORT}",
        "EMAIL_DEV_DROP_DIR": str(state / "mail"),
        "SUPERUSER_USERNAME": "boss",
        "SUPERUSER_DISPLAYNAME": "Boss",
        "SUPERUSER_PASSWORD": os.environ["E2E_SUPERUSER_PASSWORD"],
        "BACKUP_DIR": str(state / "backups"),
        "BACKUP_ENCRYPTION_KEY": "e2e-only-backup-key-not-for-production-123",
    }
)
os.chdir(state)  # so a developer's backend/.env isn't read
sys.path.insert(0, str(BACKEND))

import uvicorn  # noqa: E402
from aiosmtpd.controller import Controller  # noqa: E402
from aiosmtpd.handlers import Sink  # noqa: E402
from sqlalchemy import event  # noqa: E402

from app.db import models  # noqa: E402, F401
from app.db.base import Base  # noqa: E402
from app.db.session import engine  # noqa: E402
from app.main import app  # noqa: E402


@event.listens_for(engine.sync_engine, "connect")
def _sqlite_settings(connection, _record) -> None:
    if not database_url:
        connection.execute("PRAGMA foreign_keys=ON")
        connection.execute("PRAGMA journal_mode=WAL")
        connection.execute("PRAGMA busy_timeout=10000")


async def _create_tables() -> None:
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    await engine.dispose()


if database_url:
    subprocess.run([sys.executable, "-m", "alembic", "upgrade", "head"], cwd=BACKEND, check=True)
else:
    asyncio.run(_create_tables())
Controller(Sink(), hostname="127.0.0.1", port=SMTP_PORT).start()
uvicorn.run(app, host="127.0.0.1", port=PORT, proxy_headers=False, log_level="warning")
