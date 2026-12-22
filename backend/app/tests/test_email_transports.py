"""How mail leaves: SMTP, Cloudflare's SMTP and API, and what each message looks like."""

from __future__ import annotations

import json
import socket
import ssl
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from email import message_from_bytes, policy
from pathlib import Path

import httpx
import pytest
from aiosmtpd.controller import Controller
from aiosmtpd.smtp import AuthResult
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.x509.oid import NameOID

from app.services.email.cloudflare import CloudflareAPIError, CloudflareClient
from app.services.email.connections import inspect_cloudflare, sending_domains
from app.services.email.templates import TEMPLATES, render_template
from app.services.email.transports import (
    CloudflareApiTransport,
    CloudflareSmtpTransport,
    EmailDeliveryError,
    FallbackTransport,
    FileDropTransport,
    OutgoingEmail,
    SmtpTransport,
    build_mime,
)

# The local test server takes passwords without TLS.
pytestmark = pytest.mark.filterwarnings("ignore:Requiring AUTH while not requiring TLS")
ACCOUNT = "a" * 32
TOKEN = "cfat_very-secret-token"


def _email(**values) -> OutgoingEmail:
    defaults = {
        "from_address": "noreply@hungernet.dev",
        "from_name": "HungerNet",
        "to_address": "alex@example.test",
        "to_name": "Alex Ünïcode",
        "subject": "Grüße ✓",
        "html": "<p>Hello — ✓</p>",
        "text": "Hello — ✓",
        "reference": "ref-1",
    }
    return OutgoingEmail(**(defaults | values))


# SMTP ----------------------------------------------------------------------------------------


class Inbox:
    def __init__(self) -> None:
        self.messages: list = []

    async def handle_RCPT(self, _server, _session, envelope, address, _options):
        if address.startswith("missing"):
            return "550 5.1.1 No such user"
        if address.startswith("busy"):
            return "451 4.3.0 Try again later"
        envelope.rcpt_tos.append(address)
        return "250 OK"

    async def handle_DATA(self, _server, _session, envelope):
        self.messages.append(envelope)
        return "250 2.0.0 Ok: queued as ABC123"


def _authenticate(_server, _session, _envelope, _mechanism, data) -> AuthResult:
    accepted = (data.login, data.password) == (b"api_token", b"secret")
    return AuthResult(success=accepted, handled=False)


def _free_port() -> int:
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        return probe.getsockname()[1]


@pytest.fixture
def smtp() -> Iterator[tuple[Inbox, int]]:
    inbox = Inbox()
    controller = Controller(
        inbox,
        hostname="127.0.0.1",
        port=_free_port(),
        authenticator=_authenticate,
        auth_required=True,
        auth_require_tls=False,
    )
    controller.start()
    yield inbox, controller.port
    controller.stop()


def _transport(port: int, **values) -> SmtpTransport:
    defaults = {
        "host": "127.0.0.1",
        "security": "none",
        "username": "api_token",
        "password": "secret",
    }
    return SmtpTransport(port=port, **(defaults | values))


@pytest.mark.asyncio
async def test_smtp_delivers_text_and_html(smtp) -> None:
    inbox, port = smtp
    assert "Signed in" in await _transport(port).check()
    result = await _transport(port).send(_email(headers={"List-Unsubscribe": "<https://x.test>"}))
    assert (result.provider, result.provider_message_id) == ("smtp", "ABC123")

    [envelope] = inbox.messages
    assert (envelope.mail_from, envelope.rcpt_tos) == (
        "noreply@hungernet.dev",
        ["alex@example.test"],
    )
    message = message_from_bytes(envelope.content, policy=policy.default)
    assert message["Subject"] == "Grüße ✓"
    assert message["To"].addresses[0].display_name == "Alex Ünïcode"
    assert message["X-HungerNet-Message"] == "ref-1" and message["List-Unsubscribe"]
    assert message["Date"] and message["Message-ID"].endswith("@hungernet.dev>")
    assert message.get_body(("plain",)).get_content().strip() == "Hello — ✓"
    assert "<p>Hello — ✓</p>" in message.get_body(("html",)).get_content()


