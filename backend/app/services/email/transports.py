"""How a rendered message leaves the building.

Every transport takes an :class:`OutgoingEmail` and returns a :class:`DeliveryResult`, or raises
:class:`EmailDeliveryError`. ``permanent`` errors (the recipient doesn't exist, the message is
malformed) are not retried; everything else (timeouts, 4xx replies, rate limits, a token that
was revoked and may be replaced) is retried with backoff by the queue.
"""

from __future__ import annotations

import json
import re
import ssl
from dataclasses import dataclass, field
from datetime import UTC, datetime
from email.headerregistry import Address
from email.message import EmailMessage
from email.utils import formatdate, make_msgid
from pathlib import Path
from typing import Protocol

import aiosmtplib

from app.services.email.cloudflare import (
    PERMANENT_SEND_ERRORS,
    SMTP_HOST,
    SMTP_PORT,
    SMTP_USERNAME,
    CloudflareAPIError,
    CloudflareClient,
)

SMTP_TIMEOUT = 30


@dataclass
class OutgoingEmail:
    from_address: str
    from_name: str | None
    to_address: str
    to_name: str | None
    subject: str
    html: str
    text: str
    reply_to: str | None = None
    headers: dict[str, str] = field(default_factory=dict)
    reference: str | None = None  # our message id, sent as X-HungerNet-Message


@dataclass
class DeliveryResult:
    provider: str
    provider_message_id: str | None = None


class EmailDeliveryError(Exception):
    def __init__(self, message: str, *, permanent: bool = False, reachable: bool = True):
        super().__init__(message)
        self.permanent = permanent
        # False when the server or API couldn't be reached at all: only then is a fallback
        # delivery method worth trying (a refusal would just be repeated).
        self.reachable = reachable


class Transport(Protocol):
    provider: str

    async def send(self, email: OutgoingEmail) -> DeliveryResult: ...

    async def check(self) -> str: ...


def ascii_address(address: str) -> str:
    """The address with its domain in ASCII (``xn--…``), which every mail server takes."""
    name, _, domain = address.rpartition("@")
    try:
        return f"{name}@{domain.encode('idna').decode('ascii')}"
    except UnicodeError:
        return address


def _address(name: str | None, address: str) -> Address:
    username, _, domain = ascii_address(address).rpartition("@")
    # Names are one line, whatever was typed: a line break would start a new header.
    return Address(display_name=" ".join((name or "").split()), username=username, domain=domain)


def build_mime(email: OutgoingEmail, *, message_headers: bool = True) -> EmailMessage:
    """A multipart/alternative message (plain text + HTML).

    ``message_headers`` adds ``Date`` and ``Message-ID``. Cloudflare sets both itself and refuses
    messages that try to, so its SMTP transport leaves them out.
    """
    message = EmailMessage()
    message["From"] = _address(email.from_name, email.from_address)
    message["To"] = _address(email.to_name, email.to_address)
    if email.reply_to:
        message["Reply-To"] = _address(None, email.reply_to)
    message["Subject"] = email.subject
    if email.reference:
        message["X-HungerNet-Message"] = email.reference
    for name, value in email.headers.items():
        message[name] = value
    if message_headers:
        message["Date"] = formatdate(localtime=False)
        message["Message-ID"] = make_msgid(domain=email.from_address.partition("@")[2] or None)
    message.set_content(email.text)
    message.add_alternative(email.html, subtype="html")
    return message


def _smtp_error(error: Exception) -> EmailDeliveryError:
    if isinstance(error, aiosmtplib.SMTPRecipientsRefused):
        codes = [refusal.code for refusal in error.recipients]
        permanent = all(code >= 500 for code in codes) if codes else True
        detail = "; ".join(f"{r.code} {r.message}" for r in error.recipients)[:300]
        return EmailDeliveryError(f"Recipient refused: {detail}", permanent=permanent)
    if isinstance(error, aiosmtplib.SMTPAuthenticationError):
        # Wrong or revoked credentials: an admin can fix them, so keep the message queued.
        return EmailDeliveryError(f"SMTP sign-in failed ({error.code}): {error.message}"[:300])
    if isinstance(error, aiosmtplib.SMTPResponseException):
        permanent = error.code >= 500 and error.code not in (530, 535)
        return EmailDeliveryError(
            f"SMTP server replied {error.code}: {error.message}"[:300], permanent=permanent
        )
    if isinstance(
        error,
        aiosmtplib.SMTPConnectError
        | aiosmtplib.SMTPConnectTimeoutError
        | aiosmtplib.SMTPServerDisconnected
        | aiosmtplib.SMTPTimeoutError
        | ssl.SSLError
        | OSError,
    ):
        return EmailDeliveryError(
            f"SMTP server unreachable ({type(error).__name__}: {error})"[:300], reachable=False
        )
    return EmailDeliveryError(f"SMTP error ({type(error).__name__}: {error})"[:300])


