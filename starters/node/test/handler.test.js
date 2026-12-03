import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHandler, createNotifier } from '../src/handler.js';
import { openStore } from '../src/store.js';
import { createZapClaw } from '../src/zapclaw.js';
import { NOW, fakeFetch, received, testConfig } from './helpers.js';

function setup({ env = {}, answers = [], statuses = [] } = {}) {
  const cfg = testConfig(env);
  const store = openStore(':memory:', cfg.historyTurns);
  const modelCalls = [];
  const model = async (messages) => {
    modelCalls.push(messages);
    const next = answers.length > 0 ? answers.shift() : { kind: 'reply', text: 'We open at 9am.' };
    if (next instanceof Error) throw next;
    return next;
  };
  const zcFetch = fakeFetch(statuses);
  const notifyFetch = fakeFetch();
  const handler = createHandler({
    cfg, store, model, zapclaw: createZapClaw(cfg, zcFetch), notify: createNotifier({ ...cfg, handoffNotifyUrl: env.HANDOFF_NOTIFY_URL ?? '' }, notifyFetch),
    now: () => NOW,
  });
  return { cfg, store, handler, modelCalls, zcFetch, notifyFetch };
}

test('answers a text message with the documented send request', async () => {
  const { handler, zcFetch, modelCalls } = setup();
  assert.equal(await handler.handleEvent(received()), 'answered');
  assert.equal(modelCalls.length, 1);
  assert.deepEqual(modelCalls[0], [{ role: 'user', content: 'What are your opening hours?' }]);
  assert.equal(zcFetch.calls.length, 1);
  const call = zcFetch.calls[0];
  assert.equal(call.url, 'https://api.zapclaw.app/api/v1/send/text');
  assert.equal(call.init.method, 'POST');
  assert.equal(call.init.headers['X-API-Key'], 'zc_live_test');
  assert.equal(call.init.headers['Idempotency-Key'], 'reply-wamid.A');
  assert.deepEqual(call.body, { from: '15551617409', to: '5511888888888', text: 'We open at 9am.' });
});

test('sends from ZAPCLAW_FROM when set, and to the BSUID when the phone number is hidden', async () => {
  const { handler, zcFetch } = setup({ env: { ZAPCLAW_FROM: '+1 555 000 1111' } });
  await handler.handleEvent(received({ from: null }));
  assert.deepEqual(zcFetch.calls[0].body, { from: '15550001111', to: 'BR.1A2B3C4D5E6F7G8H9I0J', text: 'We open at 9am.' });
});

test('the same message id twice answers once', async () => {
  const { handler, zcFetch, modelCalls } = setup();
  assert.equal(await handler.handleEvent(received()), 'answered');
  assert.equal(await handler.handleEvent(received()), 'ignored: message already handled');
  assert.equal(modelCalls.length, 1);
  assert.equal(zcFetch.calls.length, 1);
});

test('two copies arriving at the same time answer once', async () => {
  const { handler, zcFetch } = setup();
  const results = await Promise.all([handler.handleEvent(received()), handler.handleEvent(received())]);
  assert.deepEqual(results.sort(), ['answered', 'ignored: message already handled']);
  assert.equal(zcFetch.calls.length, 1);
});

test('a failed attempt is handled again when the message is resent', async () => {
  const { handler, zcFetch } = setup({ answers: [new Error('model down')] });
  assert.match(await handler.handleEvent(received()), /^failed/);
  assert.equal(zcFetch.calls.length, 0);
  assert.equal(await handler.handleEvent(received()), 'answered');
  assert.equal(zcFetch.calls.length, 1);
});

test('a closed window (422) is logged as a failure and nothing is stored', async () => {
  const { handler, store } = setup({ statuses: [422] });
  assert.match(await handler.handleEvent(received()), /^failed: ZapClaw answered 422/);
  assert.deepEqual(store.history('BR.1A2B3C4D5E6F7G8H9I0J'), []);
});

test('sends the earlier turns to the model, and trims history to N turns', async () => {
  const { handler, modelCalls } = setup({ env: { HISTORY_TURNS: '2' } });
  for (let i = 1; i <= 4; i += 1) await handler.handleEvent(received({ message_id: `wamid.${i}`, text: { body: `q${i}` } }));
  assert.equal(modelCalls[0].length, 1);
  assert.equal(modelCalls[2].length, 5); // 2 turns kept (4 messages) + the new customer message
  assert.equal(modelCalls[3].length, 5);
  assert.equal(modelCalls[3][0].content, 'q2');
});

