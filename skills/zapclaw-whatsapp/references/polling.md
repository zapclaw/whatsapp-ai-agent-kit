# Receiving without a webhook: polling reference

Source: https://zapclaw.app/docs.html#polling. A webhook needs a public https address. An agent that cannot have one (a hosted agent sandbox, a scheduled job that only makes outbound calls, a script on a laptop with no tunnel) asks ZapClaw for the new messages instead. Where a public address is possible, use the webhook: it delivers each message as it arrives and needs no loop.

## The loop

1. Every 60 seconds, never under 30, call `GET /api/v1/send/messages?direction=inbound&limit=100&since=TIME` with the header `X-API-Key`.
2. `TIME` is the `sentAt` of the newest message already handled, minus 2 minutes. On the first call it is the current time. Send it as ISO 8601 with `Z`, for example `2026-05-21T14:00:00Z`.
3. Skip every `id` already handled. The 2 minutes overlap on purpose: `sentAt` is the time WhatsApp gave the message, and the message reaches ZapClaw a little after that.
4. When `nextCursor` is not `null`, call again with the same query plus `cursor`, until it is `null`.
5. On `429`, wait the seconds of the `Retry-After` header before the next call.
6. Once an hour, run one round with `since` 24 hours back, never from before the first call. A message that reaches ZapClaw late (a delivery Meta retried, a message released after the account was paused at its allowance) keeps its original time, so it lands behind the point already read.

Never call without `since`: every round then downloads the same page again. A round with nothing new answers `{"messages": [], "nextCursor": null}`.

Keep three things between runs: the time of the first call, the newest `sentAt` handled, and the ids handled in the last two days. A job that starts fresh every minute needs them in a file or a database.

## The message

Each item of `messages` has, among others:

| Field | Meaning |
| --- | --- |
| `id` | ZapClaw's id of the message. Deduplicate on it, and build the reply's `Idempotency-Key` from it (`reply-<id>`). |
| `to` | The contact's number: on a received message, who wrote. Reply to it. |
| `contactUserId` | The contact's Business-Scoped User ID when Meta sent one, else `null`. |
| `type` | `text`, `image`, `audio` and so on. The kit's agent answers `text` only. |
| `content` | The text, or `null` when the organization stores no message content. |
| `wamid` | WhatsApp's id of the message: the `messageId` of the typing indicator. |
| `sentAt` | When WhatsApp stamped the message, ISO 8601 in UTC. |

## Rules that still apply

- Reply only inside the 24 hour window. A message the hourly round brings can be hours old: answer it only when it is younger than the agent's age limit (the starters use one hour), otherwise record it and tell the owner.
- No `message.echo` arrives here. Messages a person of the team typed on the phone are listed as `direction=outbound`: read that direction for the same period to see whether someone already answered the contact (`to`), and keep the handoff rule of the agent's instructions.
- A `402` on a send means the account is paused at its allowance. Received messages are then held and left out of the list until they are released; do not retry in a loop, tell the owner.
- An AI assistant with a person in the chat (Claude, ChatGPT, Cursor) reads through ZapClaw's MCP server instead of this loop: https://zapclaw.app/docs.html#mcp

## Example, Python standard library only

`handle` is the agent's own function: it gets one message and answers it.

```python
import json, time, urllib.error, urllib.parse, urllib.request
from datetime import datetime, timedelta, timezone

API = "https://api.zapclaw.app/api/v1/send/messages"
KEY = "zc_live_xxx"
# Keep started, newest and seen between runs if your script restarts.
started = newest = datetime.now(timezone.utc)
seen = set()
next_wide = time.monotonic() + 3600

def page(since, cursor=None):
    query = {"direction": "inbound", "limit": "100", "since": since}
    if cursor:
        query["cursor"] = cursor
    request = urllib.request.Request(API + "?" + urllib.parse.urlencode(query), headers={"X-API-Key": KEY})
    with urllib.request.urlopen(request, timeout=30) as answer:
        return json.load(answer)

def read_from(start):
    global newest
    since = max(start, started).strftime("%Y-%m-%dT%H:%M:%SZ")
    cursor = None
    while True:
        body = page(since, cursor)
        for message in body["messages"]:
            if message["id"] in seen:
                continue
            seen.add(message["id"])
            sent = message["sentAt"] or message["createdAt"]
            newest = max(newest, datetime.fromisoformat(sent.replace("Z", "+00:00")))
            handle(message)  # your code
        cursor = body["nextCursor"]
        if not cursor:
            return

while True:
    try:
        if time.monotonic() >= next_wide:  # once an hour: late arrivals
            read_from(datetime.now(timezone.utc) + timedelta(hours=-24))
            next_wide = time.monotonic() + 3600
        else:
            read_from(newest + timedelta(minutes=-2))
    except urllib.error.HTTPError as error:
        if error.code == 429:
            time.sleep(int(error.headers.get("Retry-After", "60")))
    time.sleep(60)
```
