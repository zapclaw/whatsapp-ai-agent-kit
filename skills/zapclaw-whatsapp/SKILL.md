---
name: zapclaw-whatsapp
description: Teaches a coding agent to build WhatsApp messaging on the ZapClaw API, a gateway to Meta's official WhatsApp Cloud API for businesses. Covers sending text, template and media messages, verifying the X-ZapClaw-Signature webhook header, the 24 hour customer service window, approved templates, opt in and business only use, and an interview mode that asks a business owner about the business and writes the instructions file of a WhatsApp AI agent. Use when the user mentions ZapClaw, a WhatsApp bot or AI agent for a business, WhatsApp webhooks or templates, or asks to set up, interview for, customize or deploy this kit.
license: MIT
compatibility: Needs a ZapClaw account with a connected WhatsApp number and API key. Network access to https://api.zapclaw.app. The starters need Node 24 or later, or Python 3.12 or later.
metadata:
  author: zapclaw
  version: "1.1.1"
---

# ZapClaw WhatsApp

ZapClaw is a gateway to Meta's official WhatsApp Cloud API with Coexistence: the business keeps its number in the WhatsApp Business app, and ZapClaw adds a REST API and a signed webhook. This skill covers the parts a coding agent gets wrong without help. For anything it does not cover, read the public documentation at https://zapclaw.app/docs.html and the OpenAPI file at https://zapclaw.app/openapi.yaml.

## Ground rules (read first)

1. **Business use only.** This kit is for a business answering people who wrote to it. Never write code that sends to a list of numbers who did not ask for messages, scrapes numbers, or sends bulk promotions.
2. **Never start a conversation with free text.** A free form message is accepted only inside the 24 hour customer service window, which opens when the customer writes and closes 24 hours after their last message. Outside it, the only way to write first is an approved template, and only to a person who agreed to receive that kind of message (opt in). Details: [references/messaging-rules.md](references/messaging-rules.md).
3. **Secrets live in environment variables.** The ZapClaw API key, the webhook signing secret and the model key are never written into code, the instructions file, a log or a commit. Create a `.env` file from `.env.example`; it is git ignored.
4. **Never log message text or full phone numbers.** Mask numbers (last four digits) in logs.
5. **A person can always take over.** An agent built with this skill hands the conversation to a human when asked.

## Which task is it?

- The user wants a working agent for their business: run **interview mode** below, then wire a starter.
- The user wants to send a message from code: use the send routes below and [references/api.md](references/api.md).
- The user wants to receive messages: [references/webhook.md](references/webhook.md).
- The agent runs where no webhook can reach it (a hosted agent sandbox, a scheduled job, no public address): [references/polling.md](references/polling.md).
- The user asks about templates, the 24 hour window or opt in: [references/messaging-rules.md](references/messaging-rules.md).

## Facts you need

- API base URL: `https://api.zapclaw.app`. Every call sends the header `X-API-Key: <key>` and, for a body, `Content-Type: application/json`.
- The API key is created in the dashboard at https://app.zapclaw.app/api-keys. One key belongs to one client. The user creates it; never ask them to paste it into the chat, tell them to put it in `.env`.
- Numbers are E.164 digits, for example `15551234567`. Spaces, `+`, dots and hyphens around the digits are accepted in `to`.
- The `from` of a send is the connected WhatsApp number. List the valid values with `GET /api/v1/send/numbers`.
- Rate limit: 1000 requests per 15 minutes per key. A 429 means wait.
- Every response carries an `X-Request-Id` header. Log it, and quote it to ZapClaw support.

## Sending

| Need | Route | Required body fields |
| --- | --- | --- |
| Free form text, inside the window | `POST /api/v1/send/text` | `from`, `to`, `text` (at most 4096 characters) |
| Approved template, any time, to opted in people | `POST /api/v1/send/template` | `from`, `to`, `templateName` (plus `language`, `variables`) |
| Image, video, document, audio or sticker | `POST /api/v1/send/media` | `from`, `to`, `type`, and one of `link` or `mediaId` |
| List connected numbers | `GET /api/v1/send/numbers` | none |
| List approved templates | `GET /api/v1/send/templates` | none |

Send a text:

```
POST https://api.zapclaw.app/api/v1/send/text
X-API-Key: <key>
Idempotency-Key: reply-<inbound message id>
Content-Type: application/json

{"from": "15551234567", "to": "5511888888888", "text": "We open at 9am."}
```

Always send an `Idempotency-Key` that you build once per logical message and reuse on every retry: a repeat with the same key inside 10 minutes returns the first answer instead of sending twice.

Read the status code, not just "ok":

- `201`: sent. `202`: accepted without confirmation (Meta neither accepted nor refused, `code: DELIVERY_INDETERMINATE`, or held for approval); do not resend without the same `Idempotency-Key`.
- `422` with `code: WINDOW_CLOSED`: the 24 hour window is closed. Do not retry. Send an approved template or wait for the customer to write.
- `422` with `code: IDEMPOTENCY_KEY_REUSED`: that key was used for a different request.
- `402`: the account is paused at its allowance. Do not retry in a loop.
- `400`: fix the request; `INVALID_RECIPIENT` and `RECIPIENT_IS_SENDER` are decided before anything reaches Meta.
- `401`, `403`, `429`, `503`: see the table in [references/api.md](references/api.md). Branch on `code`, then on `meta_code`, never on the text of `error`.

