# WhatsApp AI agent kit

[English](README.md) | [Português (Brasil)](README.pt-BR.md) | [Español](README.es.md)

> **This is a template repository.** Click **Use this template** at the top of the page to create your own copy, then follow the steps below.

A starting point for a WhatsApp AI agent that answers your customers for your business, through [ZapClaw](https://zapclaw.app/?utm_source=github&utm_medium=referral&utm_campaign=ai-agent-kit), a gateway to Meta's official WhatsApp Cloud API with Coexistence (your number stays in the WhatsApp Business app, and you need no Meta developer app).

What is in the box:

- **A skill for your coding agent** (`skills/zapclaw-whatsapp`, Agent Skills format). It teaches Claude Code, or any agent that reads Agent Skills, how the ZapClaw API, the webhook signature, the 24 hour window and templates work. Its **interview mode** asks you, one question at a time, about your business (what you sell, hours, common answers, tone, what the agent must never promise, when to bring in a person) and writes the agent's instructions file, `agent/instructions.md`.
- **Two small starters**, in Node (`starters/node`) and Python (`starters/python`), that behave the same way: they receive ZapClaw webhooks, verify the signature, keep a short history per contact, ask an Anthropic model to answer using your instructions file, send the answer through the ZapClaw API, and hand the conversation to a person when asked.

Prefer n8n, an MCP client or a shared inbox for your team? See the [related repositories](#related-repositories).

Want the assistant you already use (Claude, ChatGPT, Cursor or Codex) to read and answer on the number, with no agent of your own to run? See [how each assistant connects](https://zapclaw.app/whatsapp-for-ai-assistants.html).

This kit is for **business use**: answering people who wrote to your number first. It never starts a conversation with free text. WhatsApp allows free form replies only inside the 24 hour customer service window that opens when the customer writes; to write first or later, you need an approved template and the person's opt in. Do not use it for bulk messaging to people who did not ask for it.

## Five minute path

1. **Use this template.** Create your repository from it and clone it.
2. **Get a ZapClaw key.** [Create your ZapClaw account](https://app.zapclaw.app/register?utm_source=github&utm_medium=referral&utm_campaign=ai-agent-kit), connect your WhatsApp number, and create an API key at https://app.zapclaw.app/api-keys. On the dashboard's **Webhook** page, copy the webhook signing secret. You also need an Anthropic API key (https://console.anthropic.com).
3. **Run the interview.** Open the repository with a coding agent (Claude Code reads `CLAUDE.md`; other agents read `AGENTS.md`; in Claude Code you can also copy `skills/zapclaw-whatsapp` to `.claude/skills/`), or install the skill into your agent with `npx skills add zapclaw/whatsapp-ai-agent-kit@zapclaw-whatsapp` and say: *"Interview me and write the agent instructions for my business."* Answer one question at a time. It writes `agent/instructions.md`; read it, correct it, keep it true. The file shipped there is a sample for a fictional cafe.
4. **Run a starter locally.**
   - Node 24 or later: `cd starters/node && npm ci && cp .env.example .env`, fill in the keys, then `npm test && npm start`.
   - Python 3.12 or later: `cd starters/python && python -m venv .venv`, activate it, `pip install -r requirements.txt && cp .env.example .env`, fill in the keys, then `python -m unittest discover -s tests -t .` and `python -m app.server`.
5. **Expose it with any tunnel.** ZapClaw only calls public https addresses, so put a tunnel in front of `localhost:3000`. No public address at all, as in a hosted agent sandbox? The starters receive by webhook, but an agent can read new messages by polling instead: see `skills/zapclaw-whatsapp/references/polling.md`.
6. **Paste the URL in ZapClaw.** On the dashboard's **Webhook** page, set the URL to `https://<your public host>/webhook` and save. Send a WhatsApp message to your number from another phone and watch the agent answer.

The [ZapClaw documentation](https://zapclaw.app/docs.html?utm_source=github&utm_medium=referral&utm_campaign=ai-agent-kit) describes the API, the webhook payloads and the errors.

## How it works

```
customer ──WhatsApp──> Meta ──> ZapClaw ──signed webhook──> your starter ──> model
                                   ^                              │
                                   └── POST /api/v1/send/text <───┘
```

For each `message.received` event with a text message, the starter: checks the signature on the raw body; acknowledges with 200; skips a message it already handled, a message that is too old, and anything that is not text; calls the model with the last turns of that contact; sends the answer; and records the turn. Statuses, echoes and account events are ignored.

### Handoff to a person

The starter stops answering a contact, sends one handoff message, and notifies the business (a log line, plus a JSON POST to `HANDOFF_NOTIFY_URL` if you set one) when the customer asks for a person, or when the model calls its `hand_off_to_human` tool or declines to answer. The bot stays silent for that contact until you turn it back on:

```bash
curl -X POST -H "Authorization: Bearer $ADMIN_TOKEN" -d '{"contact":"15551234567"}' http://127.0.0.1:3000/admin/resume
```

`ADMIN_TOKEN` enables the admin routes (`/admin/handoffs`, `/admin/pause`, `/admin/resume`); see the README of each starter. Pause a contact before you answer it by hand from the phone: the starters do not read replies typed on the phone.

### The model

Anthropic through the official SDK. The default is `claude-sonnet-5-5`, set with `AGENT_MODEL`, at thinking effort `low` (`AGENT_EFFORT`): short chat replies and instruction following matter more than deep reasoning, and it costs less per message than the strongest model. Set `AGENT_MODEL=claude-opus-5-5` for the strongest model, or a smaller one such as `claude-haiku-5-5` for the lowest cost. Check the current model ids in Anthropic's documentation.

## Configuration

Environment variables only, listed with their defaults in `starters/*/.env.example`: `ZAPCLAW_API_KEY`, `ZAPCLAW_WEBHOOK_SECRET`, `ANTHROPIC_API_KEY`, and optionally `ZAPCLAW_FROM`, `ZAPCLAW_PHONE_NUMBER_ID`, `AGENT_MODEL`, `AGENT_EFFORT`, `AGENT_MAX_TOKENS`, `AGENT_INSTRUCTIONS_FILE`, `HISTORY_TURNS`, `DB_PATH`, `MAX_MESSAGE_AGE_SECONDS`, `HANDOFF_MESSAGE`, `HANDOFF_NOTIFY_URL`, `HANDOFF_KEYWORDS`, `ADMIN_TOKEN`, `PORT`, `HOST`. Never commit `.env`.

History, handled message ids and handoffs live in memory unless you set `DB_PATH` to a SQLite file.

## Deploy notes

A small VPS or any container host is enough: the starter is one process with a few megabytes of state.

- **Container.** From the repository root: `docker build -f starters/node/Dockerfile -t whatsapp-ai-agent .` (or `starters/python/Dockerfile`). Run it with `--env-file .env -p 127.0.0.1:3000:3000`, set `DB_PATH=/data/agent.db` and mount a volume at `/data` that the container user can write to. The image runs as a non root user and listens on `0.0.0.0` inside the container.
- **Public https.** Put a reverse proxy with a TLS certificate (Caddy, nginx or your host's load balancer) in front of port 3000, forwarding `/webhook` only. Keep `/admin/*` off the public internet, or protect it with a long `ADMIN_TOKEN` and your proxy's own access rules.
- **Restarts.** Use `restart: unless-stopped` or a systemd unit. Without `DB_PATH`, a restart forgets histories and handoffs.
- **One number per starter.** If the account has several numbers, set `ZAPCLAW_PHONE_NUMBER_ID` so the agent answers only that one.
- **Costs.** Each answer is one model call with your instructions file plus the recent turns. Keep the file short and `HISTORY_TURNS` modest.
- **Rotate secrets** if they leak: revoke the API key on the ZapClaw dashboard, generate a new webhook signing secret on the Webhook page, and rotate the model key at Anthropic.

## Tests

Both starters ship tests that stub the model and ZapClaw, so they need no network and no keys: signature valid and invalid, retry idempotence, history trimming, handoff on and off, ignored events, and the exact outgoing request. CI runs them on every push.

## Related repositories

- [zapclaw/whatsapp-mcp](https://github.com/zapclaw/whatsapp-mcp): the WhatsApp MCP server, so an AI agent in an MCP client (Claude, Cursor, VS Code and others) can read and send your business's WhatsApp messages, with sends you can limit or hold for a person's approval.
- [zapclaw/n8n-nodes-zapclaw](https://github.com/zapclaw/n8n-nodes-zapclaw): the n8n community node, to send WhatsApp messages and receive signed webhooks in your n8n workflows, if you would rather build the agent in n8n.
- [zapclaw/whatsapp-official-stack](https://github.com/zapclaw/whatsapp-official-stack): Chatwoot, n8n and Typebot on the official Cloud API through ZapClaw, as a Docker Compose file and an Easypanel template, for a shared inbox where your team answers.

## Security

See [SECURITY.md](SECURITY.md). Report vulnerabilities by email, not in a public issue. Problems with your ZapClaw account go to [support](https://app.zapclaw.app/support/new).

## License

[MIT](LICENSE).
