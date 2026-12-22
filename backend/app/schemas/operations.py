"""Admin: grouped errors and backup runs."""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict


class ErrorSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    source: str
    kind: str
    message: str
    location: str | None
    status: str
    count: int
    first_seen_at: datetime
    last_seen_at: datetime


class ErrorDetail(ErrorSummary):
    resolved_at: datetime | None
    alerted_at: datetime | None
    last_context: dict[str, object]
    last_stack: str | None


class ErrorPage(BaseModel):
    items: list[ErrorSummary]
    total: int
    open: int
    sources: list[str]
    limit: int
    offset: int


class ErrorStatusRequest(BaseModel):
    status: Literal["open", "resolved", "ignored"]


class BackupRunResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    trigger: str
    status: str
    started_at: datetime
    finished_at: datetime | None
    filename: str | None
    size_bytes: int | None
    encrypted: bool
    uploaded: bool
    rows: int
    error: str | None


class BackupOverview(BaseModel):
    enabled: bool
    interval_hours: int
    keep_local: int
    retention_days: int
    encrypted: bool
    bucket: str | None
    problem: str | None
    last_success_at: datetime | None
    runs: list[BackupRunResponse]