## Receiving: the webhook and its signature

ZapClaw posts every event to the webhook URL configured on the dashboard's **Webhook** page, as JSON, with the header `X-ZapClaw-Signature: sha256=<hex>`: the HMAC-SHA256 of the **raw request body** under the webhook signing secret.

Rules for the endpoint (full code in [references/webhook.md](references/webhook.md)):

1. Read the raw bytes. Verify the signature **before** parsing JSON. Re-serializing parsed JSON changes the bytes and breaks the check.
2. Compare in constant time (`crypto.timingSafeEqual`, `hmac.compare_digest`). Refuse with 401 when the header is missing, malformed or wrong.
3. Answer any 2xx within 10 seconds, then do the slow work (the model call) afterwards. Without a 2xx, ZapClaw retries 3 times (0s, 30s, 120s).
4. Deduplicate on `data.message_id`: the same message can arrive again on a retry or a resend.
5. Act only on `message.received` with `data.type` equal to `text`. Ignore `message.status`, `message.echo` (a message the business typed on the phone), `account.*` and every other event. Media and other types are not text; decide with the owner what the agent says to them.
6. Identify the contact by `data.user_id` (the stable Business-Scoped User ID) and keep `data.from` as a display value: `from` can be `null` when the person hides their number. Reply to `from`, or to `user_id` when `from` is `null`.
7. The webhook URL must be a public https address. Local development needs a tunnel in front of the local server. Where no public address is possible (a hosted agent sandbox, a scheduled job with outbound access only), read new messages by polling instead, exactly as [references/polling.md](references/polling.md) says: `since`, 60 seconds between rounds, ids deduplicated, `Retry-After` obeyed.

## Interview mode

Use it when the user wants the agent configured for their business, or says the instructions are generic or missing. The goal is to write `agent/instructions.md`, the file both starters read as the model's system prompt.

How to run it:

1. Say in one sentence what you will do: ask questions one at a time, then write the file, then show it for approval.
2. Ask **one question per message**. Wait for the answer. Do not number a list of ten questions. If an answer is short or vague, ask one follow up. If the user does not know, write down "not decided" and move on.
3. Use the user's language for the interview. Write the instructions file in the language the customers write in (ask which languages the business serves).
4. Cover these topics, in this order, using the question wording and follow ups in [references/interview.md](references/interview.md): business name and what it does; what it sells (offers, prices, what is not sold); opening hours and holidays; the answers to the most common questions; tone and how to address people; languages; what the agent must never do or promise; when and how to hand over to a person (the trigger, who is notified, what the customer is told, where the owner gets the alert).
5. Never invent facts. Prices, hours, policies and addresses come from the owner's answers only. Anything the owner did not state becomes a rule: "if asked about X, say you will check with the team and hand over".
6. Write `agent/instructions.md` with the template in [references/interview.md](references/interview.md). Show the finished file and ask the owner to correct it. Apply their corrections.
7. Fill the handoff settings the interview produced into the starter's `.env`: `HANDOFF_MESSAGE` (the one sentence the customer receives, in the customers' language) and `HANDOFF_NOTIFY_URL` when the owner has a place to receive the alert. Never write secrets for the user.
8. Offer a dry run: ask the owner to type three real customer questions and show the agent's draft answers by running the starter's model function or by answering as the agent would from the file; fix the file where an answer is wrong.

## Wiring a starter

Two starters share the same behavior, settings and instructions file: `starters/node` and `starters/python`, in the repository of this kit, https://github.com/zapclaw/whatsapp-ai-agent-kit. If this skill was installed on its own, with no copy of that repository around it, create one first (it is a template repository) and work there. Pick the language the user already works in. For each starter:

1. Copy `.env.example` to `.env` and ask the user to fill `ZAPCLAW_API_KEY`, `ZAPCLAW_WEBHOOK_SECRET` and `ANTHROPIC_API_KEY` themselves.
2. Start it (`npm start` in `starters/node`, `python -m app.server` in `starters/python`) and run its tests first (`npm test`, `python -m unittest discover -s tests -t .`).
3. Expose the local port with any tunnel and paste the public https URL plus `/webhook` into the dashboard's Webhook page.
4. Handoff control (needs `ADMIN_TOKEN`): `POST /admin/pause` and `POST /admin/resume` with `{"contact": "<id from the alert, or the customer's phone number>"}` and the header `Authorization: Bearer <ADMIN_TOKEN>`; `GET /admin/handoffs` lists who is handed off. The starters do not read replies typed on the phone, so tell the owner to pause a contact before answering that contact by hand. Both starters document it in their README.

## Before you finish

- [ ] No secret in any file or log; `.env` is ignored by git.
- [ ] Signature checked on the raw body in constant time, before parsing.
- [ ] Only inside-window free text; nothing sent to people who did not write first, except approved templates to opted in contacts.
- [ ] Idempotency on webhook retries and on sends.
- [ ] The instructions file contains only facts the owner gave, plus the never rules and the handoff rule.
- [ ] A person can take over, and the owner knows how to turn the bot back on.
