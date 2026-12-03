import { loadConfig } from '../src/config.js';

export const NOW = Date.UTC(2026, 11, 3, 15, 0, 0);

export const testConfig = (extra = {}) =>
  loadConfig({ ZAPCLAW_API_KEY: 'zc_live_test', ZAPCLAW_WEBHOOK_SECRET: 'whsec_test', ...extra });

/** A message.received event as documented at https://zapclaw.app/docs.html#webhook-events */
export const received = (overrides = {}) => ({
  event: 'message.received',
  sequence: 1,
  timestamp: new Date(NOW).toISOString(),
  data: {
    from: '5511888888888',
    user_id: 'BR.1A2B3C4D5E6F7G8H9I0J',
    contact_name: 'Maria Silva',
    message_id: 'wamid.A',
    type: 'text',
    timestamp: String(Math.floor(NOW / 1000) - 5),
    text: { body: 'What are your opening hours?' },
    ...overrides,
  },
  account: { phone_number_id: '964283400112599', display_name: 'My Business', display_phone_number: '+1 555 161-7409' },
});

/** A fetch that records requests and answers with the given statuses in order (default 201). */
export function fakeFetch(statuses = []) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init, body: init?.body ? JSON.parse(init.body) : undefined });
    const status = statuses.length > 0 ? statuses.shift() : 201;
    return { status, ok: status >= 200 && status < 300, text: async () => '{}' };
  };
  fn.calls = calls;
  return fn;
}
