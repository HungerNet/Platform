"""Errors from the API and the sites are grouped, stripped of personal details, and reported."""

from __future__ import annotations

import pytest
from sqlalchemy import select

from app import main
from app.db.models import ErrorEvent
from app.services import error_tracking, throttle
from app.services.email import get_settings
from app.services.error_tracking import record, scrub
from app.tests.helpers import make_user, set_up_email, sign_in

REPORT = "/api/v1/telemetry/errors"
STACK = """TypeError: Cannot read properties of undefined (reading 'map')
    at ProjectList (https://hungernet.dev/assets/index-abc.js:10:2041)
    at https://hungernet.dev/assets/index-abc.js:3:100"""


def _report(**values) -> dict:
    return {
        "app": "hungernet",
        "kind": "TypeError",
        "message": "Cannot read properties of undefined (reading 'map')",
        "stack": STACK,
        "path": "/projects/lumen?token=abc",
        **values,
    }


@pytest.mark.parametrize(
    ("text", "leaked"),
    [
        ("User alex.smith+x@mail.example.com not found", "alex.smith"),
        ("Request from 203.0.113.9 failed", "203.0.113.9"),
        ("Row 123e4567-e89b-12d3-a456-426614174000 is gone", "123e4567"),
        ("password='hunter2' rejected", "hunter2"),
        ('{"token": "abc.def.ghi"}', "abc.def"),
        ("Authorization: Bearer eyJhbGciOi.x.y", "eyJhbGciOi"),
        ("GET https://api.hungernet.dev/x?code=123456&state=9 failed", "123456"),
        ("key cfat_1234567890abcdef1234567890abcdef12345678", "1234567890abcdef"),
    ],
)
def test_personal_details_are_scrubbed(text: str, leaked: str) -> None:
    assert leaked not in scrub(text)


@pytest.mark.asyncio
async def test_browser_reports_are_grouped(client, db) -> None:
    client.headers["User-Agent"] = "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Firefox/140.0"
    for item in ("one", "two"):
        response = await client.post(REPORT, json=_report(message=f"Can't load '{item}' #{item!r}"))
        assert response.status_code == 202 and response.json() == {"accepted": True}
    await client.post(REPORT, json=_report(app="account"))
    rows = list(await db.scalars(select(ErrorEvent).order_by(ErrorEvent.count.desc())))
    assert [(row.source, row.count) for row in rows] == [("web:hungernet", 2), ("web:account", 1)]
    assert rows[0].location == "ProjectList (/assets/index-abc.js:10:2041)"
    assert rows[0].last_context == {"where": "/projects/lumen", "browser": "Firefox on Linux"}


@pytest.mark.asyncio
async def test_reports_from_elsewhere_and_floods_are_dropped(client, db, monkeypatch) -> None:
    assert (await client.post(REPORT, json=_report(app="nope"))).json() == {"accepted": False}
    stranger = await client.post(REPORT, json=_report(), headers={"Origin": "https://evil.test"})
    assert stranger.status_code == 403
    assert (await client.post(REPORT, json=_report(message="x" * 1001))).status_code == 422
    monkeypatch.setattr(error_tracking, "NEW_CLIENT_ERRORS_PER_HOUR", 2)
    accepted = [
        (await client.post(REPORT, json=_report(kind=f"Error{letter}"))).json()["accepted"]
        for letter in "ABCA"
    ]
    assert accepted == [True, True, False, True]  # known errors are still counted


@pytest.mark.asyncio
async def test_unhandled_exceptions_are_recorded_without_their_details(
    client, db, monkeypatch
) -> None:
    async def broken() -> None:
        raise RuntimeError("Lost 203.0.113.9 while loading alex@example.test")

    routes = list(main.app.router.routes)
    main.app.add_api_route("/broken/{item}", broken)
    main.app.router.routes.insert(0, main.app.router.routes.pop())
    try:
        response = await client.get("/broken/42?secret=1")
    finally:
        main.app.router.routes[:] = routes
    assert response.status_code == 500
    body = response.json()
    assert body["code"] == "internal_error" and "Lost" not in response.text
    row = await db.scalar(select(ErrorEvent))
    assert (row.source, row.kind) == ("api", "RuntimeError")
    assert row.message == "Lost <ip> while loading <email>"
    assert "in broken" in row.location
    assert row.last_context["where"] == "GET /broken/{item}"
    assert row.last_context["request_id"] == body["requestId"]


@pytest.mark.asyncio
async def test_new_and_returning_errors_alert_the_list(db) -> None:
    mailbox = await set_up_email(db)
    (await get_settings(db, for_update=True)).error_alert_recipients = ["ops@example.test"]
    await db.commit()

    async def happens(kind: str = "ValueError") -> ErrorEvent:
        return await record(db, source="api", kind=kind, message="Broken", location="x.py:1 in y")

    row = await happens()
    [alert] = await mailbox.deliver(db)
    assert alert.to_address == "ops@example.test" and "New error: ValueError" in alert.subject
    assert f"/errors/{row.id}" in alert.text
    await happens()
    assert await mailbox.deliver(db) == []

    row.status, row.alerted_at = "resolved", None
    await db.commit()
    row = await happens()
    assert row.status == "open" and row.count == 3
    [again] = await mailbox.deliver(db)
    assert "Error came back" in again.subject

    row.status = "ignored"
    await db.commit()
    assert (await happens()).status == "ignored"
    # A bad deploy breaks many things at once: ten emails an hour say enough.
    for number in range(20):
        await happens(f"Error{chr(65 + number)}")
    assert len(await mailbox.deliver(db)) == error_tracking.ALERTS_PER_HOUR - 2
    throttle.reset()


@pytest.mark.asyncio
async def test_admins_work_through_errors(client, db) -> None:
    await record(db, source="api", kind="ValueError", message="Broken", stack="File x")
    await record(db, source="web:account", kind="TypeError", message="Oops")
    await sign_in(client, db, await make_user(db, "member"), app="admin")
    assert (await client.get("/api/v1/admin/errors")).status_code == 403
    await sign_in(
        client, db, await make_user(db, "ops", "admin.access", "admin.errors.manage"), app="admin"
    )
    page = (await client.get("/api/v1/admin/errors", params={"q": "oops"})).json()
    assert (page["total"], page["open"]) == (1, 2)
    assert page["sources"] == ["api", "web:account"]
    url = f"/api/v1/admin/errors/{page['items'][0]['id']}"
    resolved = await client.put(f"{url}/status", json={"status": "resolved"})
    assert resolved.status_code == 200 and resolved.json()["resolved_at"]
    left = (await client.get("/api/v1/admin/errors")).json()
    assert [item["kind"] for item in left["items"]] == ["ValueError"]
    detail = (await client.get(f"/api/v1/admin/errors/{left['items'][0]['id']}")).json()
    assert detail["last_stack"] == "File x"
