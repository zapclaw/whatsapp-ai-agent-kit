# Python starter

A WhatsApp AI agent in about 600 lines of Python (3.12 or later). One dependency: the official Anthropic SDK. The HTTP server, the SQLite store and the tests use only the standard library.

## What it does

1. `POST /webhook` receives a ZapClaw webhook and verifies `X-ZapClaw-Signature` on the **raw body**, in constant time. A bad signature gets 401 and nothing else happens.
2. It answers 200 at once, then handles the event: only `message.received` with `data.type` equal to `text`. Statuses, echoes, media and every other event are ignored.
3. It skips a message it already handled (the same `message_id` twice answers once), a message older than `MAX_MESSAGE_AGE_SECONDS` (the customer service window is 24 hours; the default is one hour), and, when `ZAPCLAW_PHONE_NUMBER_ID` is set, messages for other numbers.
4. It keeps the last `HISTORY_TURNS` turns per contact, calls the model with `agent/instructions.md` as the system prompt, and answers with `POST /api/v1/send/text` (with an `Idempotency-Key`). It never starts a conversation: it only answers a message that just arrived.
5. It hands off to a person when the customer asks for one (a word list, English, Portuguese and Spanish, or your own in `HANDOFF_KEYWORDS`) or when the model calls its `hand_off_to_human` tool or declines. It then sends one handoff message, notifies the business (log line, plus a JSON POST to `HANDOFF_NOTIFY_URL` when set), and stops answering that contact.

## Run it

```bash
cd starters/python
python -m venv .venv && . .venv/bin/activate     # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env      # fill ZAPCLAW_API_KEY, ZAPCLAW_WEBHOOK_SECRET, ANTHROPIC_API_KEY
python -m unittest discover -s tests -t .
python -m app.server
```

Expose the port with any tunnel and paste `https://<public host>/webhook` on the Webhook page of the ZapClaw dashboard.

## Settings

All settings are environment variables, listed with their defaults in `.env.example`. The model defaults to `claude-sonnet-5-5` (`AGENT_MODEL`) at thinking effort `low` (`AGENT_EFFORT`). The starter sends no `temperature` and no forced tool choice, which that model refuses.

By default history, handled message ids and handoffs live in memory and are lost on restart. Set `DB_PATH=./agent.db` to keep them in a SQLite file (`sqlite3`, in the standard library).

## Handoff: stop the bot, turn it back on

After a handoff the bot stays silent for that contact. Handoff state is kept per contact (the customer's `user_id`, or phone number when there is none) and alerts show both.

Set `ADMIN_TOKEN` to a long random value to enable three routes, each with `Authorization: Bearer <ADMIN_TOKEN>`. Without it they answer 404.

```bash
# who is handed off
curl -H "Authorization: Bearer $ADMIN_TOKEN" http://127.0.0.1:3000/admin/handoffs
# turn the bot back on for a contact (id from the alert, or the phone number)
curl -X POST -H "Authorization: Bearer $ADMIN_TOKEN" -d '{"contact":"5511888888888"}' http://127.0.0.1:3000/admin/resume
# pause the bot for a contact before you answer by hand from the phone
curl -X POST -H "Authorization: Bearer $ADMIN_TOKEN" -d '{"contact":"5511888888888"}' http://127.0.0.1:3000/admin/pause
```

A phone number works once the bot has seen a message from that contact. The starter does not read replies you type on the phone, so pause a contact before you answer it by hand. Keep the admin routes behind your tunnel or reverse proxy rules: do not expose them publicly without a long token.

## Notes for production

- Webhook acknowledgement comes before the model call (ZapClaw waits 10 seconds). If the process stops between the two, that message is not retried by ZapClaw; a message that failed while the process ran is released and can be handled when ZapClaw resends it.
- Logs hold the outcome of each event and the last four digits of the contact, never message text.
- A container image: from the repository root, `docker build -f starters/python/Dockerfile -t whatsapp-ai-agent .`, then run it with `--env-file .env -p 3000:3000` and a volume for `DB_PATH`.
