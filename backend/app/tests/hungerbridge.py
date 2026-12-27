"""A stand-in for HungerBridge: its token endpoints, with real signatures.

Only what HungerAPI uses, by the rules in HungerBridge's ENDPOINTS.md. A policy is what an issuer
may do and its rate limit.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import secrets
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

import httpx

from app.services.hungerapi import bridge
from app.services.hungerapi.scopes import SCOPES

ISSUER_NODES = ["tokens.create", "tokens.list", "tokens.rotate", "tokens.revoke"]


@dataclass
class Token:
    token_id: str
    secret: str
    permissions: list[str]
    creator: str | None = None
    name: str | None = None
    expiry: int = 0
    created_at: int = field(default_factory=lambda: int(time.time()))
    revoked: bool = False
    burst: int = 10
    rps: int = 5

    @property
    def active(self) -> bool:
        return not self.revoked and (self.expiry == 0 or self.expiry > time.time())


class FakeBridge:
    def __init__(self) -> None:
        self.tokens: dict[str, Token] = {}
        self.pickups: dict[str, Token] = {}
        self.requests: list[tuple[str, dict[str, Any]]] = []
        self.down = False
        # Called for the next request, which it may answer (or fail) instead.
        self.interrupt: Callable[[httpx.Request], httpx.Response | None] | None = None
        self.lose_answers = False
        self.capacity = 100

    def issuer(self, token_id: str = "hungerapi", *nodes: str, **limits: Any) -> Token:
        held = list(nodes) or [*SCOPES, *ISSUER_NODES]
        self.tokens[token_id] = Token(token_id, secrets.token_hex(32), held, **limits)
        return self.tokens[token_id]

    def made(self) -> list[Token]:
        return [token for token in self.tokens.values() if token.creator]

    def install(self) -> None:
        bridge.set_transport(lambda: httpx.MockTransport(self._handle))

    # The server ------------------------------------------------------------------------------

    def _handle(self, request: httpx.Request) -> httpx.Response:
        if self.down:
            raise httpx.ConnectError("refused", request=request)
        if self.interrupt is not None:
            answer, self.interrupt = self.interrupt(request), None
            if answer is not None:
                return answer
        response = self._answer(request)
        if self.lose_answers and request.method == "POST":
            self.lose_answers = False
            raise httpx.ReadTimeout("gone", request=request)
        return response

    @staticmethod
    def reply(status: int, **body: Any) -> httpx.Response:
        headers = {"X-HungerBridge-Protocol": "2"}
        return httpx.Response(status, json={"ok": status == 200, **body}, headers=headers)

    def refuse(self, status: int, reason: str) -> httpx.Response:
        return self.reply(status, error="forbidden", message=f"No: {reason}", reason=reason)

    def _answer(self, request: httpx.Request) -> httpx.Response:
        path, raw = request.url.path, request.content.decode()
        if path.startswith("/pickup/"):
            token = self.pickups.pop(path.removeprefix("/pickup/"), None)
            if token is None or request.headers["X-Pickup-Passkey"] != "abc123":
                return self.refuse(404, "not_found")
            return self.reply(200, token_id=token.token_id, token_secret=token.secret)
        caller = self.tokens.get(request.headers["X-Auth-Id"])
        moment, nonce = request.headers["X-Auth-Timestamp"], request.headers["X-Auth-Nonce"]
        message = f"{request.method}\n{path}\n{moment}\n{nonce}\n{raw}"
        key = bytes.fromhex(caller.secret) if caller else b""
        good = hmac.new(key, message.encode(), hashlib.sha256).hexdigest()
        if caller is None or not hmac.compare_digest(good, request.headers["X-Auth-Signature"]):
            return self.refuse(401, "invalid_credentials")
        if not caller.active:
            return self.refuse(401, "token_revoked")
        body = json.loads(raw) if raw else {}
        assert raw == (json.dumps(body, sort_keys=True, separators=(",", ":")) if raw else "")
        self.requests.append((path, body))
        return self._run(caller, request.method, path, body)

    def _run(self, caller: Token, method: str, path: str, body: dict) -> httpx.Response:
        if path == "/auth/check":
            limit = {"burst": caller.burst, "rps": caller.rps}
            return self.reply(
                200,
                token_id=caller.token_id,
                policy_id="hungerapi",
                permissions=caller.permissions,
                expiry=caller.expiry,
                allowed_ips=None,
                rate_limit=limit,
                allowed_commands=None,
            )
        mine = [token for token in self.made() if token.creator == caller.token_id]
        if (method, path) == ("GET", "/auth/tokens"):
            rows = [
                {
                    "token_id": token.token_id,
                    "name": token.name,
                    "created_by": token.creator,
                    "created_at": token.created_at,
                    "expiry": token.expiry,
                    "status": "active" if token.active else "revoked",
                    "permissions": token.permissions,
                }
                for token in mine
            ]
            return self.reply(200, tokens=rows)
        if path == "/auth/tokens":
            return self._create(caller, mine, body)
        target = self.tokens.get(body["token_id"])
        if target is None or (target is not caller and target not in mine):
            return self.refuse(404, "token_not_found")
        action = path.rsplit("/", 1)[1]
        if action == "rotate":
            if not target.active:
                return self.refuse(403, "token_not_active")
            target.secret = secrets.token_hex(32)
            return self._with_secret(target)
        if action == "remove":
            del self.tokens[target.token_id]
        target.revoked = True
        for token in self.made():
            if token.creator == target.token_id:
                token.revoked = True
        return self.reply(200, changed=True, token_id=target.token_id, also_ended=0)

    def _create(self, caller: Token, mine: list[Token], body: dict) -> httpx.Response:
        assert body.keys() == {"permissions", "expiry_seconds", "name"}
        assert 1 <= len(body["name"]) <= 64
        if not set(body["permissions"]) <= set(caller.permissions):
            return self.refuse(403, "permission_not_held")
        if sum(token.active for token in mine) >= self.capacity:
            return self.refuse(403, "too_many_tokens")
        expiry = int(time.time()) + body["expiry_seconds"] if body["expiry_seconds"] else 0
        if caller.expiry and (expiry == 0 or expiry > caller.expiry):
            return self.refuse(403, "expiry_too_late")
        token = Token(
            secrets.token_hex(16),
            secrets.token_hex(32),
            body["permissions"],
            creator=caller.token_id,
            name=body["name"],
            expiry=expiry,
        )
        self.tokens[token.token_id] = token
        return self._with_secret(token)

    def _with_secret(self, token: Token) -> httpx.Response:
        return self.reply(
            200,
            token_id=token.token_id,
            token_secret=token.secret,
            permissions=token.permissions,
            expiry=token.expiry,
        )
