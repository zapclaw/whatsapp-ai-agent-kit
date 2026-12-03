import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openStore } from '../src/store.js';

test('keeps only the last N turns and always starts with a customer message', () => {
  const store = openStore(':memory:', 3);
  for (let i = 1; i <= 5; i += 1) store.addTurn('c1', `question ${i}`, `answer ${i}`);
  const history = store.history('c1');
  assert.equal(history.length, 6);
  assert.deepEqual(history[0], { role: 'user', content: 'question 3' });
  assert.deepEqual(history.at(-1), { role: 'assistant', content: 'answer 5' });
  assert.deepEqual(store.history('someone else'), []);
});

test('a message id is claimed once until it is released', () => {
  const store = openStore();
  assert.equal(store.claim('wamid.A'), true);
  assert.equal(store.claim('wamid.A'), false);
  store.release('wamid.A');
  assert.equal(store.claim('wamid.A'), true);
  store.finish('wamid.A');
  assert.equal(store.claim('wamid.A'), false);
});

test('a claim that never finished can be taken again after ten minutes', () => {
  let t = 1_000_000;
  const store = openStore(':memory:', 3, () => t);
  assert.equal(store.claim('wamid.B'), true);
  t += 11 * 60 * 1000;
  assert.equal(store.claim('wamid.B'), true);
});

test('handoff state is per contact and can be resumed', () => {
  const store = openStore();
  store.handOff('c1', 'asked for a person');
  assert.equal(store.isHandedOff('c1'), true);
  assert.equal(store.isHandedOff('c2'), false);
  assert.equal(store.handoffs()[0].contact, 'c1');
  assert.equal(store.resume('c1'), true);
  assert.equal(store.resume('c1'), false);
  assert.equal(store.isHandedOff('c1'), false);
});

test('a SQLite file keeps history and handoffs across a restart', () => {
  const dir = mkdtempSync(join(tmpdir(), 'zc-kit-'));
  try {
    const file = join(dir, 'agent.db');
    const first = openStore(file, 3);
    first.addTurn('c1', 'hello', 'hi');
    first.handOff('c1', 'test');
    first.close();
    const second = openStore(file, 3);
    assert.equal(second.history('c1').length, 2);
    assert.equal(second.isHandedOff('c1'), true);
    second.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
