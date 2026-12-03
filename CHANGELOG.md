# Changelog

All notable changes to this repository are listed here. The format follows Keep a Changelog and the project follows semantic versioning.

## 1.0.0 (2026-12-03)

First release.

- Template repository for a WhatsApp AI agent that answers through ZapClaw.
- Skill `zapclaw-whatsapp` in the Agent Skills format: sending, webhook signature, templates and the 24 hour window, business only use, and an interview mode that writes `agent/instructions.md`.
- Node starter (`starters/node`) and Python starter (`starters/python`): signature check on the raw body, text messages only, short history per contact (memory or SQLite file), Anthropic model call, answers through `POST /api/v1/send/text` inside the window, handoff to a person with a notification and a way to turn the bot back on, idempotent on webhook retries.
- Tests for both starters with the model and ZapClaw stubbed, and a CI workflow that runs them.
