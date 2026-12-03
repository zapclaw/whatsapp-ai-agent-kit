import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Checks X-ZapClaw-Signature ("sha256=<hex>") against the HMAC-SHA256 of the RAW request body.
 * The comparison is constant time. Anything malformed is a refusal, never an exception.
 * @param {Buffer} rawBody the bytes exactly as received, before any JSON parsing
 * @param {string | undefined} header the X-ZapClaw-Signature header
 * @param {string} secret the webhook signing secret
 */
export function verifySignature(rawBody, header, secret) {
  if (typeof header !== 'string' || !header.startsWith('sha256=')) return false;
  const hex = header.slice('sha256='.length);
  if (!/^[0-9a-f]{64}$/i.test(hex)) return false;
  const expected = createHmac('sha256', secret).update(rawBody).digest();
  return timingSafeEqual(Buffer.from(hex, 'hex'), expected);
}
