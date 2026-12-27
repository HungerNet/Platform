In this guide you write a Discord bot with an `/online` command that lists who's on the server.

You need the `.env` file from [Your first script](/api/first-script), a token with the **Player list** scope, and a bot from the [Discord developer portal](https://discord.com/developers/applications). Discord's own documentation shows how to make one and invite it to your server.

```bash
pip install discord.py
```

Add the bot's token to `.env`:

```env title=".env"
DISCORD_TOKEN=the token of your bot
```

## The bot

```python title="bot.py"
import os

import discord
from discord import app_commands
from dotenv import load_dotenv
from hungerbridge import AsyncBridgeClient, HungerBridgeError

load_dotenv()

server = AsyncBridgeClient.fromEnv(cache_seconds=15)
bot = discord.Client(intents=discord.Intents.default())
tree = app_commands.CommandTree(bot)


@tree.command(description="Who's on Hunger SMP right now?")
async def online(interaction: discord.Interaction) -> None:
    await interaction.response.defer()
    try:
        found = await server.getPlayerStats()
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

- A bot must never stand still while it waits for an answer: it would stop answering everyone. `AsyncBridgeClient` has the same methods as `BridgeClient`, with `await` in front, and lets the bot go on meanwhile.
- `defer()` tells Discord that an answer is coming. Without it, you have three seconds.
- `cache_seconds=15` keeps the answer for 15 seconds. If fifty people use the command within that time, the server gets one request.
- `escape_markdown` stops a name such as `_Steve_` from turning into *Steve*.

## Next

To post joins and leaves in a channel, listen as in [Live events](/api/live-events), in a task of its own. With `AsyncBridgeClient` it's `async for`:

```python
async def tell(channel: discord.TextChannel) -> None:
    async for event in server.streamEvents(["player_join", "player_leave"]):
        word = "joined" if event.type == "player_join" else "left"
        await channel.send(f"{discord.utils.escape_markdown(event.player)} {word}")
```

Start it once with `asyncio.create_task(tell(channel))`, and keep what that returns.
