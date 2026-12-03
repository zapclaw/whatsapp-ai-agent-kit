import { createServer } from 'node:http';
import { createHash, timingSafeEqual } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { loadConfig, readInstructions } from './config.js';
import { createHandler, createNotifier } from './handler.js';
import { createModel } from './model.js';
import { verifySignature } from './signature.js';
import { openStore } from './store.js';
import { createZapClaw } from './zapclaw.js';

const MAX_BODY_BYTES = 1024 * 1024;

const sha256 = (value) => createHash('sha256').update(value).digest();

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('body too large'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

/** The HTTP server: POST /webhook, GET /health and the optional admin routes. */
export function buildServer({ cfg, handler, store, log = () => {} }) {
  const send = (res, status, body) => {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
  };
  const isAdmin = (req) => {
    const header = req.headers.authorization ?? '';
    return cfg.adminToken !== '' && timingSafeEqual(sha256(header), sha256(`Bearer ${cfg.adminToken}`));
  };

  return createServer(async (req, res) => {
    try {
      const { pathname } = new URL(req.url ?? '/', 'http://localhost');
      if (req.method === 'GET' && pathname === '/health') return send(res, 200, { ok: true });

      if (req.method === 'POST' && pathname === '/webhook') {
        const raw = await readBody(req); // the RAW bytes: the signature covers exactly these
        if (!verifySignature(raw, req.headers['x-zapclaw-signature'], cfg.webhookSecret)) {
          return send(res, 401, { error: 'invalid signature' });
        }
        let event;
        try {
          event = JSON.parse(raw.toString('utf8'));
        } catch {
          return send(res, 400, { error: 'invalid JSON' });
        }
        send(res, 200, { ok: true }); // acknowledge inside ZapClaw's 10 second limit, answer afterwards
        handler.handleEvent(event).catch((err) => log('unexpected', { error: String(err.message ?? err) }));
        return undefined;
      }

      if (pathname.startsWith('/admin/')) {
        if (cfg.adminToken === '') return send(res, 404, { error: 'not found' });
        if (!isAdmin(req)) return send(res, 401, { error: 'unauthorized' });
        if (req.method === 'GET' && pathname === '/admin/handoffs') return send(res, 200, { handoffs: store.handoffs() });
        if (req.method === 'POST' && (pathname === '/admin/resume' || pathname === '/admin/pause')) {
          const { contact } = JSON.parse((await readBody(req)).toString('utf8') || '{}');
          if (typeof contact !== 'string' || !contact.trim()) return send(res, 400, { error: 'contact is required' });
          const id = store.resolve(contact); // the contact id from the alert, or a phone number the bot has seen
          if (pathname === '/admin/pause') {
            store.handOff(id, 'paused by the business');
            return send(res, 200, { paused: true, contact: id });
          }
          return send(res, 200, { resumed: store.resume(id), contact: id });
        }
      }
      return send(res, 404, { error: 'not found' });
    } catch (err) {
      return send(res, err.status ?? 400, { error: err.status === 413 ? 'body too large' : 'bad request' });
    }
  });
}

const log = (message, fields = {}) => console.log(JSON.stringify({ time: new Date().toISOString(), message, ...fields }));

async function main() {
  const cfg = loadConfig();
  const store = openStore(cfg.dbPath, cfg.historyTurns);
  const model = await createModel(cfg, readInstructions(cfg.instructionsFile));
  const handler = createHandler({
    cfg, store, model, zapclaw: createZapClaw(cfg), notify: createNotifier(cfg), log,
  });
  buildServer({ cfg, handler, store, log }).listen(cfg.port, cfg.host, () =>
    log('listening', { host: cfg.host, port: cfg.port, model: cfg.model }),
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((err) => {
    log('startup failed', { error: String(err.message ?? err) });
    process.exit(1);
  });
}
