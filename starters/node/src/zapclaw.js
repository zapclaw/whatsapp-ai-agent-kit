const MAX_TEXT = 4096; // the limit of POST /api/v1/send/text

export class SendError extends Error {
  constructor(status, body) {
    super(`ZapClaw answered ${status}`);
    this.status = status;
    this.body = body;
  }
}

/**
 * The one ZapClaw call the starter makes: POST /api/v1/send/text.
 * @param {{apiUrl: string, apiKey: string}} cfg
 * @param {typeof fetch} [fetchImpl] replaceable in tests
 */
export function createZapClaw(cfg, fetchImpl = fetch) {
  return {
    /**
     * @param {{from: string, to: string, text: string, idempotencyKey: string}} message
     * `from` is the connected number (digits), `to` the customer's number or BSUID.
     */
    async sendText({ from, to, text, idempotencyKey }) {
      const response = await fetchImpl(`${cfg.apiUrl}/api/v1/send/text`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-API-Key': cfg.apiKey,
          'Idempotency-Key': idempotencyKey,
        },
        body: JSON.stringify({ from, to, text: text.slice(0, MAX_TEXT) }),
        signal: AbortSignal.timeout(15_000),
      });
      const body = await response.text();
      // 201 sent; 202 accepted without confirmation (Meta neither accepted nor refused, or held for approval).
      if (response.status !== 201 && response.status !== 202) throw new SendError(response.status, body.slice(0, 500));
      return response.status;
    },
  };
}
