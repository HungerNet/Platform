"""A stand-in for HungerBridge: its token endpoints, with real signatures.

Only what HungerAPI uses, by the rules in HungerBridge's ENDPOINTS.md. A policy is what an issuer
may do and its rate limit. ``old`` is a server before 5-beta.2.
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
from app.services.hungerapi.scopes import HIDING_NODES, SCOPES, holds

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
    # created-tokens.rate-limit of its policy: burst and rps.
    each: tuple[int, int] | None = None
    # The secret before the last, while it works.
    previous: str | None = None
    request_id: str | None = None
    used: int = 0
    limited: int = 0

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
        self.old = False
        # Players whom only tokens with players.hidden see: name by UUID.
        self.hidden: dict[str, str] = {}
        self.online = {"5c3b9c1e-6c2f-4c3a-9d5e-1f2a3b4c5d6e": "Alex"}

    def issuer(self, token_id: str = "hungerapi", *nodes: str, **limits: Any) -> Token:
        held = list(nodes) or [*SCOPES, *ISSUER_NODES, *HIDING_NODES]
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
        secrets_now = [s for s in (caller.secret, caller.previous) if s] if caller else []
        good = {
            hmac.new(bytes.fromhex(key), message.encode(), hashlib.sha256).hexdigest()
            for key in secrets_now
        }
        if caller is None or request.headers["X-Auth-Signature"] not in good:
            return self.refuse(401, "invalid_credentials")
        if not caller.active:
            return self.refuse(401, "token_revoked")
        body = json.loads(raw) if raw else {}
        assert raw == (json.dumps(body, sort_keys=True, separators=(",", ":")) if raw else "")
        self.requests.append((path, body))
        caller.used += 1
        return self._run(caller, request.method, path, body)

    def _run(self, caller: Token, method: str, path: str, body: dict) -> httpx.Response:
        if path == "/auth/check":
            limit = {"burst": caller.burst, "rps": caller.rps}
            each = caller.each and {"burst": caller.each[0], "rps": caller.each[1]}
            more: dict[str, Any] = {
                "usage": self._usage(caller),
                "created_tokens": {"max": self.capacity, "used": 0, "rate_limit": each},
            }
            return self.reply(
                200,
                token_id=caller.token_id,
                policy_id="hungerapi",
                permissions=caller.permissions,
                expiry=caller.expiry,
                allowed_ips=None,
                rate_limit=limit,
                allowed_commands=None,
                **({} if self.old else more),
            )
        if path == "/players/hidden" and not self.old:
            if not holds(caller.permissions, HIDING_NODES[method == "POST"]):
                return self.refuse(403, "missing_permission")
            if method == "GET":
                rows = [{"name": name, "uuid": uuid} for uuid, name in self.hidden.items()]
                return self.reply(200, players=rows)
            if body["hidden"]:
                self.hidden[body["uuid"]] = body["player"]
            else:
                self.hidden.pop(body["uuid"], None)
            return self.reply(200, changed=True, player=body["player"])
        if path == "/players/list":
            if not holds(caller.permissions, "players.list"):
                return self.refuse(403, "missing_permission")
            seen = holds(caller.permissions, "players.hidden")
            names = [n for uuid, n in self.online.items() if seen or uuid not in self.hidden]
            return self.reply(200, count=len(self.online), max=100, players=names)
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
                | (
                    {}
                    if self.old
                    else {
                        "rate_limit": {"burst": token.burst, "rps": token.rps},
                        "usage": self._usage(token),
                    }
                )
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
            target.previous = target.secret if body.get("overlap_seconds") else None
            target.secret = secrets.token_hex(32)
            if target.previous is None:
                self._end_children(target)
            return self._with_secret(target)
        if action == "update":
            if (refusal := self._limit(caller, target, body.get("rate_limit"))) is not None:
                return refusal
            return self.reply(200, token={"token_id": target.token_id})
        if action == "remove":
            del self.tokens[target.token_id]
        target.revoked = True
        self._end_children(target)
        return self.reply(200, changed=True, token_id=target.token_id, also_ended=0)

    def _end_children(self, target: Token) -> None:
        for token in self.made():
            if token.creator == target.token_id:
                token.revoked = True

    @staticmethod
    def _usage(token: Token) -> dict[str, int]:
        last = int(time.time()) if token.used else 0
        return {"last_used": last, "requests": token.used, "limited": token.limited}

    def _limit(self, caller: Token, token: Token, asked: dict | None) -> httpx.Response | None:
        """Give ``token`` the rate limit it asks for, or that of the policy."""
        if asked is not None:
            most = caller.each or (0, 0)
            if asked["burst"] > most[0] or asked["rps"] > most[1]:
                return self.refuse(403, "rate_limit_too_high")
            token.burst, token.rps = asked["burst"], asked["rps"]
        else:
            token.burst, token.rps = caller.each or (caller.burst, caller.rps)
        return None

    def _create(self, caller: Token, mine: list[Token], body: dict) -> httpx.Response:
        newer = set() if self.old else {"rate_limit", "request_id"}
        if body.keys() - {"permissions", "expiry_seconds", "name"} - newer:
            return self.refuse(400, "bad_request")
        again = [
            token
            for token in mine
            if token.request_id and token.request_id == body.get("request_id")
        ]
        if again:
            return self._with_secret(again[0])
        assert 1 <= len(body["name"]) <= 64
        if not all(holds(caller.permissions, node) for node in body["permissions"]):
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
            request_id=body.get("request_id"),
        )
        if (refusal := self._limit(caller, token, body.get("rate_limit"))) is not None:
            return refusal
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
