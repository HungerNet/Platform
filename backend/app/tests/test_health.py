from __future__ import annotations

import pytest


@pytest.mark.asyncio
async def test_live_health(client) -> None:
    response = await client.get("/api/v1/health/live")

    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


@pytest.mark.asyncio
async def test_unknown_oauth_provider_returns_not_found(client) -> None:
    response = await client.get("/api/v1/auth/oauth/unknown/start")
    assert response.status_code == 404
