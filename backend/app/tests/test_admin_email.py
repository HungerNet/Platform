"""Setting email up in the admin app: connections, domains, senders, the outbox."""

from __future__ import annotations

import json

import httpx
import pytest
import pytest_asyncio
from sqlalchemy import select

from app.api.v1.endpoints.admin import router
from app.core.deps import require_csrf, require_sudo
from app.core.security import decrypt_secret
from app.db.models import AuditEvent, EmailTransport
from app.services.email import connections, process_due
from app.services.email.cloudflare import CloudflareClient
from app.services.email.transports import EmailDeliveryError
from app.tests.helpers import make_user, routes, set_up_email, sign_in

API = "/api/v1/admin/email"
ACCOUNT, ZONE = "a" * 32, "b" * 32
TOKEN = "cfat_very-secret-token"


class Cloudflare:
    """Just enough of Cloudflare's API. Only ``TOKEN`` is let in."""

    def __init__(self) -> None:
        self.domains = [{"tag": "tag1", "name": "mail.site.test", "enabled": True}]
        self.calls: list[tuple[str, str]] = []

    def __call__(self, request: httpx.Request) -> httpx.Response:
        path = request.url.path.removeprefix("/client/v4")
        self.calls.append((request.method, path))
        if request.headers["authorization"] != f"Bearer {TOKEN}":
            return self._reply(None, code=10101, status=401)
        subdomains = f"/zones/{ZONE}/email/sending/subdomains"
        sending = f"/accounts/{ACCOUNT}/email/sending"
        match request.method, path:
            case "GET", "/accounts":
                return self._reply([{"id": ACCOUNT, "name": "HungerNet"}])
            case "GET", "/zones":
                return self._reply([{"id": ZONE, "name": "site.test", "status": "active"}])
            case "GET", _ if path == subdomains:
                return self._reply(self.domains)
            case "POST", _ if path == subdomains:
                domain = {"tag": "tag2", "enabled": True, **json.loads(request.content)}
                self.domains.append(domain)
                return self._reply(domain)
            case "GET", _ if path == f"{subdomains}/tag1/dns":
                record = {"type": "TXT", "name": "site.test", "content": "v=spf1 -all"}
                return self._reply([record])
            case "GET", _ if path == f"/accounts/{ACCOUNT}/tokens/verify":
                return self._reply({"id": "t", "status": "active"})
            case "GET", _ if path == f"{sending}/limits":
                return self._reply({"quota": {"value": 1000, "unit": "day"}})
            case "GET", _ if path == f"{sending}/suppressions":
                return self._reply([{"id": "s1", "email": "x@example.test", "reason": "bounce"}])
            case "POST" | "DELETE", _ if "/dns" in path or "suppressions/s1" in path:
                return self._reply(None)
        return self._reply(None, code=7003, status=404)

    @staticmethod
    def _reply(result: object, *, code: int = 0, status: int = 200) -> httpx.Response:
        errors = [{"code": code, "message": "nope"}] if code else []
        return httpx.Response(
            status, json={"success": not code, "errors": errors, "result": result}
        )


@pytest.fixture
def cloudflare(monkeypatch: pytest.MonkeyPatch) -> Cloudflare:
    """Cloudflare's API, and SMTP servers that take ``TOKEN`` or "right" as the password."""
    fake = Cloudflare()

    def client(token: str, account_id: str | None = None) -> CloudflareClient:
        return CloudflareClient(token, account_id=account_id, transport=httpx.MockTransport(fake))

    async def check(transport, name: str = "SMTP") -> connections.Step:
        ok = transport.password in (TOKEN, "right")
        return connections.Step(name, ok, "Signed in" if ok else "SMTP sign-in failed (535)")

    monkeypatch.setattr(connections, "cloudflare_client", client)
    monkeypatch.setattr(connections, "check_smtp", check)
    return fake


@pytest_asyncio.fixture
async def admin(client, db) -> httpx.AsyncClient:
    await sign_in(client, db, await make_user(db, "root", "*"), sudo=True, app="admin")
    return client


async def _ok(response: httpx.Response, status: int = 200):
    assert response.status_code == status, response.text
    return response.json() if response.content else None


async def _connect(admin: httpx.AsyncClient, **values) -> dict:
    payload = {"name": "Main", "kind": "cloudflare", "api_token": TOKEN, **values}
    return await _ok(await admin.post(f"{API}/transports", json=payload), 201)


async def _add_sender(admin: httpx.AsyncClient, transport: dict, address: str, **values) -> dict:
    payload = {"transport_id": transport["id"], "address": address, "display_name": "HungerNet"}
    return await _ok(await admin.post(f"{API}/senders", json=payload | values), 201)


