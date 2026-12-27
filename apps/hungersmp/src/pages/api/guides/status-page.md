In this guide you make a web page that shows how the server is doing, and that keeps itself up to date.

You need `hungerbridge` from [Your first script](/api/first-script), and a token with the **Status** scope.

## Why not ask from the page itself?

A page runs in your visitors' browsers, and everything in it can be read by them. A token in there is a token for everyone. So a program on your computer or server asks HungerAPI, and writes a page without any secret in it. However many people look at the page, the server gets one request a minute.

## The program

```python title="status_page.py"
import html
import time
from datetime import datetime, timezone
from pathlib import Path

from hungerbridge import BridgeClient, HungerBridgeError

API = "https://api.hungersmp.com"
TOKEN_ID = "the ID of your token"
TOKEN_SECRET = "the secret of your token"

PAGE = Path("status.html")
EVERY = 60  # seconds


def render(status: dict) -> str:
    names = "".join(f"<li>{html.escape(name)}</li>" for name in status["players"])
    hours = status["uptime_ms"] / 3_600_000
    updated = datetime.now(timezone.utc).strftime("%H:%M UTC")
    return f"""<!doctype html>
<meta charset="utf-8">
<meta http-equiv="refresh" content="{EVERY}">
<title>Hunger SMP status</title>
<h1>{status['players_online']} of {status['players_max']} online</h1>
<ul>{names}</ul>
<p>TPS {status['tps_1m']:.1f}, {status['mspt']:.1f} ms a tick, up for {hours:.0f} hours</p>
<p>Updated at {updated}</p>
"""


def main() -> None:
    with BridgeClient(API, token_id=TOKEN_ID, token_secret=TOKEN_SECRET) as server:
        while True:
            try:
                PAGE.write_text(render(server.getStatus()), encoding="utf-8")
            except HungerBridgeError as error:
                print("No update this time:", error)
            time.sleep(EVERY)


if __name__ == "__main__":
    main()
```

Start it, and open `status.html` in your browser:

```bash
python status_page.py
```

## How it works

- `html.escape` is there because names come from outside. Never put text from somewhere else into a page without it.
- If a request fails, the last page stays. Its time tells people that it's old.
- One connection is used for all requests, because `BridgeClient` is outside the loop.

## Without names

If your page only needs numbers, ask for **Status without names** instead. `status["players"]` is then `None`, so take the list out of the page.

## Put it online

Any web host that serves files works: let the program write into the folder that your host serves. To run it all the time, use a service manager such as systemd rather than a terminal that you may close.
