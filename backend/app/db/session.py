from collections.abc import AsyncGenerator
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import settings

engine = create_async_engine(settings.database_url, pool_pre_ping=True, echo=False)
SessionLocal = async_sessionmaker(bind=engine, expire_on_commit=False, autoflush=False)


async def get_db_session() -> AsyncGenerator:
    async with SessionLocal() as session:
        yield session


async def lock_row(db: AsyncSession, model: Any, row_id: str) -> None:
    """Hold ``row_id`` until the transaction ends, so that of two requests that count something
    and then add to it, the second counts what the first added. (SQLite has one writer anyway.)
    """
    await db.execute(select(model.id).where(model.id == row_id).with_for_update())