@pytest.mark.asyncio
async def test_smtp_refusals_say_whether_trying_again_helps(smtp) -> None:
    _, port = smtp

    async def refusal(transport: SmtpTransport, **values) -> EmailDeliveryError:
        with pytest.raises(EmailDeliveryError) as error:
            await transport.send(_email(**values))
        return error.value

    missing = await refusal(_transport(port), to_address="missing@example.test")
    assert missing.permanent and "550" in str(missing)
    assert not (await refusal(_transport(port), to_address="busy@example.test")).permanent
    # Someone will fix the password, so the message waits.
    denied = await refusal(_transport(port, password="wrong"))
    assert not denied.permanent and denied.reachable and "wrong" not in str(denied)
    gone = await refusal(_transport(_free_port()))
    assert not gone.permanent and not gone.reachable


@pytest.mark.asyncio
async def test_a_mail_server_has_to_prove_who_it_is(tmp_path: Path) -> None:
    key = ec.generate_private_key(ec.SECP256R1())
    name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "127.0.0.1")])
    now = datetime.now(UTC)
    certificate = (
        x509.CertificateBuilder()
        .subject_name(name)
        .issuer_name(name)
        .public_key(key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(now - timedelta(days=1))
        .not_valid_after(now + timedelta(days=1))
        .sign(key, hashes.SHA256())
    )
    pem = tmp_path / "server.pem"
    pem.write_bytes(
        certificate.public_bytes(serialization.Encoding.PEM)
        + key.private_bytes(
            serialization.Encoding.PEM,
            serialization.PrivateFormat.PKCS8,
            serialization.NoEncryption(),
        )
    )
    context = ssl.create_default_context(ssl.Purpose.CLIENT_AUTH)
    context.load_cert_chain(pem)
    inbox = Inbox()
    controller = Controller(inbox, hostname="127.0.0.1", port=_free_port(), tls_context=context)
    controller.start()
    try:
        plain = {"username": None, "password": None, "security": "starttls"}
        with pytest.raises(EmailDeliveryError) as error:
            await _transport(controller.port, **plain).send(_email())
        assert not error.value.permanent and inbox.messages == []
        await _transport(controller.port, validate_certs=False, **plain).send(_email())
        assert len(inbox.messages) == 1
    finally:
        controller.stop()


def test_cloudflare_smtp_uses_the_token_and_leaves_its_headers_out() -> None:
    transport = CloudflareSmtpTransport(TOKEN)
    assert (transport.host, transport.port, transport.security) == (
        "smtp.mx.cloudflare.net",
        465,
        "tls",
    )
    assert (transport.username, transport.password) == ("api_token", TOKEN)
    assert transport.validate_certs
    message = build_mime(_email(), message_headers=transport.message_headers)
    assert message["Date"] is None and message["Message-ID"] is None


def test_names_and_domains_are_made_safe_for_headers() -> None:
    message = build_mime(
        _email(to_name="Alex\r\nBcc: everyone@example.test", to_address="alex@münchen.example")
    )
    assert message["Bcc"] is None
    assert message["To"].addresses[0].addr_spec == "alex@xn--mnchen-3ya.example"


@pytest.mark.asyncio
async def test_development_mail_is_written_to_a_folder(tmp_path: Path) -> None:
    await FileDropTransport(tmp_path / "mail").send(_email())
    [saved] = (tmp_path / "mail").glob("*.json")
    assert json.loads(saved.read_text(encoding="utf-8"))["subject"] == "Grüße ✓"


# Cloudflare's API ----------------------------------------------------------------------------


class Cloudflare:
    """Answers like api.cloudflare.com; ``replies`` maps "METHOD /path" to (status, body)."""

    def __init__(self, replies: dict[str, object] | None = None) -> None:
        self.replies = replies or {}
        self.requests: list[httpx.Request] = []

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        path = request.url.path.removeprefix("/client/v4")
        reply = self.replies.get(f"{request.method} {path}")
        if reply is None:
            return _failure(7003, status=404)
        if isinstance(reply, Exception):
            raise reply
        if callable(reply):
            reply = reply(request)
        if isinstance(reply, httpx.Response):
            return reply
        return httpx.Response(200, json={"success": True, "errors": [], "result": reply})

    def client(self, token: str = TOKEN, account_id: str | None = ACCOUNT) -> CloudflareClient:
        return CloudflareClient(token, account_id=account_id, transport=httpx.MockTransport(self))


def _failure(code: int, *, status: int = 400, message: str = "nope") -> httpx.Response:
    return httpx.Response(
        status, json={"success": False, "errors": [{"code": code, "message": message}]}
    )


SEND = f"POST /accounts/{ACCOUNT}/email/sending/send"


@pytest.mark.asyncio
async def test_cloudflare_api_delivery() -> None:
    cloudflare = Cloudflare({SEND: {"message_id": "cf-1", "delivered": ["alex@example.test"]}})
    transport = CloudflareApiTransport(cloudflare.client())
    result = await transport.send(_email(reply_to="help@hungernet.dev"))
    assert (result.provider, result.provider_message_id) == ("cloudflare_api", "cf-1")
    [request] = cloudflare.requests
    assert request.headers["authorization"] == f"Bearer {TOKEN}"
    body = json.loads(request.content)
    assert body["from"] == {"address": "noreply@hungernet.dev", "name": "HungerNet"}
    assert body["to"] == {"address": "alex@example.test", "name": "Alex Ünïcode"}
    assert body["headers"] == {"X-HungerNet-Message": "ref-1"}
    assert body["reply_to"] == "help@hungernet.dev" and body["text"] and body["html"]


@pytest.mark.asyncio
async def test_cloudflare_errors_are_explained_and_sorted() -> None:
    async def failure(reply: object) -> EmailDeliveryError:
        with pytest.raises(EmailDeliveryError) as error:
            await CloudflareApiTransport(Cloudflare({SEND: reply}).client()).send(_email())
        assert TOKEN not in str(error.value)
        return error.value

    suppressed = await failure(_failure(10205))
    assert suppressed.permanent and "suppression" in str(suppressed)
    limited = await failure(_failure(10004, status=429))
    assert not limited.permanent and limited.reachable
    not_onboarded = await failure(_failure(10204, status=403))
    assert not not_onboarded.permanent and "isn't onboarded" in str(not_onboarded)
    down = await failure(httpx.ConnectError("no route"))
    assert not down.permanent and not down.reachable
    bounced = await failure({"permanent_bounces": ["alex@example.test"]})
    assert bounced.permanent


@pytest.mark.asyncio
async def test_the_other_way_is_only_tried_when_the_first_is_unreachable(smtp) -> None:
    inbox, port = smtp
    down = CloudflareApiTransport(Cloudflare({SEND: httpx.ConnectTimeout("slow")}).client())
    result = await FallbackTransport(down, _transport(port)).send(_email())
    assert result.provider == "smtp" and len(inbox.messages) == 1

    refused = CloudflareApiTransport(Cloudflare({SEND: _failure(10203, status=403)}).client())
    with pytest.raises(EmailDeliveryError):
        await FallbackTransport(refused, _transport(port)).send(_email())
    assert len(inbox.messages) == 1


@pytest.mark.asyncio
async def test_tokens_are_checked_where_they_belong() -> None:
    active = {"id": "t1", "status": "active", "expires_on": None}
    account_path = f"GET /accounts/{ACCOUNT}/tokens/verify"
    account = await Cloudflare({account_path: active}).client().verify_token()
    assert account.owner == "account"
    user = await Cloudflare({"GET /user/tokens/verify": active}).client("cfut_x").verify_token()
    assert user.owner == "user"
    # Tokens from before Cloudflare prefixed them: try both.
    assert (await Cloudflare({account_path: active}).client("old").verify_token()).owner == (
        "account"
    )
    with pytest.raises(CloudflareAPIError, match="need the account ID"):
        await Cloudflare().client(account_id=None).verify_token()
    disabled = Cloudflare({account_path: {**active, "status": "disabled"}})
    with pytest.raises(CloudflareAPIError, match="disabled"):
        await disabled.client().verify_token()


@pytest.mark.asyncio
async def test_zones_are_read_page_by_page_with_their_sending_domains() -> None:
    zones = [{"id": f"{n:032x}", "name": f"site{n}.test", "status": "active"} for n in range(60)]

    def page(request: httpx.Request) -> httpx.Response:
        number = int(request.url.params["page"])
        assert request.url.params["account.id"] == ACCOUNT
        return httpx.Response(
            200,
            json={
                "success": True,
                "result": zones[(number - 1) * 50 : number * 50],
                "result_info": {"page": number, "total_pages": 2},
            },
        )

    subdomain = {"tag": "tag1", "name": "mail.site0.test", "enabled": True}
    replies: dict[str, object] = {
        f"GET /zones/{zone['id']}/email/sending/subdomains": [] for zone in zones
    }
    replies["GET /zones"] = page
    replies[f"GET /zones/{zones[0]['id']}/email/sending/subdomains"] = [subdomain]
    replies[f"GET /zones/{zones[1]['id']}/email/sending/subdomains"] = _failure(10000, status=403)
    rows = await sending_domains(Cloudflare(replies).client())
    assert len(rows) == 59  # one zone the token may not manage
    assert rows[0]["name"] == "mail.site0.test" and rows[0]["enabled"]
    assert rows[1] == {
        "zone_id": zones[2]["id"],
        "zone_name": "site2.test",
        "tag": None,
        "name": "site2.test",
        "enabled": False,
    }


@pytest.mark.asyncio
async def test_ids_can_not_change_which_address_is_called() -> None:
    cloudflare = Cloudflare()
    for call in (
        cloudflare.client(account_id="../../user").limits(),
        cloudflare.client().delete_sending_domain("z1", "../x"),
        cloudflare.client().delete_suppression("a/b"),
    ):
        with pytest.raises(CloudflareAPIError):
            await call
    assert cloudflare.requests == []


@pytest.mark.asyncio
async def test_inspecting_a_token_finds_its_account(monkeypatch: pytest.MonkeyPatch) -> None:
    from app.services.email import connections

    cloudflare = Cloudflare(
        {
            "GET /accounts": [{"id": ACCOUNT, "name": "HungerNet"}],
            f"GET /accounts/{ACCOUNT}/tokens/verify": {"status": "active"},
            f"GET /accounts/{ACCOUNT}/email/sending/limits": {"quota": {"value": 1000}},
        }
    )

    async def unreachable(_transport, name: str = "SMTP") -> connections.Step:
        return connections.Step(name, False, "SMTP server unreachable")

    monkeypatch.setattr(connections, "cloudflare_client", cloudflare.client)
    monkeypatch.setattr(connections, "check_smtp", unreachable)
    found = await inspect_cloudflare(TOKEN)
    assert found.ok and found.account_id == ACCOUNT and found.owner == "account"
    assert [(step.name, step.ok) for step in found.steps] == [
        ("Token", True),
        ("SMTP", False),
        ("API", True),
    ]


# Templates -----------------------------------------------------------------------------------


@pytest.mark.parametrize("key", sorted(TEMPLATES))
def test_every_template_renders(key: str) -> None:
    rendered = render_template(key, TEMPLATES[key].sample, unsubscribe_url="https://x.test/#u")
    assert rendered.subject and "\n" not in rendered.subject
    for body in (rendered.html, rendered.text):
        assert "https://x.test/#u" in body
        assert "None" not in body and "**" not in body and "{" not in rendered.text
    assert rendered.html.count("<table") == rendered.html.count("</table>")


def test_what_people_type_is_escaped() -> None:
    context = TEMPLATES["project_transfer_offered"].sample | {
        "from_name": "<script>alert(1)</script>",
        "project": "A\r\nB",
        "message": '<img src=x onerror="x">',
    }
    rendered = render_template("project_transfer_offered", context)
    assert "<script>" not in rendered.html and "<img" not in rendered.html
    assert rendered.subject == "<script>alert(1)</script> offered you A B"


def test_apps_have_their_own_name_and_color() -> None:
    rendered = render_template("test_message", TEMPLATES["test_message"].sample, app_id="hungersmp")
    assert "Hunger SMP" in rendered.subject and "#5b6cf0" in rendered.html
