import { DatabaseSync } from 'node:sqlite';

const CLAIM_TTL_MS = 10 * 60 * 1000; // a claim that never finished (crash) can be taken again
const PROCESSED_TTL_MS = 7 * 24 * 3600 * 1000;

/**
 * Short history per contact, processed message ids and handoff state, in SQLite.
 * ":memory:" (the default) keeps everything in memory; a file path keeps it across restarts.
 */
export function openStore(path = ':memory:', historyTurns = 10, now = () => Date.now()) {
  const db = new DatabaseSync(path);
  db.exec(`
    CREATE TABLE IF NOT EXISTS history (
      id INTEGER PRIMARY KEY AUTOINCREMENT, contact TEXT NOT NULL, role TEXT NOT NULL, content TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS history_contact ON history (contact, id);
    CREATE TABLE IF NOT EXISTS processed (message_id TEXT PRIMARY KEY, state TEXT NOT NULL, at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS handoff (contact TEXT PRIMARY KEY, reason TEXT NOT NULL, at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS alias (alias TEXT PRIMARY KEY, contact TEXT NOT NULL);
  `);
  const q = {
    history: db.prepare('SELECT role, content FROM history WHERE contact = ? ORDER BY id DESC LIMIT ?'),
    addHistory: db.prepare('INSERT INTO history (contact, role, content) VALUES (?, ?, ?)'),
    trim: db.prepare(
      'DELETE FROM history WHERE contact = ? AND id NOT IN (SELECT id FROM history WHERE contact = ? ORDER BY id DESC LIMIT ?)',
    ),
    expire: db.prepare(
      "DELETE FROM processed WHERE (state = 'done' AND at < ?) OR (state = 'processing' AND at < ?)",
    ),
    claim: db.prepare("INSERT OR IGNORE INTO processed (message_id, state, at) VALUES (?, 'processing', ?)"),
    finish: db.prepare("UPDATE processed SET state = 'done', at = ? WHERE message_id = ?"),
    release: db.prepare('DELETE FROM processed WHERE message_id = ?'),
    setHandoff: db.prepare('INSERT OR REPLACE INTO handoff (contact, reason, at) VALUES (?, ?, ?)'),
    getHandoff: db.prepare('SELECT 1 AS yes FROM handoff WHERE contact = ?'),
    delHandoff: db.prepare('DELETE FROM handoff WHERE contact = ?'),
    setAlias: db.prepare('INSERT OR REPLACE INTO alias (alias, contact) VALUES (?, ?)'),
    getAlias: db.prepare('SELECT contact FROM alias WHERE alias = ?'),
    listHandoffs: db.prepare('SELECT contact, reason, at FROM handoff ORDER BY at'),
  };
  const keep = historyTurns * 2;

  return {
    /** The last turns of a contact, oldest first, always starting with a customer message. */
    history(contact) {
      const rows = q.history.all(contact, keep).reverse().map((r) => ({ role: r.role, content: r.content }));
      while (rows.length > 0 && rows[0].role !== 'user') rows.shift();
      return rows;
    },
    /** Saves one finished turn and trims the contact to the last `historyTurns` turns. */
    addTurn(contact, userText, assistantText) {
      q.addHistory.run(contact, 'user', userText);
      q.addHistory.run(contact, 'assistant', assistantText);
      q.trim.run(contact, contact, keep);
    },
    /** True when this call took the message id; false when it is being or was already handled. */
    claim(messageId) {
      const t = now();
      q.expire.run(t - PROCESSED_TTL_MS, t - CLAIM_TTL_MS);
      return Number(q.claim.run(messageId, t).changes) === 1;
    },
    finish(messageId) {
      q.finish.run(now(), messageId);
    },
    /** Gives the id back after a failure, so a resend of the same message is handled again. */
    release(messageId) {
      q.release.run(messageId);
    },
    /** Remembers that a phone number belongs to a contact id, so the owner can name the contact by phone. */
    remember(contact, phone) {
      if (phone && phone !== contact) q.setAlias.run(phone, contact);
    },
    /** The contact id for what the owner typed: a known phone number or the id itself. */
    resolve(idOrPhone) {
      const text = String(idOrPhone).trim();
      const looksLikePhone = /^[+\d\s().-]+$/.test(text);
      const key = looksLikePhone ? text.replace(/\D/g, '') : text;
      return q.getAlias.get(key)?.contact ?? key;
    },
    isHandedOff: (contact) => q.getHandoff.get(contact) !== undefined,
    handOff: (contact, reason) => void q.setHandoff.run(contact, reason, now()),
    /** Turns the bot back on for a contact. Returns true when it was handed off. */
    resume: (contact) => Number(q.delHandoff.run(contact).changes) === 1,
    handoffs: () => q.listHandoffs.all().map((r) => ({ contact: r.contact, reason: r.reason, at: r.at })),
    close: () => db.close(),
  };
}
