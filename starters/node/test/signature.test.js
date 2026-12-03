import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { verifySignature } from '../src/signature.js';

const secret = 'whsec_test';
const body = Buffer.from('{"event":"message.received",  "data":{"text":{"body":"caf\u00e9"}}}\n');
const sign = (b, s = secret) => 'sha256=' + createHmac('sha256', s).update(b).digest('hex');

test('accepts a valid signature over the raw bytes', () => {
  assert.equal(verifySignature(body, sign(body), secret), true);
});

test('refuses a body changed by one byte', () => {
  assert.equal(verifySignature(Buffer.concat([body, Buffer.from(' ')]), sign(body), secret), false);
});

test('refuses re-serialized JSON, because the signature covers the raw bytes', () => {
  const reserialized = Buffer.from(JSON.stringify(JSON.parse(body.toString('utf8'))));
  assert.equal(verifySignature(reserialized, sign(body), secret), false);
});

test('refuses a signature made with another secret', () => {
  assert.equal(verifySignature(body, sign(body, 'other'), secret), false);
});

test('refuses a missing, empty, malformed or short header without throwing', () => {
  for (const header of [undefined, '', 'sha256=', 'sha256=zz', sign(body).slice(0, -2), sign(body).replace('sha256=', ''), 42]) {
    assert.equal(verifySignature(body, header, secret), false, String(header));
  }
});