test('ignores statuses, echoes, media, other numbers, empty text and old messages', async () => {
  const { handler, zcFetch, modelCalls } = setup({ env: { ZAPCLAW_PHONE_NUMBER_ID: '964283400112599' } });
  const cases = [
    { event: 'message.status', data: { message_id: 'wamid.S', status: 'delivered' } },
    { event: 'message.echo', data: { to: '5511888888888', message_id: 'wamid.E', type: 'text', text: { body: 'hi' } } },
    { event: 'account.account_update', data: { event: 'ACCOUNT_RESTRICTION' } },
    received({ type: 'image', text: undefined, image: { id: '1' } }),
    received({ text: { body: '   ' } }),
    { ...received(), account: { phone_number_id: '111' } },
    received({ timestamp: String(Math.floor(NOW / 1000) - 7200) }),
    null,
  ];
  for (const event of cases) assert.match(await handler.handleEvent(event), /^ignored/);
  assert.equal(modelCalls.length, 0);
  assert.equal(zcFetch.calls.length, 0);
});

test('hands off when the customer asks for a person, in three languages', async () => {
  for (const body of ['I want to talk to a human', 'quero falar com um atendente', 'necesito un asesor, por favor']) {
    const { handler, store, zcFetch, modelCalls } = setup();
    assert.equal(await handler.handleEvent(received({ text: { body } })), 'handed off: customer asked');
    assert.equal(modelCalls.length, 0);
    assert.equal(store.isHandedOff('BR.1A2B3C4D5E6F7G8H9I0J'), true);
    assert.equal(zcFetch.calls.length, 1);
    assert.equal(zcFetch.calls[0].body.text, 'I am passing you to a member of our team, who will reply here as soon as possible.');
  }
});

test('hands off when the model decides to, notifies the business and then stays silent', async () => {
  const { handler, store, zcFetch, notifyFetch, modelCalls } = setup({
    env: { HANDOFF_NOTIFY_URL: 'https://hooks.example.com/zc', HANDOFF_MESSAGE: 'Um atendente vai responder em breve.' },
    answers: [{ kind: 'handoff', reason: 'Refund request' }],
  });
  assert.equal(await handler.handleEvent(received()), 'handed off: model decided');
  assert.equal(store.isHandedOff('BR.1A2B3C4D5E6F7G8H9I0J'), true);
  assert.equal(zcFetch.calls.length, 1);
  assert.equal(zcFetch.calls[0].body.text, 'Um atendente vai responder em breve.');
  assert.equal(notifyFetch.calls.length, 1);
  assert.equal(notifyFetch.calls[0].url, 'https://hooks.example.com/zc');
  assert.deepEqual(notifyFetch.calls[0].body, {
    event: 'handoff', contact: 'BR.1A2B3C4D5E6F7G8H9I0J', phone: '5511888888888', name: 'Maria Silva', reason: 'Refund request',
    lastMessage: 'What are your opening hours?', at: new Date(NOW).toISOString(),
  });

  // Later messages from this contact get no answer and no model call.
  assert.equal(await handler.handleEvent(received({ message_id: 'wamid.B' })), 'handed off: a person has this conversation');
  assert.equal(modelCalls.length, 1);
  assert.equal(zcFetch.calls.length, 1);

  // Another contact is not affected.
  assert.equal(await handler.handleEvent(received({ message_id: 'wamid.C', user_id: 'BR.OTHER', from: '5511777777777' })), 'answered');
});

test('remembers the phone of a contact so the owner can name it', async () => {
  const { handler, store } = setup();
  await handler.handleEvent(received());
  assert.equal(store.resolve('+55 (11) 88888-8888'), 'BR.1A2B3C4D5E6F7G8H9I0J');
  assert.equal(store.resolve('BR.SOMEONE'), 'BR.SOMEONE');
});

test('answers again once the business turns the bot back on', async () => {
  const { handler, store } = setup({ answers: [{ kind: 'handoff', reason: 'x' }] });
  await handler.handleEvent(received());
  assert.equal(await handler.handleEvent(received({ message_id: 'wamid.B' })), 'handed off: a person has this conversation');
  store.resume('BR.1A2B3C4D5E6F7G8H9I0J');
  assert.equal(await handler.handleEvent(received({ message_id: 'wamid.C' })), 'answered');
});

test('a broken notify URL does not stop the handoff message', async () => {
  const cfg = testConfig({ HANDOFF_NOTIFY_URL: 'https://hooks.example.com/zc' });
  const store = openStore();
  const zcFetch = fakeFetch();
  const handler = createHandler({
    cfg, store, model: async () => ({ kind: 'handoff', reason: 'x' }), zapclaw: createZapClaw(cfg, zcFetch),
    notify: createNotifier(cfg, fakeFetch([500])), now: () => NOW,
  });
  assert.equal(await handler.handleEvent(received()), 'handed off: model decided');
  assert.equal(zcFetch.calls.length, 1);
});
