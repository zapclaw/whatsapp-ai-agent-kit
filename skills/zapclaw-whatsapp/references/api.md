# ZapClaw send API reference

Source of truth: https://zapclaw.app/openapi.yaml and https://zapclaw.app/docs.html. This file lists what the kit uses. When a field here disagrees with the OpenAPI file, the OpenAPI file wins.

## Contents

- Authentication and base URL
- POST /api/v1/send/text
- POST /api/v1/send/template
- POST /api/v1/send/media
- GET /api/v1/send/numbers
- GET /api/v1/send/templates
- GET /api/v1/send/messages
- Typing indicator
- Status codes and error codes
- Idempotency

## Authentication and base URL

Base URL `https://api.zapclaw.app`. Header `X-API-Key: <key>` on every call. A key in the query string is refused. The key belongs to one client and is created at https://app.zapclaw.app/api-keys. Never put it in code.

## POST /api/v1/send/text

Free form text. Only inside the 24 hour customer service window.

| Field | Type | Notes |
| --- | --- | --- |
| `from` | string, required | The connected number, E.164 digits. |
| `to` | string, required | The customer's number, E.164 digits. A BSUID (Business-Scoped User ID) is accepted on the text, template and media sends. |
| `text` | string, required | At most 4096 characters. |
| `previewUrl` | boolean | `true` renders a link preview for the first URL. Default `false`. |
| `replyTo` | string | The wamid of a message to quote. |

Success: `201` with `{ "message": { ... } }`.

## POST /api/v1/send/template

Starts or reopens a conversation with an approved template. Never window bound.

| Field | Type | Notes |
| --- | --- | --- |
| `from` | string, required | The connected number. |
| `to` | string, required | The recipient: phone digits or BSUID. |
| `templateName` | string, required | The name of an APPROVED template. |
| `language` | string | The template language code, for example `en_US` or `pt_BR`. Default `pt_BR`: always set it. |
| `variables` | object | Values for the template's variables: `header` (array of at most 1), `body` (array, or object with named variables), `buttons`. Each value must fit the `maxLength` that `GET /api/v1/send/templates` returns and contain no newline, no tab and no run of more than four spaces (otherwise `400 TEMPLATE_VARIABLES_INVALID`). |
| `components` | array | Meta's own component format, as an alternative to `variables`. |
| `headerMediaUrl` | string | An https URL for an IMAGE, VIDEO or DOCUMENT header. |
| `replyTo` | string | A wamid to quote. |

Example:

```json
{
  "from": "15551234567",
  "to": "5511888888888",
  "templateName": "order_update",
  "language": "en_US",
  "variables": { "body": ["Maria", "A-1042"] }
}
```

## POST /api/v1/send/media

| Field | Type | Notes |
| --- | --- | --- |
| `from`, `to` | string, required | As above. |
| `type` | string, required | `image`, `video`, `document`, `audio` or `sticker`. A sticker must be WebP and takes no caption. |
| `link` | string | A public https URL of the file. Give exactly one of `link` or `mediaId`. |
| `mediaId` | string | A handle from `POST /api/v1/media`. |
| `caption` | string | For image, video and document. |
| `filename` | string | For a document. |

Free form media is also bound to the 24 hour window.

## GET /api/v1/send/numbers

Lists the connected numbers: use it to find the valid `from` values. Each entry says whether it can send right now (`canSend`, with `cannotSendReason`), its messaging tier, whether it runs in Coexistence, and any open account problem.

## GET /api/v1/send/templates

Lists approved templates. Filters: `from` (a number), `name`, `language`, `category`. Each template has `name`, `language`, `category`, `status`, `bodyText`, and its header, body, footer and buttons with the variables to fill and the longest value each accepts. Category decides the price: a MARKETING template costs more than a UTILITY one. Check `pendingCategory` before relying on a template.

## GET /api/v1/send/messages

Lists messages, sent and received, newest first, a page at a time. Filters: `from`, `direction` (`inbound` or `outbound`), `status`, `since` (included), `until` (excluded), `limit` (1 to 100, default 20) and `cursor` (the `nextCursor` of the previous page, with the same filters; `null` on the last page). Each message has `id`, `direction`, `to` (the contact's number), `contactUserId`, `type`, `content`, `wamid`, `status`, `sentAt` and `createdAt`. An agent with no public address reads its new messages here, with `direction=inbound` and `since`: the loop is in the polling reference of this skill (`references/polling.md`).

## Typing indicator

`POST /api/v1/send/typing` with `from` and `messageId` (the wamid of the inbound message) shows a typing indicator and marks that message read. It clears after about 25 seconds or when the next message is sent. Useful when the model takes several seconds.

## Status codes and error codes

Errors have the shape `{ "error": "text", "code": "...", "action": "...", "meta_code": 131047 }`. `error` is always there; the others only when they apply. Branch on `code`, then `meta_code`, never on `error`.

| Status | Meaning | What to do |
| --- | --- | --- |
| 201 | Sent. | Done. |
| 202 | Accepted, delivery unknown (`DELIVERY_INDETERMINATE`), or held for approval. | Do not resend without the same `Idempotency-Key`. |
| 400 | Bad request. `INVALID_RECIPIENT`, `RECIPIENT_IS_SENDER`, `TEMPLATE_VARIABLES_INVALID`, `MESSAGE_UNDELIVERABLE`, `CONTACT_OPTED_OUT` (marketing template to a person who stopped marketing messages). | Fix the request; repeating gives the same answer. |
| 401 | Missing or invalid key, or `ACCESS_TOKEN_INVALID` (reconnect the number in the dashboard). | Check the key. |
| 402 | Account paused at its allowance (`message_quota_exceeded`, `credit_balance_depleted`). | Do not retry in a loop. Tell the owner. |
| 403 | `ACCOUNT_RESTRICTED`, `CLIENT_ARCHIVED`, `CLIENT_SUSPENDED`, `client_message_limit_reached`. | Do not retry. Tell the owner. |
| 409 | `NUMBER_PAUSED`, `TEMPLATE_IN_REVIEW`, `IDEMPOTENCY_IN_PROGRESS`. | Wait, then retry only `IDEMPOTENCY_IN_PROGRESS`. |
| 422 | `WINDOW_CLOSED` (24 hour window closed) or `IDEMPOTENCY_KEY_REUSED`. | Send a template, or wait for the customer. |
| 429 | Rate limit: 1000 requests per 15 minutes per key. | Back off. |
| 502, 503 | Meta or ZapClaw unavailable. A 503 means the message was not taken. | Retry with the same `Idempotency-Key`. |

## Idempotency

Send `Idempotency-Key: <value up to 255 characters>`. The same key with the same request inside 10 minutes returns the first call's answer, with the header `Idempotency-Replayed: true`, and sends nothing new. Build the key once per logical message (for example `reply-<inbound wamid>`) and reuse it on every retry.
