import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { once } from 'node:events';
import { buildServer } from '../src/server.js';
import { openStore } from '../src/store.js';
import { received, testConfig } from './helpers.js';

const sign = (raw, secret = 'whsec_test') => 'sha256=' + createHmac('sha256', secret).update(raw).digest('hex');

async function start(env = {}) {
  const cfg = testConfig(env);
  const store = openStore();
  const events = [];
  const handler = { handleEvent: async (event) => void events.push(event) };
  const server = buildServer({ cfg, handler, store });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  return { base, events, store, close: () => server.close() };
}

test('a valid signature is acknowledged with 200 and the event reaches the handler', async () => {
  const s = await start();
  try {
    const raw = JSON.stringify(received(), null, 2); // whitespace the signature covers
    const res = await fetch(`${s.base}/webhook`, { method: 'POST', body: raw, headers: { 'X-ZapClaw-Signature': sign(raw) } });
    assert.equal(res.status, 200);
    await new Promise((r) => setImmediate(r));
    assert.equal(s.events.length, 1);
    assert.equal(s.events[0].data.message_id, 'wamid.A');
  } finally {
    s.close();
  }
});

test('an invalid or missing signature is refused with 401 and nothing is processed', async () => {
  const s = await start();
  try {
    const raw = JSON.stringify(received());
    for (const headers of [{}, { 'X-ZapClaw-Signature': sign(raw, 'wrong') }, { 'X-ZapClaw-Signature': 'sha256=abc' }]) {
      const res = await fetch(`${s.base}/webhook`, { method: 'POST', body: raw, headers });
      assert.equal(res.status, 401);
    }
    await new Promise((r) => setImmediate(r));
    assert.equal(s.events.length, 0);
  } finally {
    s.close();
  }
});

test('a signed body that is not JSON is a 400', async () => {
  const s = await start();
  try {
    const res = await fetch(`${s.base}/webhook`, { method: 'POST', body: 'nope', headers: { 'X-ZapClaw-Signature': sign('nope') } });
    assert.equal(res.status, 400);
  } finally {
    s.close();
  }
});

test('admin routes are off without ADMIN_TOKEN and need it with one', async () => {
  const off = await start();
  try {
    assert.equal((await fetch(`${off.base}/admin/handoffs`)).status, 404);
  } finally {
    off.close();
  }
  const on = await start({ ADMIN_TOKEN: 'secret-token' });
  try {
    on.store.handOff('c1', 'test');
    assert.equal((await fetch(`${on.base}/admin/handoffs`)).status, 401);
    const auth = { Authorization: 'Bearer secret-token' };
    const list = await (await fetch(`${on.base}/admin/handoffs`, { headers: auth })).json();
    assert.equal(list.handoffs[0].contact, 'c1');
    const resumed = await fetch(`${on.base}/admin/resume`, { method: 'POST', headers: auth, body: JSON.stringify({ contact: 'c1' }) });
    assert.deepEqual(await resumed.json(), { resumed: true, contact: 'c1' });
    assert.equal(on.store.isHandedOff('c1'), false);

    // The owner can name a contact by phone number once the bot has seen it.
    on.store.remember('BR.ABC', '5511888888888');
    const paused = await fetch(`${on.base}/admin/pause`, { method: 'POST', headers: auth, body: JSON.stringify({ contact: '+55 11 88888-8888' }) });
    assert.deepEqual(await paused.json(), { paused: true, contact: 'BR.ABC' });
    assert.equal(on.store.isHandedOff('BR.ABC'), true);
    const back = await fetch(`${on.base}/admin/resume`, { method: 'POST', headers: auth, body: JSON.stringify({ contact: '5511888888888' }) });
    assert.deepEqual(await back.json(), { resumed: true, contact: 'BR.ABC' });
  } finally {
    on.close();
  }
});