class SmtpTransport:
    provider = "smtp"

    def __init__(
        self,
        *,
        host: str,
        port: int,
        security: str = "tls",
        username: str | None = None,
        password: str | None = None,
        message_headers: bool = True,
        validate_certs: bool = True,
    ) -> None:
        self.host = host
        self.port = port
        self.security = security
        self.username = username or None
        self.password = password or None
        self.message_headers = message_headers
        self.validate_certs = validate_certs

    def _client(self) -> aiosmtplib.SMTP:
        return aiosmtplib.SMTP(
            hostname=self.host,
            port=self.port,
            use_tls=self.security == "tls",
            start_tls=True if self.security == "starttls" else False,
            timeout=SMTP_TIMEOUT,
            validate_certs=self.validate_certs,
        )

    async def send(self, email: OutgoingEmail) -> DeliveryResult:
        message = build_mime(email, message_headers=self.message_headers)
        client = self._client()
        try:
            async with client:
                if self.username:
                    await client.login(self.username, self.password or "")
                errors, reply = await client.send_message(
                    message,
                    sender=ascii_address(email.from_address),
                    recipients=[ascii_address(email.to_address)],
                )
        except aiosmtplib.SMTPException as error:
            raise _smtp_error(error) from error
        except (ssl.SSLError, OSError) as error:
            raise _smtp_error(error) from error
        if errors:
            refusal = next(iter(errors.values()))
            raise EmailDeliveryError(
                f"Recipient refused: {refusal.code} {refusal.message}"[:300],
                permanent=refusal.code >= 500,
            )
        return DeliveryResult(provider=self.provider, provider_message_id=_queue_id(reply))

    async def check(self) -> str:
        client = self._client()
        try:
            async with client:
                if self.username:
                    await client.login(self.username, self.password or "")
        except aiosmtplib.SMTPException as error:
            raise _smtp_error(error) from error
        except (ssl.SSLError, OSError) as error:
            raise _smtp_error(error) from error
        return f"Signed in to {self.host}:{self.port}"


_QUEUE_ID = re.compile(r"(?i)(?:queued as|\bid[=:]|\bid is)\s*<?([\w.@+=/-]{4,200})")


def _queue_id(reply: str) -> str | None:
    """The server's id for the message, from a reply like ``2.0.0 Ok: queued as ABC``."""
    text = (reply or "").strip()
    match = _QUEUE_ID.search(text)
    return match.group(1) if match else (text[:255] or None)


class CloudflareSmtpTransport(SmtpTransport):
    provider = "cloudflare_smtp"

    def __init__(self, token: str) -> None:
        super().__init__(
            host=SMTP_HOST,
            port=SMTP_PORT,
            security="tls",
            username=SMTP_USERNAME,
            password=token,
            message_headers=False,
        )


class CloudflareApiTransport:
    provider = "cloudflare_api"

    def __init__(self, client: CloudflareClient) -> None:
        self.client = client

    async def send(self, email: OutgoingEmail) -> DeliveryResult:
        payload: dict[str, object] = {
            "from": {"address": email.from_address, "name": email.from_name}
            if email.from_name
            else email.from_address,
            "to": {"address": email.to_address, "name": email.to_name}
            if email.to_name
            else email.to_address,
            "subject": email.subject,
            "html": email.html,
            "text": email.text,
        }
        if email.reply_to:
            payload["reply_to"] = email.reply_to
        headers = dict(email.headers)
        if email.reference:
            headers["X-HungerNet-Message"] = email.reference
        if headers:
            payload["headers"] = headers
        try:
            result = await self.client.send(payload)
        except CloudflareAPIError as error:
            raise EmailDeliveryError(
                str(error),
                permanent=error.code in PERMANENT_SEND_ERRORS,
                reachable=error.status is not None,
            ) from error
        bounced = result.get("permanent_bounces") or []
        suppressed = result.get("suppressed_recipients") or []
        if email.to_address in bounced or email.to_address in suppressed:
            reason = "is suppressed" if email.to_address in suppressed else "bounced"
            raise EmailDeliveryError(f"Cloudflare reports the recipient {reason}", permanent=True)
        return DeliveryResult(
            provider=self.provider, provider_message_id=result.get("message_id") or None
        )

    async def check(self) -> str:
        try:
            info = await self.client.verify_token()
            await self.client.limits()
        except CloudflareAPIError as error:
            raise EmailDeliveryError(str(error), reachable=error.status is not None) from error
        return f"Token is {info.status} ({info.owner} token)"


class FallbackTransport:
    """Tries ``primary``; if it can't be reached at all, sends through ``fallback`` instead."""

    def __init__(self, primary: Transport, fallback: Transport) -> None:
        self.primary = primary
        self.fallback = fallback
        self.provider = primary.provider

    async def send(self, email: OutgoingEmail) -> DeliveryResult:
        try:
            return await self.primary.send(email)
        except EmailDeliveryError as error:
            if error.permanent or error.reachable:
                raise
        return await self.fallback.send(email)

    async def check(self) -> str:
        return await self.primary.check()


class FileDropTransport:
    """Development only (``EMAIL_DEV_DROP_DIR``): writes each message to a folder."""

    provider = "file"

    def __init__(self, directory: Path) -> None:
        self.directory = Path(directory)

    async def send(self, email: OutgoingEmail) -> DeliveryResult:
        self.directory.mkdir(parents=True, exist_ok=True)
        stamp = datetime.now(UTC).strftime("%Y%m%dT%H%M%S%f")
        name = f"{stamp}-{email.reference or 'message'}"
        message = build_mime(email)
        (self.directory / f"{name}.eml").write_bytes(message.as_bytes())
        (self.directory / f"{name}.json").write_text(
            json.dumps(
                {
                    "id": email.reference,
                    "from": email.from_address,
                    "to": email.to_address,
                    "subject": email.subject,
                    "text": email.text,
                    "html": email.html,
                    "headers": email.headers,
                },
                indent=2,
            ),
            encoding="utf-8",
        )
        return DeliveryResult(provider=self.provider, provider_message_id=name)

    async def check(self) -> str:
        return f"Writing messages to {self.directory}"
