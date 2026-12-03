# Messaging rules: the 24 hour window, templates, opt in

These are WhatsApp's rules, enforced by Meta. ZapClaw reports them as errors; it cannot lift them.

## Contents

- Business use only
- The 24 hour customer service window
- Templates
- Opt in and opt out
- What the agent must do about them

## Business use only

The kit is for a business answering the customers who wrote to it, and for sending approved notifications to people who agreed to receive them. It is not for bulk messaging to people who did not ask, buying or scraping lists, or anything that hides who is writing. Do not help a user build any of those. If a request is heading there, say why you will not and offer the compliant version (a template to opted in contacts).

## The 24 hour customer service window

- The window opens when the customer sends a message and closes 24 hours after their **last** message. Each new customer message restarts it.
- Inside it, the business can send free form messages (`/send/text`, `/send/media`) at no template cost.
- Outside it, a free form send is refused with `422` and `code: WINDOW_CLOSED` (`meta_code: 131047`). Do not retry it. Send an approved template to reopen the conversation, or wait for the customer.
- A reply to a received message is always inside the window, unless it was held for a long time. That is why the starters answer only received messages, and drop anything older than an hour by default.
- Messages typed on the phone in the WhatsApp Business app are the business talking to the customer too. The starters do not read those events (`message.echo`), so tell the owner: before replying from the phone to a customer the agent is handling, hand the conversation over (ask the agent for a person, or add the contact with the admin route described in the starter README), or the bot may answer as well.

## Templates

- A template is a message the business writes in advance and Meta approves. It is the only way to write first, or to write after the window closed. Template sends are never window bound.
- List them with `GET /api/v1/send/templates`; only `APPROVED` ones send. Create them in the dashboard.
- Variables are filled through `variables` (or Meta's `components`). Check the `maxLength` of each variable and keep values free of newlines and tabs.
- Categories: UTILITY (about a transaction the customer made), AUTHENTICATION (codes) and MARKETING (promotion). Meta prices them differently, and MARKETING costs the most. Meta can recategorize a template; the API shows `pendingCategory`.
- Template names are case and language specific. Always pass `language`.

## Opt in and opt out

- Sending a template to someone requires that they agreed to receive that kind of message from this business (opt in), recorded in a way the business can show. A customer writing to the number is not consent for later marketing.
- Honor opt outs at once. A MARKETING template to a person who stopped marketing messages is refused with `CONTACT_OPTED_OUT`. Do not look for a way around it.
- When a customer writes "stop", "para", "cancelar" or similar, the agent should confirm, stop sending notifications, and tell the team (handoff).

## What the agent must do about them

1. Answer only inside the window: reply to a message that just arrived.
2. Never open a conversation with free text. The starters have no code path that does.
3. If a send comes back `WINDOW_CLOSED`, log it and stop; do not loop.
4. If the owner wants proactive messages (reminders, order updates), build them as approved template sends to opted in contacts, triggered by the owner's own system, with the opt in recorded. Ask the owner how they collect opt in before writing that code.