@pytest.mark.asyncio
async def test_from_nothing_to_a_delivered_test_message(admin, db, cloudflare) -> None:
    async def problem() -> str | None:
        return (await _ok(await admin.get(f"{API}/overview")))["problem"]

    assert await problem() == "Add a connection to start sending."
    transport = await _connect(admin)
    assert transport["has_secret"] and transport["cloudflare_account_id"] == ACCOUNT
    assert transport["last_verified_at"] and transport["last_error"] is None
    assert await problem() == "Add a sender: the address your emails come from."
    sender = await _add_sender(admin, transport, "NoReply@Site.test")
    assert sender["address"] == "noreply@site.test" and sender["is_default"]
    assert await problem() is None

    mailbox = await set_up_email_override()
    queued = await _ok(
        await admin.post(f"{API}/senders/{sender['id']}/test", json={"to": "me@example.test"}),
        202,
    )
    await process_due(db)
    [sent] = mailbox.sent
    assert (sent.from_address, sent.to_address) == ("noreply@site.test", "me@example.test")
    message = await _ok(await admin.get(f"{API}/messages/{queued['message_id']}"))
    assert message["status"] == "sent" and message["template"] == "test_message"
    overview = await _ok(await admin.get(f"{API}/overview"))
    assert overview["sent_last_day"] == 1 and overview["days"][-1]["sent"] == 1


async def set_up_email_override():
    from app.services.email import set_transport_override
    from app.tests.helpers import Mailbox

    mailbox = Mailbox()
    set_transport_override(lambda _row: mailbox)
    return mailbox


@pytest.mark.asyncio
async def test_credentials_must_work_and_are_never_shown(admin, db, cloudflare) -> None:
    bad = {"name": "Main", "kind": "cloudflare", "api_token": "cfat_wrong"}
    refused = await admin.post(f"{API}/transports", json=bad)
    assert refused.status_code == 422 and refused.json()["code"] == "connection_failed"
    assert await db.scalar(select(EmailTransport)) is None

    transport = await _connect(admin)
    row = await db.scalar(select(EmailTransport))
    assert row.encrypted_api_token != TOKEN and decrypt_secret(row.encrypted_api_token) == TOKEN
    for path in ("transports", "overview", "senders"):
        assert TOKEN not in (await admin.get(f"{API}/{path}")).text
    trail = " ".join(event.details or "" for event in await db.scalars(select(AuditEvent)))
    assert "Main (cloudflare)" in trail and TOKEN not in trail

    # Renaming keeps the token; a new one that doesn't work changes nothing.
    url = f"{API}/transports/{transport['id']}"
    rename = {"name": "Renamed", "kind": "cloudflare", "cloudflare_account_id": ACCOUNT}
    assert (await _ok(await admin.put(url, json=rename)))["has_secret"]
    assert (await admin.put(url, json=rename | {"api_token": "cfat_wrong"})).status_code == 422
    await db.refresh(row)
    assert row.name == "Renamed" and decrypt_secret(row.encrypted_api_token) == TOKEN


@pytest.mark.asyncio
async def test_a_stored_password_is_not_sent_to_a_different_server(admin, db, cloudflare) -> None:
    server = {
        "name": "Relay",
        "kind": "smtp",
        "smtp_host": "smtp.site.test",
        "smtp_port": 587,
        "smtp_security": "starttls",
        "smtp_username": "relay",
    }
    transport = await _connect(admin, **server, api_token=None, smtp_password="right")
    url = f"{API}/transports/{transport['id']}"
    moved = await admin.put(url, json=server | {"smtp_host": "smtp.attacker.test"})
    assert moved.status_code == 422  # nothing to sign in with there
    row = await db.scalar(select(EmailTransport))
    assert row.smtp_host == "smtp.site.test"
    assert (await _ok(await admin.put(url, json=server | {"smtp_port": 465})))["smtp_port"] == 465


