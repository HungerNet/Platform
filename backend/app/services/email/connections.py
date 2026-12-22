"""Checking email connections: does the token work, and which ways of sending are open?"""

from __future__ import annotations

import asyncio
from dataclasses import dataclass, field
from typing import Any

from app.services.email.cloudflare import CloudflareAPIError, CloudflareClient, token_owner
from app.services.email.transports import (
    CloudflareSmtpTransport,
    EmailDeliveryError,
    SmtpTransport,
)


@dataclass
class Step:
    name: str
    ok: bool
    detail: str


@dataclass
class Inspection:
    owner: str | None = None
    expires_on: str | None = None
    account_id: str | None = None
    accounts: list[dict[str, str]] = field(default_factory=list)
    steps: list[Step] = field(default_factory=list)

    @property
    def ok(self) -> bool:
        return any(step.ok for step in self.steps if step.name in ("SMTP", "API"))


def cloudflare_client(token: str, account_id: str | None = None) -> CloudflareClient:
    return CloudflareClient(token, account_id=account_id)


async def check_smtp(transport: SmtpTransport, name: str = "SMTP") -> Step:
    try:
        return Step(name, True, await transport.check())
    except EmailDeliveryError as error:
        return Step(name, False, str(error))


async def inspect_cloudflare(token: str, account_id: str | None = None) -> Inspection:
    """Try a token: is it active, which account is it for, can it send by SMTP and API?

    A token made for sending only can't list accounts or zones; that isn't a failure.
    """
    found = Inspection(owner=token_owner(token), account_id=account_id)
    client = cloudflare_client(token, account_id)
    try:
        found.accounts = await client.accounts()
    except CloudflareAPIError:
        found.accounts = []
    if found.account_id is None and len(found.accounts) == 1:
        found.account_id = found.accounts[0]["id"]
        client = cloudflare_client(token, found.account_id)
    if found.owner != "account" or found.account_id:
        try:
            info = await client.verify_token()
        except CloudflareAPIError as error:
            found.steps.append(Step("Token", False, str(error)))
        else:
            found.owner, found.expires_on = info.owner, info.expires_on
            found.steps.append(Step("Token", True, "Active"))
    found.steps.append(await check_smtp(CloudflareSmtpTransport(token)))
    if found.account_id:
        try:
            await client.limits()
        except CloudflareAPIError as error:
            found.steps.append(Step("API", False, str(error)))
        else:
            found.steps.append(Step("API", True, "Email Sending answers for this account"))
    else:
        found.steps.append(Step("API", False, "Add the account ID to send through the API too"))
    return found


async def sending_domains(client: CloudflareClient) -> list[dict[str, Any]]:
    """Every zone the token can see, with its sending domains (or one empty row to set up)."""
    slots = asyncio.Semaphore(6)

    async def rows_of(zone: dict[str, str]) -> list[dict[str, Any]]:
        base = {"zone_id": zone["id"], "zone_name": zone["name"]}
        try:
            async with slots:
                domains = await client.sending_domains(zone["id"])
        except CloudflareAPIError as error:
            if error.retryable:
                raise
            return []  # a zone the token may list but not manage
        return [{**base, **domain} for domain in domains] or [
            {**base, "tag": None, "name": zone["name"], "enabled": False}
        ]

    found = await asyncio.gather(*(rows_of(zone) for zone in await client.zones()))
    return [row for rows in found for row in rows]
