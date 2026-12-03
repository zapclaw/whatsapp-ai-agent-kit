# Receiving messages: webhook reference

Source: https://zapclaw.app/docs.html#webhook. Configure the URL, the events and the signing secret on the dashboard's Webhook page. The URL must be public https.

## Contents

- Events
- The message.received payload
- Signature verification
- Acknowledge, retries and deduplication
- Held messages
- Local development

## Events

| `event` | When | The kit's agent |
| --- | --- | --- |
| `message.received` | A customer wrote to the number. | Answers when `data.type` is `text`. |
| `message.status` | The status (sent, delivered, read, failed) of a message the account sent. | Ignores. |
| `message.echo` | The business typed a message in the WhatsApp Business app or WhatsApp Web (opt in on the Webhook page). | Ignores. It is a sign a person is already talking to the customer. |
| `account.<field>` | Account level events: restrictions, a number losing its link, template status. | Ignores in the starters; worth alerting the owner. |

## The message.received payload

```json
{
  "event": "message.received",
  "sequence": 1042,
  "timestamp": "2026-05-21T14:00:00.000Z",
  "data": {
    "from": "5511888888888",
    "user_id": "BR.1A2B3C4D5E6F7G8H9I0J",
    "contact_name": "Maria Silva",
    "message_id": "wamid.HBg...",
    "type": "text",
    "timestamp": "1747836000",
    "text": { "body": "Hello" }
  },
  "account": {
    "phone_number_id": "964283400112599",
    "display_name": "My Business",
    "display_phone_number": "+1 555 161-7409"
  }
}
```

- `data.user_id` is the stable id of the customer (BSUID). Use it as the primary key of a contact.
- `data.from` is the phone number, and can be `null` when the person hides it. Reply to `from`, or to `user_id` when `from` is `null`.
- `data.timestamp` is Unix seconds as a string (Meta's send time). The top level `timestamp` is ISO 8601.
- `account.display_phone_number` is the number that received the message. Strip everything but digits to get the `from` for the reply. One webhook serves all numbers of the account; use `account.phone_number_id` to filter or route.
- Other `data.type` values (`image`, `audio`, `document`, `sticker`, ...) carry a media object; `text` exists only on `text`.
- The headers include `X-ZapClaw-Event`, `X-ZapClaw-Delivery` (the id of this delivery) and, on a resend, `X-ZapClaw-Redelivery`.

## Signature verification

`X-ZapClaw-Signature` is `sha256=` plus the hex HMAC-SHA256 of the **raw body** keyed with the signing secret. After the secret is rotated on the dashboard, signatures use the new secret at once.

Node.js:

```js
import { createHmac, timingSafeEqual } from 'node:crypto';

export function verify(rawBody, header, secret) {
  if (typeof header !== 'string' || !header.startsWith('sha256=')) return false;
  const hex = header.slice(7);
  if (!/^[0-9a-f]{64}$/i.test(hex)) return false;
  const expected = createHmac('sha256', secret).update(rawBody).digest();
  return timingSafeEqual(Buffer.from(hex, 'hex'), expected);
}
```

Python:

```python
import hashlib
import hmac

def verify(raw_body: bytes, header: str | None, secret: str) -> bool:
    if not header or not header.startswith("sha256="):
        return False
    expected = "sha256=" + hmac.new(secret.encode(), raw_body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected.encode(), header.encode())
```

Pitfalls: with Express, use `express.raw({ type: 'application/json' })` (or `verify` in `express.json`) so the raw bytes are kept; with Flask or FastAPI, read `request.get_data()` or `await request.body()` before `request.json`. A mismatch after parsing and re-serializing is the most common bug.

## Acknowledge, retries and deduplication

- Answer any 2xx within 10 seconds. Otherwise ZapClaw makes up to 3 attempts in total (right away, 30 seconds, 120 seconds). After 20 deliveries in a row given up on, it stops calling the URL and keeps the events for a later resend.
- A model call can take longer than 10 seconds, so acknowledge first and answer afterwards. The starters do this.
- The same `data.message_id` can arrive twice (a retry, or a resend someone asked for). Answer it once: keep the ids you handled. A resend carries `X-ZapClaw-Redelivery`; process it only if the first attempt failed.

## Held messages

When an account is paused at its allowance, received messages wait in a queue and are delivered later with a top level `held` object (`since`, `seconds`, `reason`) and the headers `X-ZapClaw-Held-Seconds` and `X-ZapClaw-Received-At`. A late message may be too old to answer; the starters skip any message older than `MAX_MESSAGE_AGE_SECONDS` (default 3600), measured from `data.timestamp`, and never later than 23 hours.

## Local development

ZapClaw refuses localhost and private addresses as a webhook URL. Put a tunnel in front of the local port (any tunnel that gives a public https URL), paste `https://<public host>/webhook` on the Webhook page, and use the dashboard's send test event to check the signature path. Close the tunnel when you stop.