@pytest.mark.asyncio
async def test_senders_keep_exactly_one_default(admin, db, cloudflare) -> None:
    transport = await _connect(admin)
    first = await _add_sender(admin, transport, "one@site.test", is_default=False)
    second = await _add_sender(
        admin, transport, "two@hungersmp.test", apps=["hungersmp"], categories=["security"]
    )
    assert first["is_default"] and not second["is_default"]

    url = f"{API}/senders/{second['id']}"
    changed = {
        "transport_id": transport["id"],
        "address": "two@hungersmp.test",
        "display_name": "Hunger SMP",
        "is_default": True,
    }
    assert (await _ok(await admin.put(url, json=changed)))["is_default"]
    listed = {row["address"]: row for row in await _ok(await admin.get(f"{API}/senders"))}
    assert listed["two@hungersmp.test"]["is_default"] and not listed["one@site.test"]["is_default"]

    assert (await admin.delete(url)).status_code == 409
    duplicate = changed | {"address": "ONE@site.test"}
    assert (await admin.post(f"{API}/senders", json=duplicate)).status_code == 409
    for wrong in ({"apps": ["nope"]}, {"categories": ["nope"]}, {"address": "not an address"}):
        assert (await admin.post(f"{API}/senders", json=changed | wrong)).status_code == 422
    assert (await admin.delete(f"{API}/transports/{transport['id']}")).status_code == 409
    assert (await admin.delete(f"{API}/senders/{first['id']}")).status_code == 204


@pytest.mark.asyncio
async def test_sending_domains_are_managed_at_cloudflare(admin, cloudflare) -> None:
    looked_at = await _ok(await admin.post(f"{API}/cloudflare/inspect", json={"api_token": TOKEN}))
    assert looked_at["ok"] and looked_at["accounts"] == [{"id": ACCOUNT, "name": "HungerNet"}]
    url = f"{API}/transports/{(await _connect(admin))['id']}"
    [domain] = await _ok(await admin.get(f"{url}/domains"))
    assert (domain["name"], domain["zone_name"]) == ("mail.site.test", "site.test")

    elsewhere = {"zone_id": ZONE, "name": "mail.other.test"}
    assert (await admin.post(f"{url}/domains", json=elsewhere)).status_code == 422
    lookalike = {"zone_id": ZONE, "name": "evilsite.test"}
    assert (await admin.post(f"{url}/domains", json=lookalike)).status_code == 422
    added = {"zone_id": ZONE, "name": "News.Site.test"}
    created = await _ok(await admin.post(f"{url}/domains", json=added), 201)
    assert created["name"] == "news.site.test" and created["tag"] == "tag2"

    dns = f"{url}/domains/{ZONE}/tag1/dns"
    assert (await _ok(await admin.get(dns)))[0]["type"] == "TXT"
    assert (await _ok(await admin.post(dns)))[0]["type"] == "TXT"
    assert ("POST", f"/zones/{ZONE}/email/sending/subdomains/tag1/dns") in cloudflare.calls
    assert (await _ok(await admin.get(f"{url}/limits")))["quota"]["value"] == 1000
    blocked = await _ok(await admin.get(f"{url}/suppressions"))
    assert blocked["items"][0]["email"] == "x@example.test"
    assert (await admin.delete(f"{url}/suppressions/s1")).status_code == 204
    missing = await admin.get(f"{url}/domains/{ZONE}/nope/dns")
    assert missing.status_code == 422 and missing.json()["code"] == "cloudflare_error"


@pytest.mark.asyncio
async def test_the_outbox_can_be_searched_retried_and_cancelled(admin, db) -> None:
    mailbox = await set_up_email(db)
    mailbox.fail_with = EmailDeliveryError("No such user", permanent=True)
    message = {"to": ["@root"], "subject": "About your project", "body": "Hello there."}
    [result] = await _ok(await admin.post(f"{API}/compose", json=message), 202)
    assert result == {"to": "@root", "queued": True, "problem": None}
    await mailbox.deliver(db)

    [failed] = (await _ok(await admin.get(f"{API}/messages", params={"status": "failed"})))["items"]
    assert failed["last_error"] == "No such user" and "Hello there" not in json.dumps(failed)
    found = await _ok(await admin.get(f"{API}/messages", params={"q": "ABOUT your"}))
    assert found["total"] == 1
    assert (await _ok(await admin.get(f"{API}/messages", params={"q": "100%"})))["total"] == 0

    url = f"{API}/messages/{failed['id']}"
    assert (await admin.post(f"{url}/cancel")).status_code == 409
    assert (await _ok(await admin.post(f"{url}/retry")))["status"] == "queued"
    assert (await _ok(await admin.post(f"{url}/cancel")))["status"] == "cancelled"
    assert (await admin.post(f"{url}/retry")).status_code == 409


