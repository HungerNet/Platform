In this guide you write a small Python program that asks the server who's online. It takes about ten minutes.

You need Python 3.9 or newer, and a token with the **Status** and **Player list** scopes. [Get one in your account](https://account.hungernet.dev/hungerapi).

## Install the package

`hungerbridge` talks to the server for you.

```bash
pip install hungerbridge
```

## Copy your token

When you collect your token, you see its ID and its secret. The secret is shown only once, so copy both right away. In the examples here, put them in place of `the ID of your token` and `the secret of your token`.

The secret is a password. Don't show your program to others while it's in there, and don't upload it to a public place such as GitHub. If it does get out, replace it in your account.

## Ask the server something

```python title="online.py"
from hungerbridge import BridgeClient

with BridgeClient(
    "https://api.hungersmp.com",
    token_id="the ID of your token",
    token_secret="the secret of your token",
) as server:
    status = server.getStatus()

print(f"{status['players_online']} of {status['players_max']} players online")
for name in status["players"]:
    print(f"  {name}")
print(f"TPS over the last minute: {status['tps_1m']:.1f}")
```

Run it:

```bash
python online.py
```

```output
2 of 100 players online
  Alex
  Steve
TPS over the last minute: 20.0
```

`getStatus()` answers a lot in one request: players, TPS, tick time, memory and uptime. Use it instead of asking for each on its own.

## What your token can do

`getTokenInfo()` needs no scope. It's a quick way to find out whether your token works, what it may read and how fast:

```python title="my_token.py"
from hungerbridge import BridgeClient

with BridgeClient(
    "https://api.hungersmp.com",
    token_id="the ID of your token",
    token_secret="the secret of your token",
) as server:
    info = server.getTokenInfo()

print("Scopes:", ", ".join(info["permissions"]))
print("Requests a second:", info["rate_limit"]["rps"])
print("Requests so far:", info["usage"]["requests"])
```

If you get an error instead, [Handling errors](/api/handling-errors) says what each one means.
