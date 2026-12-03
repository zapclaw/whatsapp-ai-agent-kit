const mask = (contact) => (contact.length > 4 ? `***${contact.slice(-4)}` : '***');

/**
 * What the starter does with one webhook event. Everything it needs is passed in, so tests replace
 * the model, the ZapClaw client, the store and the clock.
 */
export function createHandler({ cfg, store, model, zapclaw, notify, log = () => {}, now = () => Date.now() }) {
  const tails = new Map(); // contact -> promise of the last job, so one contact is handled in order

  // Each keyword matches at the start of a word, so "human" also catches "humano".
  const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const keywordPatterns = cfg.handoffKeywords.map((k) => new RegExp(`\\b${escapeRegExp(k)}`, 'u'));

  const wantsPerson = (text) => {
    const lower = text.toLowerCase();
    return keywordPatterns.some((pattern) => pattern.test(lower));
  };

  /** Returns why the event is not answered, or null when it is a received text message to answer. */
  const skipReason = (event) => {
    if (event?.event !== 'message.received') return 'not a received message';
    const data = event.data ?? {};
    if (data.type !== 'text' || typeof data.text?.body !== 'string' || data.text.body.trim() === '') return 'not text';
    if (typeof data.message_id !== 'string' || !data.message_id) return 'no message id';
    if (!(data.user_id || data.from)) return 'no contact';
    if (cfg.phoneNumberId && event.account?.phone_number_id !== cfg.phoneNumberId) return 'other number';
    const sentAt = Number(data.timestamp) * 1000;
    if (Number.isFinite(sentAt) && now() - sentAt > cfg.maxAgeSeconds * 1000) return 'too old to answer';
    return null;
  };

  async function handOff({ contact, to, from, reason, data }) {
    store.handOff(contact, reason);
    log('handoff', { contact: mask(contact), reason });
    await notify?.({ contact, phone: data.from ?? null, name: data.contact_name ?? null, reason, lastMessage: data.text.body.trim(), at: new Date(now()).toISOString() }).catch((err) =>
      log('notify failed', { error: String(err.message ?? err) }),
    );
    await zapclaw
      .sendText({ from, to, text: cfg.handoffMessage, idempotencyKey: `handoff-${data.message_id}` })
      .catch((err) => log('handoff message failed', { status: err.status, error: String(err.message ?? err) }));
  }

  async function process(event) {
    const data = event.data;
    const contact = String(data.user_id || data.from);
    const to = String(data.from || data.user_id);
    const from = cfg.from || String(event.account?.display_phone_number ?? '').replace(/\D/g, '');
    const text = data.text.body.trim();
    if (!from) throw new Error('No sender number: set ZAPCLAW_FROM');
    store.remember(contact, data.from ? String(data.from) : '');

    if (store.isHandedOff(contact)) return 'handed off: a person has this conversation';
    if (wantsPerson(text)) {
      await handOff({ contact, to, from, reason: 'The customer asked for a person.', data });
      return 'handed off: customer asked';
    }
    const decision = await model([...store.history(contact), { role: 'user', content: text }]);
    if (decision.kind === 'handoff') {
      await handOff({ contact, to, from, reason: decision.reason, data });
      return 'handed off: model decided';
    }
    await zapclaw.sendText({ from, to, text: decision.text, idempotencyKey: `reply-${data.message_id}` });
    store.addTurn(contact, text, decision.text);
    return 'answered';
  }

  return {
    /**
     * Handles one verified event. Never throws: the outcome is returned and logged.
     * @returns {Promise<string>} what happened, for logs and tests
     */
    async handleEvent(event) {
      const skip = skipReason(event);
      if (skip) return `ignored: ${skip}`;
      const id = event.data.message_id;
      if (!store.claim(id)) return 'ignored: message already handled';
      const contact = String(event.data.user_id || event.data.from);
      const run = (tails.get(contact) ?? Promise.resolve()).then(async () => {
        try {
          const outcome = await process(event);
          store.finish(id);
          return outcome;
        } catch (err) {
          store.release(id); // a resend of this message is handled again
          log('failed', { contact: mask(contact), status: err.status, error: String(err.message ?? err) });
          return `failed: ${err.message}`;
        }
      });
      tails.set(contact, run);
      run.finally(() => {
        if (tails.get(contact) === run) tails.delete(contact);
      });
      const outcome = await run;
      log('event', { contact: mask(contact), outcome });
      return outcome;
    },
  };
}

/** Builds the optional notification: a JSON POST to HANDOFF_NOTIFY_URL. Returns undefined when unset. */
export function createNotifier(cfg, fetchImpl = fetch) {
  if (!cfg.handoffNotifyUrl) return undefined;
  return async (payload) => {
    const response = await fetchImpl(cfg.handoffNotifyUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ event: 'handoff', ...payload }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`notify URL answered ${response.status}`);
  };
}
