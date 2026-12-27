In this guide you learn what can go wrong, what to do about each, and how to keep the server fast for everyone.

## One error for everything

Every error of `hungerbridge` is a `HungerBridgeError`. The ones you treat differently have a class of their own:

```python title="careful.py"
from hungerapi import connect
from hungerbridge import (
    HungerBridgeAuthError,
    HungerBridgeConnectionError,
    HungerBridgeError,
    HungerBridgeForbidden,
    HungerBridgeRateLimit,
)

with connect() as server:
    try:
        print(server.getTPS("1m"))
    except HungerBridgeAuthError as error:
        print("The token doesn't work:", error.reason)
    except HungerBridgeForbidden:
        print("The token doesn't have the TPS scope.")
    except HungerBridgeRateLimit as error:
        print(f"Too fast. Wait {error.retry_after} seconds.")
    except HungerBridgeConnectionError:
        print("The server can't be reached.")
    except HungerBridgeError as error:
        print("Something else:", error)
```

| Error | Why | What to do |
| --- | --- | --- |
| `HungerBridgeAuthError` | The token expired or was revoked, the secret is wrong, or your clock is off by more than five minutes | Stop, and look at your token in your account. Trying again doesn't help |
| `HungerBridgeForbidden` | Your token doesn't have this scope | Ask for a token that does |
| `HungerBridgeRateLimit` | Too many requests | Wait `retry_after` seconds, and ask less often |
| `HungerBridgeConnectionError` | The server restarts, or your connection is down | Try again in a minute |

`error.reason` has the exact reason, such as `token_expired`. Names of reasons don't change, but messages may, so compare the reason.

## The speed limit

Each token has a number of requests a second, and a few more at once. `hungerbridge` waits and tries twice more by itself when the server says it's too much. If you still get `HungerBridgeRateLimit`, your program asks too often. Others may share the limit with you, so stay well under it.

These help most, in this order:

1. **Keep answers.** Nobody notices whether a player count is 15 seconds old.
2. **Ask for more at once.** `getStatus()` replaces `getTPSStats()`, `getMSPT()`, `getPlayerStats()` and `getUptime()`.
3. **Listen instead of asking.** For joins and leaves, use [live events](/api/live-events).
4. **Leave time between requests.** `BridgeClient(…, min_interval=0.5)` waits by itself so that requests are at least half a second apart.

## Keep answers

This works for any method:

```python title="kept.py"
import time

from hungerapi import connect


def keep(seconds, ask):
    """Calls `ask` at most once every `seconds`, and gives the last answer in between."""
    asked_at, answer = float("-inf"), None

    def get():
        nonlocal asked_at, answer
        if time.monotonic() - asked_at > seconds:
            answer = ask()
            asked_at = time.monotonic()
        return answer

    return get


with connect() as server:
    status = keep(15, server.getStatus)
    for _ in range(1000):
        status()  # one request, not a thousand
    print(status()["players_online"], "online")
```

## When your token ends

You get a message before a token expires. Ask for a new one, change the two values in `.env` and restart your program.

If your secret got out, for example into a public repository, use **Replace secret** in [your account](https://account.hungernet.dev/hungerapi) right away. Deleting the commit isn't enough.

## Be a good neighbour

- Ask only for the scopes you need.
- Don't use what you read to track or hunt players.
- Say what your program is for when you ask for a token. If it causes trouble, we can then tell you instead of revoking it.
