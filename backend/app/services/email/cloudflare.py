"""Cloudflare API client for Email Service (Email Sending).

One Cloudflare API token does everything:

* SMTP: ``smtp.mx.cloudflare.net:465`` (implicit TLS only), username ``api_token``, the token as
  the password. Needs the **Email Sending: Edit** permission.
* REST delivery: ``POST /accounts/{account_id}/email/sending/send`` (same permission).
* Management: sending domains ("sending subdomains", per zone) and their DNS records,
  account suppressions and sending limits (Email Sending: Read or Edit), zones (Zone: Read)
  and accounts (Account Settings: Read). Missing permissions only disable those screens.

Tokens are either account-owned (``cfat_…``, recommended by Cloudflare) or user-owned
(``cfut_…``); older tokens have no prefix. Reference:
https://developers.cloudflare.com/email-service/api/send-emails/rest-api/ and
https://developers.cloudflare.com/api/resources/email_sending/
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any

import httpx

API_BASE = "https://api.cloudflare.com/client/v4"
SMTP_HOST = "smtp.mx.cloudflare.net"
SMTP_PORT = 465
SMTP_USERNAME = "api_token"
TIMEOUT = httpx.Timeout(20.0, connect=10.0)
_ID = re.compile(r"^[A-Za-z0-9]{1,64}$")

# Email Sending error codes that mean "this message will never go out as it is".
PERMANENT_SEND_ERRORS = {10001, 10200, 10201, 10202, 10205, 10208}
RETRYABLE_SEND_ERRORS = {10002, 10004, 10100, 10206}


class CloudflareAPIError(Exception):
    def __init__(
        self,
        message: str,
        *,
        status: int | None = None,
        code: int | None = None,
        retryable: bool = False,
    ) -> None:
        super().__init__(message)
        self.status = status
        self.code = code
        self.retryable = retryable

    @property
    def permission_denied(self) -> bool:
        return self.status in (401, 403) or self.code in (9109, 10000, 10102)


@dataclass(frozen=True)
class TokenInfo:
    id: str | None
    status: str
    expires_on: str | None
    owner: str  # "account" | "user"


def token_owner(token: str) -> str | None:
    if token.startswith("cfat_"):
        return "account"
    if token.startswith("cfut_"):
        return "user"
    return None


def valid_id(value: str) -> str:
    if not _ID.fullmatch(value):
        raise CloudflareAPIError("That doesn't look like a Cloudflare ID", status=400)
    return value


class CloudflareClient:
    def __init__(
        self,
        token: str,
        *,
        account_id: str | None = None,
        transport: httpx.AsyncBaseTransport | None = None,
        base_url: str = API_BASE,
    ) -> None:
        self.token = token.strip()
        self.account_id = account_id
        self._transport = transport
        self.base_url = base_url.rstrip("/")

    def _account(self) -> str:
        if not self.account_id:
            raise CloudflareAPIError("Choose the Cloudflare account first", status=400)
        return valid_id(self.account_id)

    async def _request(
        self,
        method: str,
        path: str,
        *,
        params: dict[str, Any] | None = None,
        json: Any = None,
        envelope: bool = False,
    ) -> Any:
        try:
            async with httpx.AsyncClient(
                base_url=self.base_url, timeout=TIMEOUT, transport=self._transport
            ) as client:
                response = await client.request(
                    method,
                    path,
                    params=params,
                    json=json,
                    headers={
                        "Authorization": f"Bearer {self.token}",
                        "Accept": "application/json",
                        "User-Agent": "HungerNet-Platform/1.0",
                    },
                )
        except httpx.HTTPError as error:
            raise CloudflareAPIError(
                f"Cloudflare couldn't be reached ({type(error).__name__})", retryable=True
            ) from error
        try:
            body = response.json()
        except ValueError:
            body = None
        if response.is_success and body is None:
            return {} if envelope else None
        if response.is_success and isinstance(body, dict) and body.get("success", True):
            return body if envelope else body.get("result")
        errors = body.get("errors") if isinstance(body, dict) else None
        first = errors[0] if isinstance(errors, list) and errors else {}
        code = first.get("code") if isinstance(first, dict) else None
        message = first.get("message") if isinstance(first, dict) else None
        status = response.status_code
        retryable = status == 429 or status >= 500 or code in RETRYABLE_SEND_ERRORS
        raise CloudflareAPIError(
            _friendly(code, message, status),
            status=status,
            code=code if isinstance(code, int) else None,
            retryable=retryable,
        )

    async def _paged(self, path: str, params: dict[str, Any] | None = None) -> list[dict]:
        items: list[dict] = []
        page = 1
        while True:
            body = await self._request(
                "GET", path, params={**(params or {}), "page": page, "per_page": 50}, envelope=True
            )
            result = body.get("result") or []
            items.extend(item for item in result if isinstance(item, dict))
            info = body.get("result_info") or {}
            total_pages = info.get("total_pages")
            if not result or (isinstance(total_pages, int) and page >= total_pages) or page >= 40:
                return items
            if not isinstance(total_pages, int) and len(result) < 50:
                return items
            page += 1

    # Tokens and accounts ---------------------------------------------------------------------

    async def verify_token(self) -> TokenInfo:
        owner = token_owner(self.token)
        attempts: list[tuple[str, str]] = []
        if owner != "account":
            attempts.append(("user", "/user/tokens/verify"))
        if self.account_id and owner != "user":
            attempts.append(("account", f"/accounts/{valid_id(self.account_id)}/tokens/verify"))
        if not attempts:
            raise CloudflareAPIError(
                "Account tokens (cfat_…) need the account ID to be checked", status=400
            )
        last_error: CloudflareAPIError | None = None
        for kind, path in attempts:
            try:
                result = await self._request("GET", path)
            except CloudflareAPIError as error:
                last_error = error
                if error.retryable:
                    raise
                continue
            status = str((result or {}).get("status") or "unknown")
            if status != "active":
                raise CloudflareAPIError(f"This token is {status}", status=403)
            return TokenInfo(
                id=(result or {}).get("id"),
                status=status,
                expires_on=(result or {}).get("expires_on"),
                owner=kind,
            )
        raise last_error or CloudflareAPIError("Cloudflare didn't accept this token", status=401)

    async def accounts(self) -> list[dict[str, str]]:
        rows = await self._paged("/accounts")
        return [{"id": str(row.get("id")), "name": str(row.get("name") or "")} for row in rows]

    async def zones(self) -> list[dict[str, str]]:
        params = {"account.id": self._account()} if self.account_id else {}
        rows = await self._paged("/zones", params)
        return [
            {
                "id": str(row.get("id")),
                "name": str(row.get("name") or ""),
                "status": str(row.get("status") or ""),
            }
            for row in rows
        ]

    # Sending domains (Cloudflare calls them sending subdomains; the apex is one too) ----------

    async def sending_domains(self, zone_id: str) -> list[dict[str, Any]]:
        result = await self._request("GET", f"/zones/{valid_id(zone_id)}/email/sending/subdomains")
        return [_sending_domain(row) for row in result or [] if isinstance(row, dict)]

    async def create_sending_domain(self, zone_id: str, name: str) -> dict[str, Any]:
        result = await self._request(
            "POST", f"/zones/{valid_id(zone_id)}/email/sending/subdomains", json={"name": name}
        )
        return _sending_domain(result or {})

    async def delete_sending_domain(self, zone_id: str, tag: str) -> None:
        await self._request(
            "DELETE", f"/zones/{valid_id(zone_id)}/email/sending/subdomains/{valid_id(tag)}"
        )

    async def sending_dns(self, zone_id: str, tag: str) -> list[dict[str, Any]]:
        result = await self._request(
            "GET", f"/zones/{valid_id(zone_id)}/email/sending/subdomains/{valid_id(tag)}/dns"
        )
        return [_dns_record(row) for row in result or [] if isinstance(row, dict)]

    async def fix_sending_dns(self, zone_id: str, tag: str) -> list[dict[str, Any]]:
        result = await self._request(
            "POST", f"/zones/{valid_id(zone_id)}/email/sending/subdomains/{valid_id(tag)}/dns"
        )
        rows = result if isinstance(result, list) else []
        return [_dns_record(row) for row in rows if isinstance(row, dict)]

    # Sending --------------------------------------------------------------------------------

    async def send(self, payload: dict[str, Any]) -> dict[str, Any]:
        result = await self._request(
            "POST", f"/accounts/{self._account()}/email/sending/send", json=payload
        )
        return result if isinstance(result, dict) else {}

    async def limits(self) -> dict[str, Any]:
        result = await self._request("GET", f"/accounts/{self._account()}/email/sending/limits")
        return result if isinstance(result, dict) else {}

    # Suppressions ---------------------------------------------------------------------------

    async def suppressions(
        self, *, cursor: str | None = None, search: str | None = None, per_page: int = 100
    ) -> tuple[list[dict[str, Any]], str | None]:
        params: dict[str, Any] = {"per_page": max(1, min(per_page, 1000))}
        if cursor:
            params["cursor"] = cursor
        if search:
            params["search"] = search
        body = await self._request(
            "GET",
            f"/accounts/{self._account()}/email/sending/suppressions",
            params=params,
            envelope=True,
        )
        rows = [row for row in body.get("result") or [] if isinstance(row, dict)]
        info = body.get("result_info") or {}
        return [_suppression(row) for row in rows], info.get("next_cursor")

    async def delete_suppression(self, suppression_id: str) -> None:
        if not re.fullmatch(r"[A-Za-z0-9-]{1,64}", suppression_id):
            raise CloudflareAPIError("Unknown suppression", status=400)
        await self._request(
            "DELETE",
            f"/accounts/{self._account()}/email/sending/suppressions/{suppression_id}",
        )


def _sending_domain(row: dict[str, Any]) -> dict[str, Any]:
    return {
        "tag": row.get("tag"),
        "name": row.get("name"),
        "enabled": bool(row.get("enabled")),
        "dkim_selector": row.get("dkim_selector"),
        "return_path_domain": row.get("return_path_domain"),
        "drop_suppressed_recipients": row.get("drop_suppressed_recipients"),
        "created": row.get("created"),
        "modified": row.get("modified"),
    }


def _dns_record(row: dict[str, Any]) -> dict[str, Any]:
    return {
        "type": row.get("type"),
        "name": row.get("name"),
        "content": row.get("content"),
        "priority": row.get("priority"),
        "ttl": row.get("ttl"),
    }


def _suppression(row: dict[str, Any]) -> dict[str, Any]:
    scope = row.get("scope")
    if not isinstance(scope, dict):
        scope = {}
    return {
        "id": row.get("id"),
        "email": row.get("email"),
        "reason": row.get("reason"),
        "read_only": bool(row.get("read_only")),
        "created_at": row.get("created_at"),
        "expires_at": row.get("expires_at"),
        "note": row.get("note"),
        "scope": scope.get("value") or scope.get("type") or "account",
    }


_FRIENDLY = {
    10101: "Cloudflare didn't accept the token (check it was copied in full)",
    10103: "This kind of token can't send email",
    10102: "The token is missing the Email Sending: Edit permission",
    10105: "Email Sending isn't enabled on this Cloudflare account",
    10203: "Sending is disabled for this domain or account",
    10204: "The From address's domain isn't onboarded for Email Sending in this account",
    10205: "The recipient (or sender) is on the suppression list",
    10207: "Cloudflare has paused sending for this account",
    10208: "This plan only sends to verified destination addresses",
    10206: "Cloudflare is still setting up this domain; try again shortly",
    10004: "Cloudflare is rate limiting this account",
    10200: "The message is larger than 25 MiB",
    10001: "Cloudflare rejected the message format",
    10202: "Cloudflare rejected the message content",
}


def _friendly(code: object, message: object, status: int) -> str:
    if isinstance(code, int) and code in _FRIENDLY:
        return _FRIENDLY[code]
    if status in (401, 403):
        return "The token doesn't have permission for this (check its permissions)"
    if status == 404:
        return "Cloudflare couldn't find that (check the account and zone)"
    text = str(message or "").strip()
    if not text:
        return f"Cloudflare error {status}"
    return f"Cloudflare error {code or status}: {text}"[:300]
