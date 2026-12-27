In this guide you write a Discord bot with an `/online` command that lists who's on the server.

You need `hungerapi.py` and the token from [Your first script](/api/first-script), with the **Player list** scope, and a bot from the [Discord developer portal](https://discord.com/developers/applications). Discord's own documentation shows how to make one and invite it to your server.

```bash
pip install discord.py
```

Add the bot's token to `.env`:

```env title=".env"
DISCORD_TOKEN=the token of your bot
```

## The bot

```python title="bot.py"
import asyncio
import os
import time

import discord
from discord import app_commands
from hungerapi import connect
from hungerbridge import HungerBridgeError

KEEP = 15  # seconds

server = connect()
bot = discord.Client(intents=discord.Intents.default())
tree = app_commands.CommandTree(bot)

lock = asyncio.Lock()
answer: dict = {}
asked_at = float("-inf")


async def players() -> dict:
    """Who's online, asked for at most once every KEEP seconds."""
    global answer, asked_at
    async with lock:
        if time.monotonic() - asked_at > KEEP:
            answer = await asyncio.to_thread(server.getPlayerStats)
            asked_at = time.monotonic()
        return answer


@tree.command(description="Who's on Hunger SMP right now?")
async def online(interaction: discord.Interaction) -> None:
    await interaction.response.defer()
    try:
        found = await players()
    except HungerBridgeError:
        await interaction.followup.send("I can't reach the server right now.")
        return
    names = ", ".join(discord.utils.escape_markdown(name) for name in found["players"])
    text = f"**{found['count']} of {found['max']} online**\n{names}"
    await interaction.followup.send(text[:2000])


@bot.event
async def setup_hook() -> None:
    await tree.sync()


if __name__ == "__main__":
    bot.run(os.environ["DISCORD_TOKEN"])
```

```bash
python bot.py
```

It can take a while until Discord shows a new command. Restart Discord if you don't see it.

## How it works

- `hungerbridge` waits for its answer, and a bot must never wait: it would stop answering everyone. `asyncio.to_thread` lets it wait somewhere else.
- `defer()` tells Discord that an answer is coming. Without it, you have three seconds.
- The answer is kept for 15 seconds. If fifty people use the command at once, the server gets one request. The lock makes sure of that while the first one is still on its way.
- `escape_markdown` stops a name such as `_Steve_` from turning into *Steve*.

## Next

To post joins and leaves in a channel, listen in a thread of its own as in [Live events](/api/live-events), and pass each event to the bot with `asyncio.run_coroutine_threadsafe`.
