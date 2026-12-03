import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const DEFAULT_INSTRUCTIONS = fileURLToPath(new URL('../../../agent/instructions.md', import.meta.url));
const MAX_WINDOW_SECONDS = 23 * 3600; // the customer service window is 24 hours; keep an hour of margin

export const DEFAULT_HANDOFF_MESSAGE =
  'I am passing you to a member of our team, who will reply here as soon as possible.';

// Words that mean "I want a person". Matched at the start of a word, case insensitive.
export const DEFAULT_HANDOFF_KEYWORDS = [
  'human', 'real person', 'live agent', 'representative', 'speak to someone', 'talk to someone',
  'atendente', 'pessoa real', 'pessoa de verdade', 'falar com alguem', 'falar com alguém',
  'asesor', 'persona real', 'hablar con alguien', 'agente humano',
];

const positiveInt = (value, fallback) => {
  const n = Number.parseInt(value ?? '', 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

/** Reads every setting from environment variables. Throws when a required one is missing. */
export function loadConfig(env = process.env) {
  const need = (name) => {
    if (!env[name]) throw new Error(`Missing environment variable ${name}`);
    return env[name];
  };
  const keywords = (env.HANDOFF_KEYWORDS || '')
    .split(',')
    .map((k) => k.trim().toLowerCase())
    .filter(Boolean);
  return {
    apiUrl: (env.ZAPCLAW_API_URL || 'https://api.zapclaw.app').replace(/\/+$/, ''),
    apiKey: need('ZAPCLAW_API_KEY'),
    webhookSecret: need('ZAPCLAW_WEBHOOK_SECRET'),
    from: (env.ZAPCLAW_FROM || '').replace(/\D/g, ''),
    phoneNumberId: env.ZAPCLAW_PHONE_NUMBER_ID || '',
    model: env.AGENT_MODEL || 'claude-sonnet-5-5',
    effort: env.AGENT_EFFORT || 'low',
    maxTokens: positiveInt(env.AGENT_MAX_TOKENS, 1024),
    instructionsFile: env.AGENT_INSTRUCTIONS_FILE || DEFAULT_INSTRUCTIONS,
    historyTurns: positiveInt(env.HISTORY_TURNS, 10),
    dbPath: env.DB_PATH || ':memory:',
    maxAgeSeconds: Math.min(positiveInt(env.MAX_MESSAGE_AGE_SECONDS, 3600), MAX_WINDOW_SECONDS),
    handoffMessage: env.HANDOFF_MESSAGE || DEFAULT_HANDOFF_MESSAGE,
    handoffNotifyUrl: env.HANDOFF_NOTIFY_URL || '',
    handoffKeywords: keywords.length > 0 ? keywords : DEFAULT_HANDOFF_KEYWORDS,
    adminToken: env.ADMIN_TOKEN || '',
    port: positiveInt(env.PORT, 3000),
    host: env.HOST || '127.0.0.1',
  };
}

/** Reads the instructions file; refuses an empty one. */
export function readInstructions(path) {
  const text = readFileSync(path, 'utf8').trim();
  if (!text) throw new Error(`The instructions file is empty: ${path}`);
  return text;
}
