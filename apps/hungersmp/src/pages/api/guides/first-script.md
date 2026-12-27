In this guide you write a small Python program that asks the server who's online. It takes about ten minutes.

You need Python 3.9 or newer, and a token with the **Status** and **Player list** scopes. [Get one in your account](https://account.hungernet.dev/hungerapi).

## Install the package

`hungerbridge` talks to the server for you. `python-dotenv` reads your token from a file, so that it isn't in your code.

```bash
pip install hungerbridge python-dotenv
```

## Save your token

When you collect your token, you see its ID and its secret. The secret is shown only once. Make a folder for your project and save both in a file called `.env`. Your account shows it ready to copy:

```env title=".env"
HB_URL=https://api.hungersmp.com
HB_TOKEN_ID=the ID of your token
HB_TOKEN_SECRET=the secret of your token
```

If you use Git, add `.env` to `.gitignore` before your first commit. Whoever finds your secret can read the server as you, until you replace it in your account.

## Connect

`load_dotenv()` puts what's in `.env` where programs look for such things, the environment, and `BridgeClient.fromEnv()` takes the address and your token from there. Every guide here starts with these lines.

## Ask the server something

```python title="online.py"
from dotenv import load_dotenv
from hungerbridge import BridgeClient

load_dotenv()

with BridgeClient.fromEnv() as server:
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
from dotenv import load_dotenv
from hungerbridge import BridgeClient

load_dotenv()

with BridgeClient.fromEnv() as server:
    info = server.getTokenInfo()

print("Scopes:", ", ".join(info["permissions"]))
print("Requests a second:", info["rate_limit"]["rps"])
print("Requests so far:", info["usage"]["requests"])
```

If you get an error instead, [Handling errors](/api/handling-errors) says what each one means.
