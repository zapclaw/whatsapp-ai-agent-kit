# Security policy

## Reporting a vulnerability

If you find a security issue, write to [contato@zapclaw.app](mailto:contato@zapclaw.app) with what you found and how to reproduce it. The same instructions are on https://zapclaw.app/security.html#report.

Please do not access, change or delete data that is not yours, and give us time to fix the issue before you make it public. Do not open a public GitHub issue for a vulnerability.

We look into every report.

## Scope

In scope:

- The two starters in this repository (`starters/node` and `starters/python`): webhook signature check, handling of the raw body, handoff and admin routes, and anything that could make a starter answer a person who did not write to it.
- The skill in `skills/zapclaw-whatsapp`, if its instructions could lead a coding agent to write insecure code.

The ZapClaw REST API, dashboard and website are covered by the same address and the policy on https://zapclaw.app/security.html.

## Keys and secrets

Never include a real ZapClaw API key, webhook signing secret, model API key or a real customer's phone number or message in a report, an issue or a log you share. If you think a key was exposed, revoke it in the dashboard at https://app.zapclaw.app/api-keys and create a new one; rotate the webhook signing secret on the dashboard's Webhook page.

The starters read every secret from environment variables only, never log message text, and mask phone numbers in their logs.
