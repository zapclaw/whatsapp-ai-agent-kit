# Instructions for coding agents

This repository is a template for a WhatsApp AI agent that answers customers through ZapClaw (https://zapclaw.app). It is for businesses answering people who wrote to them first.

1. Read `skills/zapclaw-whatsapp/SKILL.md` before changing anything. It holds the API rules, the webhook signature check, the 24 hour window and opt in rules, and the interview procedure.
2. If the user wants the agent set up for their business, run the interview mode of that skill and write `agent/instructions.md`. The file shipped there is a sample for a fictional cafe: replace it.
3. The starters are `starters/node` and `starters/python`. They behave the same and read the same `agent/instructions.md`. Keep them in step: a behavior change in one is made in the other, with its tests.
4. Run the tests of the starter you touched before you finish (`npm test` in `starters/node`; `python -m unittest discover -s tests -t .` in `starters/python`).
5. Never put a key, a signing secret or a real customer's number or message in a file, a log or a commit. Settings come from environment variables; `.env` is ignored by git.
6. Do not add code that sends to people who did not write first, or that sends free text outside the 24 hour window.

Claude Code: the skill is also available as a project skill if you copy or link `skills/zapclaw-whatsapp` to `.claude/skills/zapclaw-whatsapp`.
