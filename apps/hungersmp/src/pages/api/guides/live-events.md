In this guide your program hears about joins, leaves and deaths the moment they happen, without asking over and over.

You need `hungerbridge` from [Your first script](/api/first-script), and a token with the **Game events** scope.

## Listen

```python title="watch.py"
from hungerbridge import BridgeClient

with BridgeClient(
    "https://api.hungersmp.com",
    token_id="the ID of your token",
    token_secret="the secret of your token",
) as server:
    for event in server.streamEvents(["player_join", "player_leave", "player_death"]):
        if event.type == "player_join":
            print(f"+ {event.player} ({event.data['online']} online)")
        elif event.type == "player_leave":
            print(f"- {event.player} ({event.data['online']} online)")
        else:
            print(f"x {event.data['message'] or event.player + ' died'}")
```

The loop waits until something happens. Stop it with Ctrl+C.

If the connection breaks, `streamEvents` connects again by itself and carries on where it was. The server keeps the last 1000 events for that.

## The events

| Event | What's in `event.data` |
| --- | --- |
| `player_join` | `player`, `online` |
| `player_leave` | `player`, `online`, `reason` |
| `player_death` | `player`, `message`, `killer` |
| `player_advancement` | `player`, `advancement`, `title` |
| `tps_alert` | `state`, `tps_1m`, `threshold` |
| `server_started` | `platform`, `minecraft_version` |
| `server_stopping` | `reason` |

`player` and `killer` are a name and a UUID, and `event.player` is just the name. `message` and `killer` can be `None`. Names can change, so if you store something about a player, store it by UUID.

## Start with what you missed

`history` first gives you up to that many events from before you connected:

```python title="recent.py"
from hungerbridge import BridgeClient

with BridgeClient(
    "https://api.hungersmp.com",
    token_id="the ID of your token",
    token_secret="the secret of your token",
) as server:
    for event in server.streamEvents(["player_join"], history=10, timeout=5):
        print(event.player, "joined")
```

`timeout` ends the loop when nothing has happened for that many seconds. Without it, the loop never ends by itself.

Players who hid themselves with `/link hide` aren't in the events. `online` still counts them.

## One connection is enough

The server has room for only a few listeners, and everyone shares them. If several parts of your program need events, listen once and hand them on. For a number that changes slowly, such as how many people are online, ask once a minute instead.
