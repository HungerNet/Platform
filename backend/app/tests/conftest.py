from __future__ import annotations

import os
import sys
from collections.abc import AsyncIterator, Iterator

# Before anything imports the settings, so ``uv run pytest`` works without a .env.
os.environ.setdefault("JWT_SECRET", "test-only-secret-not-for-production-1234567890")
os.environ.setdefault("ALLOW_LOCAL_ORIGINS", "true")

import httpx
import pytest
import pytest_asyncio
from sqlalchemy import event, text
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.pool import NullPool, StaticPool

from app.core import security
from app.core.config import settings
from app.db import models  # noqa: F401
from app.db.base import Base
from app.services import throttle
from app.services.email import set_transport_override

# Hashing passwords at full strength would be most of the suite's running time. This has to
# happen before the endpoints are imported.
assert "app.api.v1.endpoints" not in sys.modules
PRODUCTION_PASSWORD_ITERATIONS = security.PASSWORD_ITERATIONS
security.PASSWORD_ITERATIONS = 1_000


@pytest.fixture
def production_password_iterations() -> int:
    return PRODUCTION_PASSWORD_ITERATIONS


@pytest.fixture(autouse=True)
def _clean_process_state() -> Iterator[None]:
    """Lockouts, quotas and transport overrides live in the process, not the database."""
    throttle.reset()
    yield
    throttle.reset()
    set_transport_override(None)


def _sqlite() -> AsyncEngine:
    """In memory, with foreign keys enforced (matches Postgres cascades).

    One shared connection, so several sessions see the same database.
    """
    engine = create_async_engine("sqlite+aiosqlite://", poolclass=StaticPool)

    @event.listens_for(engine.sync_engine, "connect")
    def _enable_foreign_keys(connection, _record) -> None:
        connection.execute("PRAGMA foreign_keys=ON")

    return engine


async def _postgres(url: str) -> AsyncEngine:
    """What production runs on. Each test worker has a schema of its own, emptied every time."""
    schema = f"test_{os.environ.get('PYTEST_XDIST_WORKER', 'main')}"
    engine = create_async_engine(
        url, poolclass=NullPool, connect_args={"server_settings": {"search_path": schema}}
    )
    async with engine.begin() as connection:
        await connection.execute(text(f"DROP SCHEMA IF EXISTS {schema} CASCADE"))
        await connection.execute(text(f"CREATE SCHEMA {schema}"))
    return engine


@pytest_asyncio.fixture
async def engine() -> AsyncIterator[AsyncEngine]:
    """An empty database: SQLite, or the Postgres server in ``TEST_DATABASE_URL`` (as in CI)."""
    url = os.environ.get("TEST_DATABASE_URL")
    engine = await _postgres(url) if url else _sqlite()
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    yield engine
    await engine.dispose()


@pytest.fixture
def sessions(engine: AsyncEngine) -> async_sessionmaker[AsyncSession]:
    return async_sessionmaker(engine, autoflush=False, expire_on_commit=False)


@pytest_asyncio.fixture
async def db(sessions: async_sessionmaker[AsyncSession]) -> AsyncIterator[AsyncSession]:
    async with sessions() as session:
        yield session


@pytest_asyncio.fixture
async def client(
    sessions: async_sessionmaker[AsyncSession], monkeypatch: pytest.MonkeyPatch
) -> AsyncIterator[httpx.AsyncClient]:
    """The whole app over HTTP (middleware, cookies, error handlers) on the test database.

    A browser on the account site; without Redis, so the per-address rate limit is off.
    """
    from app import main
    from app.core.deps import get_db

    async def test_db() -> AsyncIterator[AsyncSession]:
        async with sessions() as session:
            yield session

    monkeypatch.setattr(settings, "rate_limit_enabled", False)
    monkeypatch.setattr(main, "SessionLocal", sessions)
    monkeypatch.setitem(main.app.dependency_overrides, get_db, test_db)
    transport = httpx.ASGITransport(
        app=main.app, raise_app_exceptions=False, client=("203.0.113.9", 1234)
    )
    async with httpx.AsyncClient(
        transport=transport,
        base_url="https://api.hungernet.dev",
        headers={"Origin": "https://account.hungernet.dev"},
    ) as browser:
        yield browser