@pytest.mark.asyncio
async def test_writing_to_people(admin, db) -> None:
    mailbox = await set_up_email(db)
    await make_user(db, "sam", display_name="Sam")
    await make_user(db, "kim", email_verified_at=None)
    payload = {
        "to": ["sam", "SAM@example.test", "kim", "nobody", "stranger@example.test", "not@valid"],
        "subject": "News",
        "body": "**Bold** and <b>not</b>.\n\nBye.",
        "app_id": "hungersmp",
    }
    preview = await _ok(await admin.post(f"{API}/compose/preview", json=payload))
    assert "<strong>Bold</strong>" in preview["html"] and "<b>" not in preview["html"]
    results = await _ok(await admin.post(f"{API}/compose", json=payload), 202)
    assert [(row["to"], row["queued"]) for row in results] == [
        ("sam", True),
        ("kim", False),
        ("nobody", False),
        ("stranger@example.test", True),
        ("not@valid", False),
    ]
    to_sam, to_stranger = sorted(await mailbox.deliver(db), key=lambda sent: sent.to_address)
    assert "Hi Sam," in to_sam.text and "Sent by Root." in to_sam.text
    assert "Hi there," in to_stranger.text and to_stranger.to_name is None


@pytest.mark.asyncio
async def test_suppressions_and_settings(admin, db) -> None:
    url = f"{API}/suppressions"
    row = await _ok(await admin.post(url, json={"address": "No@Example.test"}), 201)
    assert (await admin.post(url, json={"address": "no@example.test"})).status_code == 409
    assert [r["address"] for r in await _ok(await admin.get(url))] == ["no@example.test"]
    assert (await admin.delete(f"{url}/{row['id']}")).status_code == 204

    values = {
        "enabled": True,
        "sign_in_alerts": False,
        "error_alert_recipients": ["Ops@example.test", "ops@example.test", " "],
        "retention_days": 7,
        "recipient_hourly_limit": 5,
    }
    saved = await _ok(await admin.put(f"{API}/settings", json=values))
    assert saved["error_alert_recipients"] == ["ops@example.test"]
    assert (await _ok(await admin.get(f"{API}/overview")))["settings"] == saved


@pytest.mark.asyncio
async def test_templates_can_be_previewed(admin) -> None:
    listed = await _ok(await admin.get(f"{API}/templates"))
    preview = f"{API}/templates/{listed[0]['key']}/preview"
    assert (
        "Hunger SMP" in (await _ok(await admin.get(preview, params={"app": "hungersmp"})))["html"]
    )
    assert (await admin.get(f"{API}/templates/nope/preview")).status_code == 404


@pytest.mark.asyncio
async def test_each_permission_opens_only_its_part(client, db, cloudflare) -> None:
    await set_up_email(db)
    reader = await make_user(db, "reader", "admin.access", "admin.email.read")
    await sign_in(client, db, reader, sudo=True, app="admin")
    assert (await client.get(f"{API}/messages")).status_code == 200
    compose = {"to": ["reader"], "subject": "x", "body": "y"}
    transport = {"name": "Mine", "kind": "cloudflare", "api_token": TOKEN}
    assert (await client.post(f"{API}/compose", json=compose)).status_code == 403
    assert (await client.post(f"{API}/transports", json=transport)).status_code == 403

    writer = await make_user(db, "writer", "admin.access", "admin.email.send")
    await sign_in(client, db, writer, sudo=True, app="admin")
    assert (await client.post(f"{API}/compose", json=compose)).status_code == 202
    assert (await client.get(f"{API}/messages")).status_code == 403

    manager = await make_user(db, "manager", "admin.access", "admin.email.manage")
    await sign_in(client, db, manager, app="admin")
    refused = await client.post(f"{API}/transports", json=transport)
    assert refused.status_code == 403 and refused.json()["code"] == "sudo_required"


def test_every_admin_change_is_protected() -> None:
    """Changes need a CSRF token; ones that touch credentials, mail or accounts need Sudo Mode."""
    # Reversible housekeeping, and previews that change nothing.
    without_sudo = {
        "/admin/email/compose/preview",
        "/admin/email/messages/{message_id}/cancel",
        "/admin/email/messages/{message_id}/retry",
        "/admin/email/suppressions",
        "/admin/email/suppressions/{suppression_id}",
        "/admin/email/transports/{transport_id}/suppressions/{suppression_id}",
        "/admin/errors/{error_id}/status",
        "/admin/sso/providers/test",
    }

    def calls(dependant) -> set:
        found = {dependant.call}
        for child in dependant.dependencies:
            found |= calls(child)
        return found

    open_routes = set()
    for route in routes(router):
        if not route.methods - {"GET", "HEAD"}:
            continue
        guards = calls(route.dependant)
        assert require_csrf in guards, route.path
        if require_sudo not in guards:
            open_routes.add("/admin/" + route.path.removeprefix("/admin").lstrip("/"))
    assert open_routes == without_sudo
