# Interview mode: questions and the instructions template

The goal is `agent/instructions.md`, the system prompt of the WhatsApp agent. Ask **one question per message** and wait. Adapt the wording to the owner's language. Ask a follow up only when an answer is too vague to write a rule from.

## Contents

- The questions
- Rules while interviewing
- The instructions template
- Handoff settings
- Review and dry run

## The questions

Ask them in this order. The text after each question is why you ask and what a good follow up looks like.

1. **Business name and what it does.** "What is the name of your business, and what do you do in one or two sentences?" Follow up if it is a long list: "Which is the main one?"
2. **What it sells.** "What do customers usually buy? List your main products or services with the price when there is one fixed." Follow up on anything with a variable price: "For this one, what decides the price, and should the agent give a number or say it depends?" Ask also: "Is there something people often ask for that you do NOT sell?"
3. **Opening hours.** "What are your opening hours, and your days off or holidays?" Follow up on time zone if the business serves other regions. Ask what the agent should say outside hours.
4. **The most common questions.** "What are the five or ten questions customers ask most, and the answer you give to each?" Take them one by one if the owner prefers: "Give me the first question and your answer." Ask for address or delivery area, payment methods, delivery time, returns, bookings, whichever applies.
5. **Tone.** "How should the agent sound? For example formal or friendly, with or without emojis, using 'you' or a title." Ask for one sentence the owner would actually write to a customer, and copy its style.
6. **Languages.** "Which languages do your customers write in? Should the agent answer in the customer's language?"
7. **What it must never do or promise.** "What must the agent never do or promise? For example discounts, delivery dates, medical or legal advice, refunds, sharing other customers' data." Follow up: "If someone asks for that anyway, what should the agent say?"
8. **When to hand over to a person.** "When should the agent stop and bring in a person? For example angry customer, refund, custom quote, anything it does not know." Then: "Who on your team replies, and from where (the WhatsApp Business app on the phone)?" Then: "What should the customer be told when you take over, in one sentence?" Then: "How do you want to be alerted? A URL that can receive a message (a chat webhook, an automation, an email gateway), or only the log?" Explain that the bot stays quiet with that customer until the owner turns it back on, and how (see the starter README: `POST /admin/resume`).

After the last answer, ask: "Is there anything else the agent should know that I did not ask?"

## Rules while interviewing

- One question at a time. No lists of questions.
- Do not invent prices, hours, addresses, policies or promises. If the owner does not know, write "not decided" and turn it into a handoff rule.
- Do not paste real customer data into the file. Use examples without names or numbers.
- Keep the owner's words for tone and for answers; tidy spelling only.
- Do not ask for passwords, API keys or tokens. Those go in `.env`, typed by the owner.
- Remind the owner once, plainly: the agent answers people who wrote first; to message people who did not write, they need approved templates and opt in.

## The instructions template

Write the file in the language of the customers. Keep it short and concrete: the model reads it on every message. Replace each bracket; delete a section only if the owner truly has nothing for it.

```markdown
# [Business name] WhatsApp assistant

You are the AI assistant of [Business name], [what it does]. You answer customers on WhatsApp on behalf of the business.

## Tone
[The owner's tone in two or three sentences. One example sentence in the owner's style.]

## Languages
[Languages. Rule for answering in the customer's language.]

## What we sell
- [Product or service]: [price or "price depends on ..., say you will check with the team"]
- Not sold: [list]

## Opening hours
[Days and hours, time zone, holidays.] Outside these hours: [what to say].

## Common questions
Q: [question]
A: [the owner's answer]
(one pair per question)

## Never
- [Never promise or do X.] If asked: [what to say].
- Never invent information. If you do not know, say you will check with the team and hand the conversation to a person.
- Never share data about other customers.

## Handing over to a person
Hand over (call the hand_off_to_human tool) when: [triggers from the owner]. Also hand over when the customer asks for a person, or asks something this file does not answer and a wrong answer would cost them money or time.
Before you hand over you do not need to write a message: the system sends the customer this one sentence for you: "[handoff message]".
```

Notes for the file:

- The starters append a short block of runtime rules (WhatsApp formatting, the tool name, never claim to be a person). Do not repeat it in the file.
- Keep the file under about 2000 words. A long file is slower and costs more on every message.
- `hand_off_to_human` is the name of the tool in both starters. Keep the name exactly.

## Handoff settings

From question 8, set in the starter's `.env` (the owner types secrets, you set these plain settings):

- `HANDOFF_MESSAGE`: the one sentence the customer receives, in the customers' language.
- `HANDOFF_NOTIFY_URL`: the https URL that receives a JSON POST `{ "event": "handoff", "contact", "name", "reason", "lastMessage", "at" }`. Empty means the log only. The notice contains the customer's last message, so point it only at a service the business controls.
- `HANDOFF_KEYWORDS`: only if the owner wants other words to mean "I want a person". The built in list covers English, Portuguese and Spanish.
- `ADMIN_TOKEN`: ask the owner to generate a long random value and put it there, so they can turn the bot back on.

## Review and dry run

1. Show the file and ask: "Is everything here true? What is missing?" Apply the corrections.
2. Ask the owner for three real questions customers sent and answer each as the agent would from the file alone. If an answer needs a fact the file lacks, ask the owner for it and add it.
3. Remind the owner that the agent is a draft until they have watched it answer real conversations. The starters do not notice replies typed on the phone, so the owner should pause the bot for a customer before taking over by hand (see the starter README).
