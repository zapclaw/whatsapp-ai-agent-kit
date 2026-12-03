import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createModel } from '../src/model.js';

const cfg = { model: 'claude-sonnet-5-5', effort: 'low', maxTokens: 512 };

function stubClient(response) {
  const requests = [];
  return { requests, messages: { create: async (req) => (requests.push(req), response) } };
}

test('sends the instructions as the system prompt, with no temperature and no forced tool choice', async () => {
  const client = stubClient({ stop_reason: 'end_turn', content: [{ type: 'text', text: ' We open at 9am. ' }] });
  const model = await createModel(cfg, 'You are the assistant of Cafe Azul.', client);
  const messages = [{ role: 'user', content: 'hours?' }];
  assert.deepEqual(await model(messages), { kind: 'reply', text: 'We open at 9am.' });
  const request = client.requests[0];
  assert.equal(request.model, 'claude-sonnet-5-5');
  assert.equal(request.max_tokens, 512);
  assert.deepEqual(request.output_config, { effort: 'low' });
  assert.ok(request.system.startsWith('You are the assistant of Cafe Azul.'));
  assert.deepEqual(request.messages, messages);
  assert.equal(request.tools[0].name, 'hand_off_to_human');
  for (const key of ['temperature', 'top_p', 'top_k', 'tool_choice', 'thinking']) assert.equal(key in request, false, key);
});

test('a hand_off_to_human call becomes a handoff', async () => {
  const client = stubClient({
    stop_reason: 'tool_use',
    content: [{ type: 'text', text: 'One moment' }, { type: 'tool_use', name: 'hand_off_to_human', input: { reason: 'Wants a refund' } }],
  });
  assert.deepEqual(await (await createModel(cfg, 'x', client))([{ role: 'user', content: 'refund' }]), {
    kind: 'handoff', reason: 'Wants a refund',
  });
});

test('a refusal or an empty answer becomes a handoff, never a silent failure', async () => {
  for (const response of [{ stop_reason: 'refusal', content: [] }, { stop_reason: 'end_turn', content: [] }]) {
    const result = await (await createModel(cfg, 'x', stubClient(response)))([{ role: 'user', content: 'hi' }]);
    assert.equal(result.kind, 'handoff');
  }
});
