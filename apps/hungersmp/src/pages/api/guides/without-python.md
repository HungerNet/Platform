In this guide you call HungerAPI without the package, from any language. The API is plain HTTPS and JSON, but every request has to be signed.

## What to send

Your secret never travels. You use it to sign each request, and send the signature in headers:

| Header | Value |
| --- | --- |
| `X-Auth-Id` | The ID of your token |
| `X-Auth-Timestamp` | The time in seconds since 1970. It may be off by five minutes at most |
| `X-Auth-Nonce` | Something random, new for every request |
| `X-Auth-Signature` | The signature, in lower-case hex |

The signature is HMAC-SHA256 of five lines, joined with `\n`: the method, the path, the timestamp, the nonce and the body. Everything here is a `GET`, so the body is empty and the text ends with `\n`. **The key is your secret decoded from hex: 32 bytes, not 64 characters.** That's the most common mistake.

## In JavaScript

This needs Node.js 18 or newer, and nothing else:

```js title="online.mjs"
import { createHmac, randomUUID } from "node:crypto";

const API = "https://api.hungersmp.com";
const id = "the ID of your token";
const secret = "the secret of your token";

async function get(path) {
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const nonce = randomUUID();
  const text = ["GET", path, timestamp, nonce, ""].join("\n");
  const signature = createHmac("sha256", Buffer.from(secret, "hex")).update(text).digest("hex");
  const response = await fetch(API + path, {
    headers: { "X-Auth-Id": id, "X-Auth-Timestamp": timestamp, "X-Auth-Nonce": nonce, "X-Auth-Signature": signature },
  });
  const body = await response.json();
  if (!response.ok) throw new Error(`${response.status} ${body.reason ?? body.error}: ${body.message}`);
  return body;
}

const status = await get("/server/status");
console.log(`${status.players_online} of ${status.players_max} online: ${status.players.join(", ")}`);
```

```bash
node online.mjs
```

Run it on your computer or server, never in a web page: visitors could read your secret. That's also why the API doesn't answer browsers on other sites.

## In a shell

```bash title="online.sh"
#!/usr/bin/env bash
set -euo pipefail

id="the ID of your token"
secret="the secret of your token"

path=/players/list
timestamp=$(date +%s)
nonce=$(openssl rand -hex 16)
signature=$(printf 'GET\n%s\n%s\n%s\n' "$path" "$timestamp" "$nonce" |
  openssl dgst -sha256 -mac HMAC -macopt "hexkey:$secret" | awk '{print $NF}')

curl -sS "https://api.hungersmp.com$path" \
  -H "X-Auth-Id: $id" \
  -H "X-Auth-Timestamp: $timestamp" \
  -H "X-Auth-Nonce: $nonce" \
  -H "X-Auth-Signature: $signature"
```

## Test your signature

With the secret `00112233445566778899aabbccddeeff` written twice, the timestamp `1700000000` and the nonce `nonce-1`, `GET /ping` has this signature:

```text title="Signature"
6f50333057e6a113133fe7ab6cbf87ca5bc9e7b42ad2ee6ea97f509d2621f99a
```

## Paths

| Path | Scope | Answers |
| --- | --- | --- |
| `/ping` | `server.ping` | `server_time` |
| `/server/meta` | `server.meta` | `platform`, `minecraft_version` |
| `/server/status` | `server.status`, or `server.status.basic` without `players` | `players_online`, `players_max`, `players`, `tps_1m`, `mspt`, `uptime_ms`, … |
| `/players/list` | `players.list` | `count`, `max`, `players` |
| `/world/tps` | `world.tps` | `tps`, `tps_1m`, `tps_5m`, `tps_15m` |
| `/world/time` | `world.time` | `time`, `day` |
| `/world/weather` | `world.weather` | `weather` |
| `/server/events` | `events.read` | [Live events](/api/live-events), as server-sent events |
| `/auth/check` | none | What your token may do |

Errors are JSON as well, with `error`, `message` and mostly a `reason`. After a 429, wait as many seconds as the `Retry-After` header says. `X-RateLimit-Remaining` tells you before that how many requests you have left. HungerBridge's [endpoint reference](https://github.com/HungerNet/HungerBridge/blob/main/ENDPOINTS.md) has every path, and how to sign one with a query.
