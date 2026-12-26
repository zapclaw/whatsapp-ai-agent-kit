# Changelog

All notable changes to this repository are listed here. The format follows Keep a Changelog and the project follows semantic versioning.

## 1.1.1 (2026-12-26)

- Skill `zapclaw-whatsapp`: the description says what ZapClaw is, a gateway to Meta's official WhatsApp Cloud API (it read as if ZapClaw were the official gateway); the starters section says where the starters are for an agent that installed the skill without this repository; and the skill's `version` now follows this file, which `scripts/check-skill.mjs` checks.

## 1.1.0 (2026-12-17)

- Skill `zapclaw-whatsapp`: a polling reference (`references/polling.md`) for an agent that no webhook can reach, with the loop (`since`, 60 seconds between rounds, ids deduplicated, `Retry-After` obeyed, a wider read once an hour for late messages) and an example in Python; `GET /api/v1/send/messages` in the API reference; and a pointer to it in the READMEs.

## 1.0.0 (2026-12-03)

First release.

- Template repository for a WhatsApp AI agent that answers through ZapClaw.
- Skill `zapclaw-whatsapp` in the Agent Skills format: sending, webhook signature, templates and the 24 hour window, business only use, and an interview mode that writes `agent/instructions.md`.
- Node starter (`starters/node`) and Python starter (`starters/python`): signature check on the raw body, text messages only, short history per contact (memory or SQLite file), Anthropic model call, answers through `POST /api/v1/send/text` inside the window, handoff to a person with a notification and a way to turn the bot back on, idempotent on webhook retries.
- Tests for both starters with the model and ZapClaw stubbed, and a CI workflow that runs them.
